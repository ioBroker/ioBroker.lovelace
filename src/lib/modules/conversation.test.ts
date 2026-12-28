import { expect } from 'chai';
import ConversationModule from './conversation';

const WORDS = {
    no_one_hears_you: { en: 'No one hears you.' },
    assistant_no_reply: { en: 'The assistant does not answer. Is %s running?' },
    assistant_nothing_heard: { en: 'I did not hear anything.' },
};

interface Sent {
    command: string;
    message: any;
    options: any;
}

/** What the assistant replies to a message, or an error to reject with */
type Replies = Record<string, (message: any) => unknown>;

interface Timer {
    cb: (...args: any[]) => void;
    ms: number;
    args: any[];
}

/**
 * An adapter that records what it is asked, and answers messages to the assistant from `replies`
 *
 * @param replies - what the assistant replies, by command
 * @param assistant - what is known about the instance of the assistant
 * @param assistant.alive - whether it runs
 * @param assistant.voiceEnabled - whether its voice part is on
 */
function makeAdapter(
    replies: Replies = {},
    assistant = { alive: true, voiceEnabled: true },
): {
    adapter: any;
    sent: Sent[];
    states: Record<string, unknown>;
    timers: Set<Timer>;
} {
    const sent: Sent[] = [];
    const states: Record<string, unknown> = {};
    const timers = new Set<Timer>();
    const adapter = {
        namespace: 'lovelace.0',
        log: { debug: () => {}, info: () => {}, warn: () => {} },
        setState: (id: string, value: unknown) => {
            states[id] = value;
            return Promise.resolve();
        },
        setTimeout: (cb: (...args: any[]) => void, ms: number, ...args: any[]) => {
            const timer = { cb, ms, args };
            timers.add(timer);
            return timer;
        },
        clearTimeout: (timer: Timer) => timers.delete(timer),
        sendToAsync: (instance: string, command: string, message: unknown, options: unknown) => {
            sent.push({ command, message, options });
            expect(instance).to.equal('assistant.0');
            const reply = replies[command];
            if (!reply) {
                return Promise.reject(new Error('Timeout exceeded'));
            }
            return Promise.resolve(reply(message));
        },
        getForeignStateAsync: () => Promise.resolve({ val: assistant.alive }),
        getForeignObjectAsync: () => Promise.resolve({ native: { voiceEnabled: assistant.voiceEnabled } }),
    };
    return { adapter, sent, states, timers };
}

/**
 * The module, with or without an assistant
 *
 * @param adapter - see makeAdapter
 * @param assistant - the instance chosen in the settings
 */
function makeModule(adapter: unknown, assistant = 'assistant.0'): InstanceType<typeof ConversationModule> {
    return new ConversationModule({
        adapter: adapter as ioBroker.Adapter,
        sendResponse: (ws: any, id: unknown, result?: unknown) =>
            ws.send(JSON.stringify({ id: Number(id), type: 'result', success: true, result: result || null })),
        lang: 'en',
        words: WORDS,
        assistant,
        defaultUser: 'admin',
    });
}

/**
 * A connection of the frontend that keeps what it is sent
 *
 * @param username - who is logged in
 */
function makeWs(username?: string): any {
    const ws = {
        readyState: 1,
        received: [] as any[],
        _subscribes: {} as Record<string, unknown>,
        __auth: username ? { username } : {},
        send(data: string) {
            const parsed = JSON.parse(data);
            ws.received.push(...(Array.isArray(parsed) ? parsed : [parsed]));
        },
    };
    return ws;
}

/**
 * The names of the events a connection got, in order
 *
 * @param ws - the connection
 */
function eventTypes(ws: any): string[] {
    return ws.received.filter((m: any) => m.type === 'event').map((m: any) => m.event.type);
}

/**
 * The data of one event a connection got
 *
 * @param ws - the connection
 * @param type - the name of the event
 */
function eventData(ws: any, type: string): any {
    return ws.received.find((m: any) => m.type === 'event' && m.event.type === type)?.event.data;
}

/** Let everything that is waiting for a promise run */
async function settle(): Promise<void> {
    for (let i = 0; i < 10; i++) {
        await new Promise(resolve => setImmediate(resolve));
    }
}

/**
 * One binary message of the frontend: the number of the request, then the samples
 *
 * @param handler - the number of the request
 * @param ms - how much audio
 * @param amplitude - how loud, 0 for silence
 * @param rate - samples per second
 */
function audio(handler: number, ms = 0, amplitude = 0, rate = 48000): Buffer {
    const samples = Math.round((rate * ms) / 1000);
    const data = Buffer.alloc(1 + samples * 2);
    data[0] = handler;
    for (let i = 0; i < samples; i++) {
        data.writeInt16LE(Math.round(amplitude * Math.sin((2 * Math.PI * 220 * i) / rate)), 1 + i * 2);
    }
    return data;
}

/**
 * Fetch a spoken answer the way a browser does
 *
 * @param mod - the module
 * @param url - the address the frontend was told
 * @param range - the part a browser asks for, as express reports it
 */
async function fetchSpeech(
    mod: InstanceType<typeof ConversationModule>,
    url: string,
    range?: { start: number; end: number },
): Promise<{ status: number; headers: Record<string, string>; body?: Buffer }> {
    const result: { status: number; headers: Record<string, string>; body?: Buffer } = { status: 0, headers: {} };
    const res = {
        writableEnded: false,
        status(code: number) {
            result.status = code;
            return res;
        },
        set(headers: Record<string, string>) {
            Object.assign(result.headers, headers);
            return res;
        },
        end(body?: Buffer) {
            result.body = body;
            res.writableEnded = true;
        },
    };
    await mod.replyWithSpeech(
        { params: { token: url.split('/').pop() }, range: () => (range ? [range] : undefined) },
        res,
    );
    return result;
}

describe('modules/conversation', function () {
    describe('without an assistant', function () {
        it('offers a chat without a microphone', async function () {
            const { adapter, sent } = makeAdapter();
            const mod = makeModule(adapter, '');
            const ws = makeWs();
            await mod.processMessage(ws, { id: 1, type: 'assist_pipeline/pipeline/list' });
            const { pipelines, preferred_pipeline } = ws.received[0].result;
            expect(preferred_pipeline).to.equal(pipelines[0].id);
            expect(pipelines[0]).to.include({ stt_engine: null, tts_engine: null, language: 'en' });
            expect(sent).to.have.lengthOf(0);
        });

        it('writes the question to the state conversation and answers with what is written back', async function () {
            const { adapter, states, sent, timers } = makeAdapter();
            const mod = makeModule(adapter, '');
            const ws = makeWs();
            await mod.processMessage(ws, {
                id: 7,
                type: 'assist_pipeline/run',
                start_stage: 'intent',
                end_stage: 'intent',
                input: { text: 'Is a window open?' },
            });
            expect(states.conversation).to.equal('Is a window open?');
            expect(sent).to.have.lengthOf(0);
            expect(eventTypes(ws)).to.deep.equal(['run-start', 'intent-start']);

            mod.onStateChange('lovelace.0.conversation', { val: 'No.', ack: true } as ioBroker.State, {
                clients: new Set([ws]),
            });
            expect(eventTypes(ws)).to.deep.equal(['run-start', 'intent-start', 'intent-end', 'run-end']);
            expect(eventData(ws, 'intent-end').intent_output.response.speech.plain.speech).to.equal('No.');
            expect(timers.size).to.equal(0);
        });

        it('says so when nobody answers', async function () {
            const { adapter, timers } = makeAdapter();
            const mod = makeModule(adapter, '');
            const ws = makeWs();
            await mod.processMessage(ws, { id: 7, type: 'assist_pipeline/run', input: { text: 'Hello?' } });
            const [timer] = [...timers];
            timer.cb(...timer.args);
            expect(eventData(ws, 'intent-end').intent_output.response.speech.plain.speech).to.equal(
                'No one hears you.',
            );
        });

        it('ignores an instance name that is none', async function () {
            const { adapter, states } = makeAdapter();
            const mod = makeModule(adapter, 'system.adapter.assistant.0; rm');
            await mod.processMessage(makeWs(), { id: 7, type: 'assist_pipeline/run', input: { text: 'Hello?' } });
            expect(states.conversation).to.equal('Hello?');
        });
    });

    describe('what the assistant can do', function () {
        it('offers the microphone and the voice the assistant has', async function () {
            const { adapter } = makeAdapter({ ttsAvailable: () => ({ available: true }) });
            const mod = makeModule(adapter);
            const ws = makeWs();
            await mod.processMessage(ws, { id: 1, type: 'assist_pipeline/pipeline/get' });
            expect(ws.received[0].result).to.include({ stt_engine: 'iobroker', tts_engine: 'iobroker' });
        });

        it('offers neither when the assistant has no voice', async function () {
            const { adapter } = makeAdapter(
                { ttsAvailable: () => ({ available: false }) },
                { alive: true, voiceEnabled: false },
            );
            const mod = makeModule(adapter);
            const ws = makeWs();
            await mod.processMessage(ws, { id: 1, type: 'assist_pipeline/pipeline/get' });
            expect(ws.received[0].result).to.include({ stt_engine: null, tts_engine: null });
        });

        it('does not wait for an assistant that is not running', async function () {
            const { adapter, sent } = makeAdapter({}, { alive: false, voiceEnabled: true });
            const mod = makeModule(adapter);
            const ws = makeWs();
            await mod.processMessage(ws, { id: 1, type: 'assist_pipeline/pipeline/get' });
            expect(ws.received[0].result).to.include({ stt_engine: null, tts_engine: null });
            expect(sent).to.have.lengthOf(0);
        });

        it('asks once for several dialogs in a row', async function () {
            const { adapter, sent } = makeAdapter({ ttsAvailable: () => ({ available: true }) });
            const mod = makeModule(adapter);
            await mod.processMessage(makeWs(), { id: 1, type: 'assist_pipeline/pipeline/list' });
            await mod.processMessage(makeWs(), { id: 2, type: 'assist_pipeline/pipeline/get' });
            expect(sent.map(s => s.command)).to.deep.equal(['ttsAvailable']);
        });
    });

    describe('a question as text', function () {
        const run = { id: 5, type: 'assist_pipeline/run', start_stage: 'intent', end_stage: 'intent' };

        it('asks the assistant and shows its answer', async function () {
            const { adapter, sent, states } = makeAdapter({ ask: () => ({ answer: 'No window is open.' }) });
            const mod = makeModule(adapter);
            const ws = makeWs('anna');
            expect(await mod.processMessage(ws, { ...run, input: { text: 'Is a window open?' } })).to.equal(true);
            await settle();

            expect(sent).to.have.lengthOf(1);
            expect(sent[0].command).to.equal('ask');
            // one conversation per user, and no request for a short answer: it is read, not heard
            expect(sent[0].message).to.deep.equal({ text: 'Is a window open?', source: 'lovelace.0:anna' });
            expect(sent[0].options.timeout).to.be.at.least(60000);
            expect(states).to.deep.equal({});

            expect(ws.received[0]).to.include({ id: 5, type: 'result', success: true });
            expect(eventTypes(ws)).to.deep.equal(['run-start', 'intent-start', 'intent-end', 'run-end']);
            expect(ws.received.every((m: any) => m.id === 5)).to.equal(true);
            expect(eventData(ws, 'run-start').runner_data.stt_binary_handler_id).to.equal(null);
            expect(eventData(ws, 'intent-start').intent_input).to.equal('Is a window open?');
            const output = eventData(ws, 'intent-end').intent_output;
            expect(output.response.speech.plain.speech).to.equal('No window is open.');
            expect(output.response.response_type).to.equal('action_done');
            // the frontend sends this back with the next question of the dialog
            expect(output.conversation_id).to.equal(eventData(ws, 'run-start').conversation_id).and.to.be.a('string');
        });

        it('keeps the conversation the frontend names', async function () {
            const { adapter } = makeAdapter({ ask: () => ({ answer: 'Yes.' }) });
            const ws = makeWs();
            await makeModule(adapter).processMessage(ws, {
                ...run,
                conversation_id: 'abc',
                input: { text: 'And now?' },
            });
            await settle();
            expect(eventData(ws, 'intent-end').intent_output.conversation_id).to.equal('abc');
        });

        it('asks as the default user without a login', async function () {
            const { adapter, sent } = makeAdapter({ ask: () => ({ answer: 'Yes.' }) });
            await makeModule(adapter).processMessage(makeWs(), { ...run, input: { text: 'Hello' } });
            await settle();
            expect(sent[0].message.source).to.equal('lovelace.0:admin');
        });

        it('does not listen again after a question that was only read', async function () {
            const { adapter } = makeAdapter({ ask: () => ({ answer: 'Which lamp?' }) });
            const ws = makeWs();
            await makeModule(adapter).processMessage(ws, { ...run, input: { text: 'Lamp on' } });
            await settle();
            expect(eventData(ws, 'intent-end').intent_output.continue_conversation).to.equal(false);
        });

        it('shows what the assistant reports as an error', async function () {
            const { adapter } = makeAdapter({ ask: () => ({ error: 'agent not ready' }) });
            const ws = makeWs();
            await makeModule(adapter).processMessage(ws, { ...run, input: { text: 'Hello' } });
            await settle();
            expect(eventTypes(ws)).to.deep.equal(['run-start', 'intent-start', 'error', 'run-end']);
            expect(eventData(ws, 'error')).to.deep.equal({ code: 'intent-failed', message: 'agent not ready' });
        });

        it('says which instance does not answer', async function () {
            const { adapter } = makeAdapter({});
            const ws = makeWs();
            await makeModule(adapter).processMessage(ws, { ...run, input: { text: 'Hello' } });
            await settle();
            expect(eventData(ws, 'error').message).to.equal('The assistant does not answer. Is assistant.0 running?');
        });

        it('sends nothing to a connection that is gone', async function () {
            const { adapter } = makeAdapter({ ask: () => ({ answer: 'Yes.' }) });
            const ws = makeWs();
            await makeModule(adapter).processMessage(ws, { ...run, input: { text: 'Hello' } });
            ws.readyState = 3;
            const before = ws.received.length;
            await settle();
            expect(ws.received).to.have.lengthOf(before);
        });
    });

    describe('a question by voice', function () {
        const run = {
            id: 9,
            type: 'assist_pipeline/run',
            start_stage: 'stt',
            end_stage: 'tts',
            input: { sample_rate: 48000 },
        };
        const WAV = Buffer.from('RIFF....WAVEfmt the answer, spoken');

        /**
         * An assistant that understands, answers and speaks
         *
         * @param answer - what it answers
         */
        function assistant(answer = 'It is 21 degrees.'): Replies {
            return {
                ttsAvailable: () => ({ available: true }),
                transcribe: () => ({ text: 'How warm is it?' }),
                ask: () => ({ answer }),
                tts: () => ({ audio: WAV.toString('base64'), mime: 'audio/wav' }),
            };
        }

        /**
         * A module that knows what its assistant can do, as it does once the dialog is open
         *
         * @param replies - what the assistant replies
         */
        async function openDialog(replies: Replies): Promise<ReturnType<typeof makeAdapter> & { mod: any; ws: any }> {
            const made = makeAdapter(replies);
            const mod = makeModule(made.adapter);
            await mod.processMessage(makeWs(), { id: 1, type: 'assist_pipeline/pipeline/get' });
            made.sent.length = 0;
            return { ...made, mod, ws: makeWs('anna') };
        }

        it('tells the frontend where to send the microphone and where the answer will be', async function () {
            const { mod, ws } = await openDialog(assistant());
            await mod.processMessage(ws, run);
            expect(eventTypes(ws)).to.deep.equal(['run-start', 'stt-start']);
            const start = eventData(ws, 'run-start');
            expect(start.runner_data.stt_binary_handler_id).to.equal(1);
            expect(start.tts_output.url).to.match(/^\/api\/tts_proxy\/[0-9a-f]{32}\.wav$/);
            expect(start.tts_output.mime_type).to.equal('audio/wav');
            expect(eventData(ws, 'stt-start').metadata.sample_rate).to.equal(48000);
        });

        it('recognises the recording, answers, and speaks the answer', async function () {
            const { mod, ws, sent } = await openDialog(assistant());
            await mod.processMessage(ws, run);
            mod.processAudio(ws, audio(1, 300));
            mod.processAudio(ws, audio(1, 600, 4000));
            // the user presses the microphone again
            mod.processAudio(ws, audio(1));
            await settle();

            expect(sent.map(s => s.command)).to.deep.equal(['transcribe', 'ask', 'tts']);
            // 0.9 s of 48 kHz arrive as 16 kHz
            expect(sent[0].message).to.include({ format: 'pcm', sampleRate: 16000 });
            expect(Buffer.from(sent[0].message.audio, 'base64').length).to.equal(0.9 * 16000 * 2);
            // the answer is heard, so the model is asked to keep it short
            expect(sent[1].message).to.deep.equal({
                text: 'How warm is it?',
                source: 'lovelace.0:anna',
                spoken: true,
            });
            expect(sent[2].message).to.deep.equal({ text: 'It is 21 degrees.' });

            expect(eventTypes(ws)).to.deep.equal([
                'run-start',
                'stt-start',
                'stt-end',
                'intent-start',
                'intent-end',
                'tts-start',
                'tts-end',
                'run-end',
            ]);
            expect(eventData(ws, 'stt-end').stt_output.text).to.equal('How warm is it?');
            expect(eventData(ws, 'intent-end').intent_output.response.speech.plain.speech).to.equal(
                'It is 21 degrees.',
            );

            const speech = await fetchSpeech(mod, eventData(ws, 'run-start').tts_output.url);
            expect(speech.status).to.equal(200);
            expect(speech.headers['Content-Type']).to.equal('audio/wav');
            expect(speech.body!.equals(WAV)).to.equal(true);
            expect(eventData(ws, 'tts-end').tts_output.url).to.equal(eventData(ws, 'run-start').tts_output.url);
        });

        it('lets the browser wait for the answer it asks for at once', async function () {
            const { mod, ws } = await openDialog(assistant());
            await mod.processMessage(ws, run);
            // the frontend starts to play the answer when the request starts
            const speech = fetchSpeech(mod, eventData(ws, 'run-start').tts_output.url);
            mod.processAudio(ws, audio(1, 500, 4000));
            mod.processAudio(ws, audio(1));
            expect((await speech).body!.equals(WAV)).to.equal(true);
        });

        it('notices by itself when the speaker has finished', async function () {
            const { mod, ws, sent } = await openDialog(assistant());
            await mod.processMessage(ws, run);
            mod.processAudio(ws, audio(1, 300));
            mod.processAudio(ws, audio(1, 700, 4000));
            mod.processAudio(ws, audio(1, 500));
            await settle();
            expect(sent).to.have.lengthOf(0);
            mod.processAudio(ws, audio(1, 500));
            await settle();
            expect(sent[0].command).to.equal('transcribe');
            // audio that still arrives belongs to nothing
            mod.processAudio(ws, audio(1, 100));
            mod.processAudio(ws, audio(1));
            await settle();
            expect(sent.map(s => s.command)).to.deep.equal(['transcribe', 'ask', 'tts']);
        });

        it('listens again after an answer that asks something', async function () {
            const { mod, ws } = await openDialog(assistant('Which lamp do you mean?'));
            await mod.processMessage(ws, run);
            mod.processAudio(ws, audio(1, 500, 4000));
            mod.processAudio(ws, audio(1));
            await settle();
            expect(eventData(ws, 'intent-end').intent_output.continue_conversation).to.equal(true);
        });

        it('says so when nothing was understood, and plays silence', async function () {
            const { mod, ws, sent } = await openDialog({ ...assistant(), transcribe: () => ({ text: ' ' }) });
            await mod.processMessage(ws, run);
            mod.processAudio(ws, audio(1, 500));
            mod.processAudio(ws, audio(1));
            await settle();
            expect(sent.map(s => s.command)).to.deep.equal(['transcribe']);
            expect(eventTypes(ws)).to.deep.equal(['run-start', 'stt-start', 'error', 'run-end']);
            expect(eventData(ws, 'error')).to.deep.equal({
                code: 'stt-no-text-recognized',
                message: 'I did not hear anything.',
            });
            const speech = await fetchSpeech(mod, eventData(ws, 'run-start').tts_output.url);
            expect(speech.status).to.equal(200);
            expect(speech.body!.toString('latin1', 0, 4)).to.equal('RIFF');
        });

        it('shows why the assistant cannot recognise speech', async function () {
            const { mod, ws } = await openDialog({
                ...assistant(),
                transcribe: () => ({ error: 'speech recognition is not configured' }),
            });
            await mod.processMessage(ws, run);
            mod.processAudio(ws, audio(1, 500, 4000));
            mod.processAudio(ws, audio(1));
            await settle();
            expect(eventData(ws, 'error')).to.deep.equal({
                code: 'stt-stream-failed',
                message: 'speech recognition is not configured',
            });
        });

        it('gives up a recording that gets no audio', async function () {
            const { mod, ws, sent, timers } = await openDialog(assistant());
            await mod.processMessage(ws, run);
            const timer = [...timers].find(t => t.ms === 10000)!;
            timer.cb(...timer.args);
            await settle();
            expect(sent).to.have.lengthOf(0);
            expect(eventData(ws, 'error').code).to.equal('stt-no-text-recognized');
        });

        it('shows the answer without a voice when the assistant cannot speak it', async function () {
            const { mod, ws } = await openDialog({ ...assistant(), tts: () => ({ error: 'no voice' }) });
            await mod.processMessage(ws, run);
            mod.processAudio(ws, audio(1, 500, 4000));
            mod.processAudio(ws, audio(1));
            await settle();
            expect(eventTypes(ws)).to.include.members(['intent-end', 'tts-end', 'run-end']);
            expect(eventTypes(ws)).to.not.include('error');
            const speech = await fetchSpeech(mod, eventData(ws, 'run-start').tts_output.url);
            expect(speech.body!.toString('latin1', 0, 4)).to.equal('RIFF');
        });

        it('does not ask for a voice the frontend does not want', async function () {
            const { mod, ws, sent } = await openDialog(assistant());
            await mod.processMessage(ws, { ...run, end_stage: 'intent' });
            mod.processAudio(ws, audio(1, 500, 4000));
            mod.processAudio(ws, audio(1));
            await settle();
            expect(sent.map(s => s.command)).to.deep.equal(['transcribe', 'ask']);
            expect(sent[1].message).to.not.have.property('spoken');
            expect(eventTypes(ws)).to.not.include('tts-start');
            // the frontend plays the address it was given in any case
            expect((await fetchSpeech(mod, eventData(ws, 'run-start').tts_output.url)).status).to.equal(200);
        });

        it('keeps no more of a recording than it can use', async function () {
            const { mod, ws, sent } = await openDialog(assistant());
            await mod.processMessage(ws, { ...run, input: { sample_rate: 16000 } });
            // one piece of two minutes
            mod.processAudio(ws, audio(1, 120000, 4000, 16000));
            await settle();
            expect(sent[0].command).to.equal('transcribe');
            expect(Buffer.from(sent[0].message.audio, 'base64').length).to.equal(35 * 16000 * 2);
        });

        it('keeps two requests of one connection apart', async function () {
            const { mod, ws, sent } = await openDialog(assistant());
            await mod.processMessage(ws, run);
            await mod.processMessage(ws, { ...run, id: 10 });
            const handlers = ws.received
                .filter((m: any) => m.event?.type === 'run-start')
                .map((m: any) => m.event.data.runner_data.stt_binary_handler_id);
            expect(handlers).to.deep.equal([1, 2]);
            mod.processAudio(ws, audio(2, 500, 4000));
            mod.processAudio(ws, audio(2));
            await settle();
            expect(sent[0].command).to.equal('transcribe');
            expect(ws.received.filter((m: any) => m.event?.type === 'stt-end').map((m: any) => m.id)).to.deep.equal([
                10,
            ]);
        });

        it('ignores audio that belongs to no request', async function () {
            const { mod, ws, sent } = await openDialog(assistant());
            mod.processAudio(ws, audio(1, 100, 4000));
            mod.processAudio(ws, Buffer.alloc(0));
            await mod.processMessage(ws, run);
            mod.processAudio(ws, audio(7, 100, 4000));
            mod.processAudio(ws, audio(7));
            await settle();
            expect(sent).to.have.lengthOf(0);
        });

        it('forgets the recordings of a connection that closed', async function () {
            const { mod, ws, sent, timers } = await openDialog(assistant());
            await mod.processMessage(ws, run);
            const url = eventData(ws, 'run-start').tts_output.url;
            mod.clearWs(ws);
            mod.processAudio(ws, audio(1, 500, 4000));
            mod.processAudio(ws, audio(1));
            await settle();
            expect(sent).to.have.lengthOf(0);
            expect([...timers].some(t => t.ms === 10000)).to.equal(false);
            // a browser that still waits is released
            expect((await fetchSpeech(mod, url)).status).to.equal(200);
        });
    });

    describe('the spoken answer', function () {
        it('does not exist under a name nobody was given', async function () {
            const { adapter } = makeAdapter();
            const speech = await fetchSpeech(makeModule(adapter), '/api/tts_proxy/0123456789abcdef.wav');
            expect(speech.status).to.equal(404);
        });

        it('comes in parts for a browser that asks for parts', async function () {
            const { adapter } = makeAdapter({ ttsAvailable: () => ({ available: true }) });
            const mod = makeModule(adapter);
            const ws = makeWs();
            await mod.processMessage(ws, {
                id: 3,
                type: 'assist_pipeline/run',
                start_stage: 'stt',
                end_stage: 'intent',
            });
            const url = eventData(ws, 'run-start').tts_output.url;
            mod.clearWs(ws);
            const whole = await fetchSpeech(mod, url);
            const part = await fetchSpeech(mod, url, { start: 0, end: 1 });
            expect(part.status).to.equal(206);
            expect(part.headers['Content-Range']).to.equal(`bytes 0-1/${whole.body!.length}`);
            expect(part.body!.toString('latin1')).to.equal('RI');
        });

        it('is released when the adapter stops', async function () {
            const { adapter, timers } = makeAdapter({ ttsAvailable: () => ({ available: true }) });
            const mod = makeModule(adapter);
            const ws = makeWs();
            await mod.processMessage(ws, { id: 3, type: 'assist_pipeline/run', start_stage: 'stt', end_stage: 'tts' });
            const speech = fetchSpeech(mod, eventData(ws, 'run-start').tts_output.url);
            mod.clearWs(ws);
            mod.cleanup();
            expect((await speech).status).to.equal(200);
            expect(timers.size).to.equal(0);
        });
    });
});
