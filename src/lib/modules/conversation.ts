import { randomBytes } from 'node:crypto';
import { SpeechEndDetector, downsample, silentWav } from './speechEnd';

const WS_OPEN = 1; // WebSocket.OPEN

/** How long the assistant may take to answer: a cloud model that uses tools takes its time */
const ASK_TIMEOUT_MS = 120_000;
/** How long speech recognition and speech synthesis may take */
const SPEECH_TIMEOUT_MS = 60_000;
/** How long to wait when asking the assistant what it can do: the dialog does not open before */
const CAPABILITIES_TIMEOUT_MS = 3_000;
/** How long the answer to that is good for */
const CAPABILITIES_TTL_MS = 30_000;
/** A recording that gets no audio for this long is over */
const NO_AUDIO_TIMEOUT_MS = 10_000;
/** No recording is kept beyond this many seconds, however large the pieces are it comes in */
const MAX_RECORDING_S = 35;
/** How long the browser may take to fetch a spoken answer: the answer itself may take this long */
const SPEECH_TTL_MS = ASK_TIMEOUT_MS + 2 * SPEECH_TIMEOUT_MS;
/** How long a spoken answer stays once it exists (a browser asks for parts of it more than once) */
const SPEECH_KEEP_MS = 60_000;
/** The id of the one voice assistant and of its engines */
const ASSISTANT_ID = 'iobroker';
/** An answer that ends with a question waits for a reply (the rule ioBroker.assistant uses for its satellites) */
const ENDS_WITH_QUESTION = /[?？؟][\s"'»«“”„)\]]*$/u;

type SendResponseFn = (ws: unknown, id: unknown, result?: unknown) => void;

interface ConversationSubscription {
    id: number;
    conversationId: number | string;
    timer: ioBroker.Timeout | undefined;
}

/** A voice request while its recording comes in */
interface Recording {
    /** the id of the request, which all its events carry */
    id: number;
    conversationId: string;
    sampleRate: number;
    chunks: Buffer[];
    /** how much audio there is in the chunks */
    bytes: number;
    detector: SpeechEndDetector;
    /** ends a recording that gets no more audio */
    timer: ioBroker.Timeout | undefined;
    /** what the browser fetches the spoken answer with */
    token: string;
    /** whether the answer is spoken */
    speak: boolean;
}

interface WsClient {
    send(data: string): void;
    readyState: number;
    _subscribes: Record<string, ConversationSubscription[]>;
    __auth?: { username?: string };
    /** the voice requests of this connection, by the number their audio is marked with */
    _recordings?: Map<number, Recording>;
    _lastRecording?: number;
}

interface WsServer {
    clients: Set<WsClient>;
}

/** A spoken answer the browser already waits for */
interface Speech {
    audio: Promise<Buffer>;
    resolve: (wav: Buffer) => void;
    timer: ioBroker.Timeout | undefined;
}

/** What the module needs of the adapter */
interface ConversationAdapter {
    namespace: string;
    log: { debug(text: string): void; info(text: string): void; warn(text: string): void };
    setState(id: string, value: ioBroker.StateValue): unknown;
    setTimeout(cb: (...args: any[]) => void, ms: number, ...args: any[]): ioBroker.Timeout | undefined;
    clearTimeout(timer: ioBroker.Timeout | undefined): void;
    sendToAsync(instance: string, command: string, message: unknown, options?: { timeout?: number }): Promise<unknown>;
    getForeignStateAsync(id: string): Promise<ioBroker.State | null | undefined>;
    getForeignObjectAsync(id: string): Promise<{ native?: Record<string, unknown> } | null | undefined>;
}

/** The request for a spoken answer and the reply to it, as far as they are used */
interface SpeechRequest {
    params: { token?: string };
    range(size: number): { start: number; end: number }[] | number | undefined;
}

interface SpeechResponse {
    writableEnded: boolean;
    status(code: number): SpeechResponse;
    set(headers: Record<string, string>): SpeechResponse;
    end(data?: Buffer): unknown;
}

/**
 * The Assist dialog of the frontend: a chat, with a microphone if the browser allows one.
 *
 * With an instance of ioBroker.assistant chosen in the settings, the assistant answers: text goes to
 * its `ask`, a recording to its speech recognition first, and the answer is read with its voice if it
 * has one. Without, a question is written to the state `conversation` and whoever answers writes the
 * reply back to it with ack, as it has always been.
 */
class ConversationModule {
    private adapter: ConversationAdapter;
    private readonly _sendResponse: SendResponseFn;
    private readonly lang: string;
    private words: Record<string, Record<string, string>>;
    private readonly _timeout: number;
    /** the instance of ioBroker.assistant that answers, empty for the state `conversation` */
    private readonly assistant: string;
    private readonly defaultUser: string;
    /** what the assistant can do besides text, and when that was asked */
    private capabilities = { stt: false, tts: false, checked: 0 };
    private readonly speeches = new Map<string, Speech>();

    /**
     * Constructor.
     *
     * @param options - Options with adapter, sendResponse, lang, words
     * @param options.adapter adapter instance to use for state changes
     * @param options.sendResponse sendResponse method to talk to clients
     * @param options.lang language setting
     * @param options.words translation data
     * @param options.assistant instance of ioBroker.assistant to ask, e.g. `assistant.0`
     * @param options.defaultUser who asks if the frontend is used without a login
     */
    constructor(options: {
        adapter: ioBroker.Adapter;
        sendResponse: SendResponseFn;
        lang: string;
        words: Record<string, Record<string, string>>;
        assistant?: string;
        defaultUser?: string;
    }) {
        this.adapter = options.adapter;
        this._sendResponse = options.sendResponse;
        this.lang = options.lang;
        this.words = options.words;
        this._timeout = 30000;
        this.assistant = /^[\w-]+\.\d+$/.test(options.assistant || '') ? options.assistant! : '';
        this.defaultUser = options.defaultUser || 'admin';
    }

    /**
     * Get the voice assistant object.
     */
    getVoiceAssistant(): Record<string, unknown> {
        const { stt, tts } = this.capabilities;
        return {
            conversation_engine: ASSISTANT_ID,
            conversation_language: this.lang,
            language: this.lang,
            name: 'ioBroker',
            prefer_local_intents: false,
            // the frontend offers the microphone if there is an engine, and plays the answer if there is a voice
            stt_engine: stt ? ASSISTANT_ID : null,
            stt_language: stt ? this.lang : null,
            tts_engine: tts ? ASSISTANT_ID : null,
            tts_language: this.lang,
            tts_voice: null,
            wake_word_entity: null,
            wake_word_id: null,
            id: this.getVoiceAssistantId(),
        };
    }

    /**
     * Get the voice assistant id.
     */
    getVoiceAssistantId(): string {
        return ASSISTANT_ID;
    }

    /**
     * Create an event object.
     *
     * @param eventType type of event
     * @param data data to send in event
     * @param id id of subscription
     */
    makeEvent(eventType: string, data: unknown, id: number): Record<string, unknown> {
        return {
            id,
            type: 'event',
            event: {
                type: eventType,
                data,
                timestamp: new Date().toISOString(),
            },
        };
    }

    /**
     * A word of `admin/words.js` in the language of the adapter.
     *
     * @param key - the key of the text
     * @param fallback - the text if the words are not loaded
     */
    private text(key: string, fallback: string): string {
        const entry = this.words?.[key];
        return (entry && (entry[this.lang] || entry.en)) || fallback;
    }

    /**
     * Send events of one request to its client, if it is still there.
     *
     * @param ws websocket connection to client
     * @param events the events, see {@link makeEvent}
     */
    private sendEvents(ws: WsClient, events: Record<string, unknown>[]): void {
        if (ws?.readyState === WS_OPEN) {
            ws.send(JSON.stringify(events));
        }
    }

    /**
     * The event that carries an answer.
     *
     * @param text the answer
     * @param id id of the request
     * @param conversationId the conversation the answer belongs to
     * @param waitsForReply whether the answer asks something, so a voice dialog listens again
     */
    private answerEvent(
        text: unknown,
        id: number,
        conversationId?: number | string,
        waitsForReply = false,
    ): Record<string, unknown> {
        return this.makeEvent(
            'intent-end',
            {
                processed_locally: false,
                intent_output: {
                    response: {
                        speech: {
                            plain: {
                                speech: text,
                                extra_data: null,
                            },
                        },
                        card: {},
                        language: this.lang,
                        response_type: 'action_done',
                        data: { targets: [], success: [], failed: [] },
                    },
                    conversation_id: conversationId,
                    continue_conversation: waitsForReply,
                },
                conversation_id: conversationId,
            },
            id,
        );
    }

    /**
     * Send a speech response.
     *
     * @param text text to respond with
     * @param ws websocket connection to client
     * @param id id of message that requested a response
     * @param conversationId conversation id to send respond to
     */
    sendSpeechResponse(text: unknown, ws: WsClient, id: number, conversationId?: number | string): void {
        ws &&
            ws.send(JSON.stringify([this.answerEvent(text, id, conversationId), this.makeEvent('run-end', null, id)]));
    }

    /**
     * Ask the assistant something and wait for its reply.
     *
     * @param command the message of ioBroker.assistant
     * @param message what to send with it
     * @param timeout how long to wait, in ms
     */
    private async askAssistant<T>(command: string, message: Record<string, unknown>, timeout: number): Promise<T> {
        return ((await this.adapter.sendToAsync(this.assistant, command, message, { timeout })) ?? {}) as T;
    }

    /**
     * Find out whether the assistant can listen and speak. The frontend shows the microphone and plays
     * the answer accordingly, so this has to be known before the dialog opens.
     */
    private async updateCapabilities(): Promise<void> {
        if (!this.assistant || Date.now() - this.capabilities.checked < CAPABILITIES_TTL_MS) {
            return;
        }
        let stt = false;
        let tts = false;
        try {
            const alive = await this.adapter.getForeignStateAsync(`system.adapter.${this.assistant}.alive`);
            if (alive?.val) {
                const instance = await this.adapter.getForeignObjectAsync(`system.adapter.${this.assistant}`);
                // the assistant recognises speech for others exactly when its voice part is on
                stt = !!instance?.native?.voiceEnabled;
                const reply = await this.askAssistant<{ available?: boolean }>(
                    'ttsAvailable',
                    {},
                    CAPABILITIES_TIMEOUT_MS,
                );
                tts = !!reply.available;
            }
        } catch (e) {
            this.adapter.log.debug(`Cannot ask ${this.assistant} whether it speaks: ${(e as Error).message}`);
        }
        this.capabilities = { stt, tts, checked: Date.now() };
    }

    /**
     * Process a message.
     *
     * @param ws websocket connection to client
     * @param message message received
     */
    async processMessage(ws: WsClient, message: Record<string, unknown>): Promise<boolean> {
        if (message.type === 'assist_pipeline/pipeline/get') {
            await this.updateCapabilities();
            this._sendResponse(ws, message.id, this.getVoiceAssistant());
            return true;
        } else if (message.type === 'assist_pipeline/pipeline/list') {
            await this.updateCapabilities();
            this._sendResponse(ws, message.id, {
                pipelines: [this.getVoiceAssistant()],
                preferred_pipeline: this.getVoiceAssistantId(),
            });
            return true;
        } else if (message.type === 'assist_pipeline/run') {
            const input = (message.input as Record<string, unknown> | undefined) ?? {};
            const text = (message.text as string) || (input.text as string) || '';
            if (!this.assistant) {
                await this.askByState(ws, message, text);
                return true;
            }
            this._sendResponse(ws, message.id);
            const id = Number(message.id);
            const conversationId =
                typeof message.conversation_id === 'string' && message.conversation_id
                    ? message.conversation_id
                    : randomBytes(8).toString('hex');
            if (message.start_stage === 'stt') {
                this.startRecording(ws, id, conversationId, Number(input.sample_rate), message.end_stage === 'tts');
            } else {
                this.sendEvents(ws, [this.runStartEvent(id, conversationId)]);
                // not awaited: the answer takes as long as the model thinks
                void this.answer(ws, id, conversationId, text);
            }
            return true;
        }
        return false;
    }

    /**
     * The way without an assistant: write the question to the state `conversation`, and
     * {@link onStateChange} sends what is written back to it as the answer.
     *
     * @param ws websocket connection to client
     * @param message the request
     * @param text the question
     */
    private async askByState(ws: WsClient, message: Record<string, unknown>, text: string): Promise<void> {
        ws._subscribes.conversations = ws._subscribes.conversations || [];
        const conversationId = (message.conversation_id as number | string) || Date.now();
        this._sendResponse(ws, message.id);

        ws.send(
            JSON.stringify([
                this.runStartEvent(Number(message.id), conversationId),
                this.intentStartEvent(Number(message.id), conversationId, text),
            ]),
        );

        ws._subscribes.conversations.push({
            id: Number(message.id),
            conversationId,
            timer: this.adapter.setTimeout(
                (messageId: number) => {
                    this.sendSpeechResponse(
                        this.text('no_one_hears_you', 'No one hears you.'),
                        ws,
                        messageId,
                        conversationId,
                    );
                },
                this._timeout,
                Number(message.id),
            ),
        });

        await this.adapter.setState('conversation', text);
    }

    /**
     * The first event of a request.
     *
     * @param id id of the request
     * @param conversationId the conversation it belongs to
     * @param recording for a voice request: the number its audio is marked with, and where its answer is fetched
     * @param recording.handler the first byte of every piece of audio
     * @param recording.token names the spoken answer
     */
    private runStartEvent(
        id: number,
        conversationId: number | string,
        recording?: { handler: number; token: string },
    ): Record<string, unknown> {
        return this.makeEvent(
            'run-start',
            {
                pipeline: this.getVoiceAssistantId(),
                language: this.lang,
                conversation_id: conversationId,
                runner_data: {
                    stt_binary_handler_id: recording?.handler ?? null,
                    timeout: (this.assistant ? ASK_TIMEOUT_MS : this._timeout) / 1000,
                },
                ...(recording ? { tts_output: this.speechOutput(recording.token) } : {}),
            },
            id,
        );
    }

    /**
     * The event that says the question is being answered.
     *
     * @param id id of the request
     * @param conversationId the conversation it belongs to
     * @param text the question
     */
    private intentStartEvent(id: number, conversationId: number | string, text: string): Record<string, unknown> {
        return this.makeEvent(
            'intent-start',
            {
                engine: ASSISTANT_ID,
                language: this.lang,
                intent_input: text,
                conversation_id: conversationId,
                device_id: null,
                satellite_id: null,
                prefer_local_intents: false,
            },
            id,
        );
    }

    /**
     * Where the browser fetches a spoken answer.
     *
     * @param token names the answer
     */
    private speechOutput(token: string): Record<string, unknown> {
        return { token, url: `/api/tts_proxy/${token}.wav`, mime_type: 'audio/wav', stream_response: false };
    }

    /**
     * End a request with an error the dialog shows.
     *
     * @param ws websocket connection to client
     * @param id id of the request
     * @param code what went wrong, in the terms of Home Assistant
     * @param message what went wrong, for the user
     * @param token for a voice request: the answer the browser waits for
     */
    private fail(ws: WsClient, id: number, code: string, message: string, token?: string): void {
        this.sendEvents(ws, [this.makeEvent('error', { code, message }, id), this.makeEvent('run-end', null, id)]);
        if (token) {
            this.say(token, silentWav());
        }
    }

    /**
     * What to tell the user when the assistant did not reply at all.
     *
     * @param error what sendTo reported
     */
    private noReply(error: unknown): string {
        this.adapter.log.warn(`No reply from ${this.assistant}: ${(error as Error)?.message || String(error)}`);
        return this.text('assistant_no_reply', 'The assistant does not answer. Is %s running?').replace(
            '%s',
            this.assistant,
        );
    }

    /**
     * Let the assistant answer a question, and speak the answer if that was asked for.
     *
     * @param ws websocket connection to client
     * @param id id of the request
     * @param conversationId the conversation the question belongs to
     * @param text the question
     * @param speech for a voice request: the answer the browser waits for, and whether to speak it
     * @param speech.token names the spoken answer
     * @param speech.speak whether the answer is spoken
     */
    private async answer(
        ws: WsClient,
        id: number,
        conversationId: string,
        text: string,
        speech?: { token: string; speak: boolean },
    ): Promise<void> {
        this.sendEvents(ws, [this.intentStartEvent(id, conversationId, text)]);
        let reply: { answer?: string; error?: string };
        try {
            reply = await this.askAssistant(
                'ask',
                {
                    text,
                    // the assistant keeps one conversation per source, and names the source in its journal
                    source: `${this.adapter.namespace}:${ws.__auth?.username || this.defaultUser}`,
                    // asks the model for an answer that is short enough to listen to
                    ...(speech?.speak ? { spoken: true } : {}),
                },
                ASK_TIMEOUT_MS,
            );
        } catch (e) {
            this.fail(ws, id, 'intent-failed', this.noReply(e), speech?.token);
            return;
        }
        const answer = String(reply.answer ?? '').trim();
        if (reply.error || !answer) {
            this.fail(ws, id, 'intent-failed', reply.error || this.noReply('empty answer'), speech?.token);
            return;
        }
        // only a voice dialog listens again, and only after it has spoken
        const waitsForReply = !!speech?.speak && ENDS_WITH_QUESTION.test(answer);
        this.sendEvents(ws, [this.answerEvent(answer, id, conversationId, waitsForReply)]);
        if (speech) {
            await this.speak(ws, id, answer, speech);
        }
        this.sendEvents(ws, [this.makeEvent('run-end', null, id)]);
    }

    /**
     * Have the assistant read an answer, and hand it to the browser that waits for it.
     *
     * @param ws websocket connection to client
     * @param id id of the request
     * @param text what to say
     * @param speech the answer the browser waits for
     * @param speech.token names the spoken answer
     * @param speech.speak whether the answer is spoken
     */
    private async speak(
        ws: WsClient,
        id: number,
        text: string,
        speech: { token: string; speak: boolean },
    ): Promise<void> {
        if (!speech.speak) {
            this.say(speech.token, silentWav());
            return;
        }
        this.sendEvents(ws, [
            this.makeEvent(
                'tts-start',
                {
                    engine: ASSISTANT_ID,
                    language: this.lang,
                    voice: null,
                    tts_input: text,
                    acknowledge_override: false,
                },
                id,
            ),
        ]);
        let wav: Buffer | undefined;
        try {
            const reply = await this.askAssistant<{ audio?: string; error?: string }>(
                'tts',
                { text },
                SPEECH_TIMEOUT_MS,
            );
            if (reply.audio) {
                wav = Buffer.from(reply.audio, 'base64');
            } else {
                this.adapter.log.warn(`${this.assistant} could not speak the answer: ${reply.error || 'no audio'}`);
            }
        } catch (e) {
            this.adapter.log.warn(`${this.assistant} could not speak the answer: ${(e as Error).message}`);
        }
        // The answer is on the screen already. Without a voice the dialog gets silence and goes on.
        this.say(speech.token, wav ?? silentWav());
        this.sendEvents(ws, [
            this.makeEvent(
                'tts-end',
                {
                    tts_output: {
                        media_id: `media-source://tts/${ASSISTANT_ID}?message=${encodeURIComponent(text)}`,
                        ...this.speechOutput(speech.token),
                    },
                },
                id,
            ),
        ]);
    }

    /**
     * Begin a voice request: tell the frontend where to send the audio and where to get the answer.
     *
     * @param ws websocket connection to client
     * @param id id of the request
     * @param conversationId the conversation it belongs to
     * @param sampleRate samples per second of the microphone
     * @param speak whether the frontend wants the answer spoken
     */
    private startRecording(ws: WsClient, id: number, conversationId: string, sampleRate: number, speak: boolean): void {
        if (!(sampleRate > 0)) {
            sampleRate = 16000;
        }
        ws._recordings ??= new Map();
        // one byte marks the audio of a request, and 0 is no number the frontend takes
        const handler = ((ws._lastRecording ?? 0) % 255) + 1;
        ws._lastRecording = handler;
        const token = randomBytes(16).toString('hex');
        this.expectSpeech(token);
        ws._recordings.set(handler, {
            id,
            conversationId,
            sampleRate,
            chunks: [],
            bytes: 0,
            detector: new SpeechEndDetector(sampleRate),
            timer: this.adapter.setTimeout(() => void this.finishRecording(ws, handler), NO_AUDIO_TIMEOUT_MS),
            token,
            speak: speak && this.capabilities.tts,
        });
        this.sendEvents(ws, [
            this.runStartEvent(id, conversationId, { handler, token }),
            this.makeEvent(
                'stt-start',
                {
                    engine: ASSISTANT_ID,
                    metadata: {
                        language: this.lang,
                        format: 'wav',
                        codec: 'pcm',
                        bit_rate: 16,
                        sample_rate: sampleRate,
                        channel: 1,
                    },
                    audio_processing: {
                        requires_external_vad: false,
                        prefers_auto_gain_enabled: true,
                        prefers_noise_reduction_enabled: true,
                    },
                },
                id,
            ),
        ]);
    }

    /**
     * Take a piece of audio of a voice request. The frontend sends the microphone as binary messages:
     * the number of the request in the first byte, then 16-bit mono samples. A message with nothing but
     * the number ends the recording (the user pressed the microphone again).
     *
     * @param ws websocket connection to client
     * @param data the binary message
     */
    processAudio(ws: WsClient, data: Buffer): void {
        if (!Buffer.isBuffer(data) || !data.length) {
            return;
        }
        const handler = data[0];
        const recording = ws._recordings?.get(handler);
        if (!recording) {
            return;
        }
        if (data.length > 1) {
            // the detector ends a recording after half a minute, but only once a piece is complete
            const room = recording.sampleRate * 2 * MAX_RECORDING_S - recording.bytes;
            const pcm = data.subarray(1, 1 + Math.max(0, room));
            recording.chunks.push(pcm);
            recording.bytes += pcm.length;
            this.adapter.clearTimeout(recording.timer);
            recording.timer = this.adapter.setTimeout(
                () => void this.finishRecording(ws, handler),
                NO_AUDIO_TIMEOUT_MS,
            );
            if (recording.detector.push(pcm) !== 'done') {
                return;
            }
        }
        void this.finishRecording(ws, handler);
    }

    /**
     * The recording is complete: recognise it, and answer what was said.
     *
     * @param ws websocket connection to client
     * @param handler the number the audio of the request is marked with
     */
    private async finishRecording(ws: WsClient, handler: number): Promise<void> {
        const recording = ws._recordings?.get(handler);
        if (!recording) {
            return;
        }
        ws._recordings!.delete(handler);
        this.adapter.clearTimeout(recording.timer);
        const { id, token } = recording;
        const nothingHeard = (): void =>
            this.fail(
                ws,
                id,
                'stt-no-text-recognized',
                this.text('assistant_nothing_heard', 'I did not hear anything.'),
                token,
            );

        const { pcm, sampleRate } = downsample(Buffer.concat(recording.chunks), recording.sampleRate);
        if (!pcm.length) {
            nothingHeard();
            return;
        }
        let reply: { text?: string; error?: string };
        try {
            reply = await this.askAssistant(
                'transcribe',
                { audio: pcm.toString('base64'), format: 'pcm', sampleRate },
                SPEECH_TIMEOUT_MS,
            );
        } catch (e) {
            this.fail(ws, id, 'stt-stream-failed', this.noReply(e), token);
            return;
        }
        if (reply.error) {
            this.fail(ws, id, 'stt-stream-failed', reply.error, token);
            return;
        }
        const text = String(reply.text ?? '').trim();
        if (!text) {
            nothingHeard();
            return;
        }
        // this is what makes the frontend stop recording and show what was understood
        this.sendEvents(ws, [this.makeEvent('stt-end', { stt_output: { text } }, id)]);
        await this.answer(ws, id, recording.conversationId, text, { token, speak: recording.speak });
    }

    /**
     * Forget the voice requests of a connection that closed.
     *
     * @param ws websocket connection to client
     */
    clearWs(ws: WsClient): void {
        for (const recording of ws._recordings?.values() ?? []) {
            this.adapter.clearTimeout(recording.timer);
            this.say(recording.token, silentWav());
        }
        ws._recordings?.clear();
    }

    /**
     * Note that a browser is going to ask for a spoken answer that does not exist yet.
     *
     * @param token names the answer
     */
    private expectSpeech(token: string): void {
        let resolve!: (wav: Buffer) => void;
        const audio = new Promise<Buffer>(done => (resolve = done));
        const timer = this.adapter.setTimeout(() => this.say(token, silentWav()), SPEECH_TTL_MS);
        this.speeches.set(token, { audio, resolve, timer });
    }

    /**
     * Hand a spoken answer to the browser that waits for it.
     *
     * @param token names the answer
     * @param wav the answer as a WAV file
     */
    private say(token: string, wav: Buffer): void {
        const speech = this.speeches.get(token);
        if (!speech) {
            return;
        }
        speech.resolve(wav);
        this.adapter.clearTimeout(speech.timer);
        speech.timer = this.adapter.setTimeout(() => this.speeches.delete(token), SPEECH_KEEP_MS);
    }

    /**
     * Answer the request of a browser for a spoken answer. The browser asks as soon as the voice
     * request starts, so the reply waits until the answer is known and read.
     *
     * No login is asked for: an audio element cannot send one. The token in the address is random,
     * known to the one connection that started the request, and good for a few minutes.
     *
     * @param req the request
     * @param res the response
     */
    async replyWithSpeech(req: SpeechRequest, res: SpeechResponse): Promise<void> {
        const speech = this.speeches.get(String(req.params.token || '').replace(/\.wav$/, ''));
        if (!speech) {
            res.status(404).end();
            return;
        }
        const wav = await speech.audio;
        if (res.writableEnded) {
            return;
        }
        const headers = { 'Content-Type': 'audio/wav', 'Cache-Control': 'no-store', 'Accept-Ranges': 'bytes' };
        // Safari plays nothing it cannot ask for in parts
        const ranges = req.range(wav.length);
        if (Array.isArray(ranges) && ranges.length === 1) {
            const { start, end } = ranges[0];
            res.status(206)
                .set({ ...headers, 'Content-Range': `bytes ${start}-${end}/${wav.length}` })
                .end(wav.subarray(start, end + 1));
            return;
        }
        res.status(200).set(headers).end(wav);
    }

    /**
     * Release the timers, and every browser that still waits for an answer.
     */
    cleanup(): void {
        for (const [token, speech] of this.speeches) {
            speech.resolve(silentWav());
            this.adapter.clearTimeout(speech.timer);
            this.speeches.delete(token);
        }
    }

    /**
     * Handle ioBroker state change.
     *
     * @param id id of object whose state changed
     * @param state state that changed
     * @param websocketServer websocket server to talk to all clients
     */
    onStateChange(id: string, state: ioBroker.State | null | undefined, websocketServer: WsServer): void {
        if (state) {
            if (id === `${this.adapter.namespace}.conversation`) {
                if (state.ack) {
                    if (websocketServer) {
                        for (const client of websocketServer.clients) {
                            if (client._subscribes?.conversations && client.readyState === WS_OPEN) {
                                for (const conversation of client._subscribes.conversations) {
                                    conversation.timer && this.adapter.clearTimeout(conversation.timer);
                                    this.sendSpeechResponse(
                                        state.val,
                                        client,
                                        conversation.id,
                                        conversation.conversationId,
                                    );
                                }
                            }
                        }
                    }
                }
            }
        }
    }

    /**
     * Augment services object with supported service calls from this module.
     *
     * @param services to report to frontend
     */
    augmentServices(services: Record<string, unknown>): void {
        services.conversation = {
            process: {
                name: 'Process',
                description: 'Launches a conversation from a transcribed text.',
                fields: {
                    text: {
                        example: 'Turn all lights on',
                        required: true,
                        selector: { text: null },
                        name: 'Text',
                        description: 'Transcribed text input.',
                    },
                    language: {
                        example: 'NL',
                        selector: { text: null },
                        name: 'Language',
                        description: 'Language of text. Defaults to server language.',
                    },
                    agent_id: {
                        example: 'homeassistant',
                        selector: { conversation_agent: null },
                        name: 'Agent',
                        description:
                            'Conversation agent to process your request. The conversation agent is the brains of your assistant. It processes the incoming text commands.',
                    },
                },
                response: { optional: true },
            },
            reload: {
                name: 'Reload',
                description: 'Reloads the intent configuration.',
                fields: {
                    language: {
                        example: 'NL',
                        selector: { text: null },
                        name: 'Language',
                        description: 'Language to clear cached intents for. Defaults to server language.',
                    },
                    agent_id: {
                        example: 'homeassistant',
                        selector: { conversation_agent: null },
                        name: 'Agent',
                        description: 'Conversation agent to reload.',
                    },
                },
            },
        };
        delete services.conversation;
    }
}

export = ConversationModule;
