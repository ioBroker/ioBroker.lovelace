/* global it before after */
const http = require('node:http');
const WebSocket = require('ws');
const tools = require('./testTools');
const expect = require('chai').expect;

const ASSISTANT = 'system.adapter.assistant.0';
// what the assistant "speaks": the module passes it on as it is
const SPOKEN = Buffer.from('RIFF\x24\x00\x00\x00WAVEfmt the answer, spoken', 'latin1');

/**
 * Open a connection the way the frontend does.
 *
 * @returns {Promise<WebSocket>} the connection, logged in
 */
function connect() {
    return new Promise((resolve, reject) => {
        const ws = new WebSocket(`ws://localhost:${tools.lovelacePort}`);
        ws.on('error', reject);
        ws.on('open', () => ws.send(JSON.stringify({ type: 'auth', access_token: 'no_token' })));
        ws.on('message', function onAuth(data) {
            if (JSON.parse(data.toString('utf8')).type === 'auth_ok') {
                ws.off('message', onAuth);
                resolve(ws);
            }
        });
    });
}

/**
 * Send a request and collect what comes back for it.
 *
 * @param {WebSocket} ws the connection
 * @param {object} message the request, with its id
 * @param {(message: object) => boolean} isLast tells the message that completes the answer
 * @param {(message: object) => void} [onMessage] is told every message as it arrives
 * @returns {Promise<object[]>} all messages with the id of the request
 */
function request(ws, message, isLast, onMessage) {
    return new Promise((resolve, reject) => {
        const received = [];
        const timer = setTimeout(() => reject(new Error(`No answer to ${message.type}`)), 20000);
        ws.on('message', function onData(data, isBinary) {
            if (isBinary) {
                return;
            }
            const parsed = JSON.parse(data.toString('utf8'));
            for (const m of Array.isArray(parsed) ? parsed : [parsed]) {
                if (m.id !== message.id) {
                    continue;
                }
                received.push(m);
                onMessage?.(m);
                if (isLast(m)) {
                    clearTimeout(timer);
                    ws.off('message', onData);
                    resolve(received);
                }
            }
        });
        ws.send(JSON.stringify(message));
    });
}

/**
 * Fetch a spoken answer the way an audio element does.
 *
 * @param {string} path the address the frontend was told
 * @param {Record<string, string>} [headers] headers of the request
 * @returns {Promise<{status: number, headers: object, body: Buffer}>} what the adapter replied
 */
function fetchSpeech(path, headers) {
    return new Promise((resolve, reject) => {
        http.get({ host: '127.0.0.1', port: tools.lovelacePort, path, headers }, res => {
            const chunks = [];
            res.on('data', chunk => chunks.push(chunk));
            res.on('end', () => resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks) }));
        }).on('error', reject);
    });
}

/**
 * A piece of the microphone as the frontend sends it: the number of the request, then the samples.
 *
 * @param {number} handler the number the frontend was told for the request
 * @param {number} ms how much audio
 * @param {number} amplitude how loud, 0 for silence
 * @returns {Buffer} the binary message
 */
function audio(handler, ms, amplitude) {
    const samples = 16 * ms;
    const data = Buffer.alloc(1 + samples * 2);
    data[0] = handler;
    for (let i = 0; i < samples; i++) {
        data.writeInt16LE(Math.round(amplitude * Math.sin((2 * Math.PI * 220 * i) / 16000)), 1 + i * 2);
    }
    return data;
}

const eventTypes = messages => messages.filter(m => m.type === 'event').map(m => m.event.type);
const eventData = (messages, type) => messages.find(m => m.type === 'event' && m.event.type === type).event.data;

exports.runTests = function (suite) {
    suite('assist dialog with an assistant', getHarness => {
        let harness;
        let ws;
        /** what the assistant was asked: {command, message} */
        const asked = [];

        /**
         * An instance of ioBroker.assistant that consists of its answers.
         *
         * @param {string} id the id of the change, here the message box of the assistant
         * @param {ioBroker.Message} msg the message the adapter sent
         */
        function assistant(id, msg) {
            if (id !== `messagebox.${ASSISTANT}` || !msg || !msg.callback || msg.callback.ack) {
                return;
            }
            asked.push({ command: msg.command, message: msg.message });
            const replies = {
                ttsAvailable: () => ({ available: true }),
                transcribe: () => ({ text: 'How warm is it?' }),
                ask: message => ({ answer: `You asked: ${message.text}` }),
                tts: () => ({ audio: SPOKEN.toString('base64'), mime: 'audio/wav' }),
            };
            harness.dbConnection.pushMessage(msg.from, {
                command: msg.command,
                message: replies[msg.command] ? replies[msg.command](msg.message) : { error: 'unknown command' },
                from: ASSISTANT,
                callback: { ...msg.callback, ack: true },
            });
        }

        before(async () => {
            tools.clearClient();
            harness = getHarness();
            await harness.objects.setObjectAsync(ASSISTANT, {
                type: 'instance',
                common: { name: 'assistant' },
                native: { voiceEnabled: true },
            });
            await harness.states.setStateAsync(`${ASSISTANT}.alive`, true, true);
            harness.dbConnection.subscribeMessage(ASSISTANT);
            harness.addListener('stateChange', assistant);

            const instance = await harness.objects.getObjectAsync('system.adapter.lovelace.0');
            instance.native.assistantInstance = 'assistant.0';
            await harness.objects.setObjectAsync('system.adapter.lovelace.0', instance);

            await tools.startAndGetEntities(harness, {}, [], []);
            ws = await connect();
        });

        after(() => {
            harness.removeListener('stateChange', assistant);
            ws && ws.close();
        });

        it('offers the microphone and the voice of the assistant', async () => {
            const [answer] = await request(
                ws,
                { id: 1, type: 'assist_pipeline/pipeline/list' },
                m => m.type === 'result',
            );
            expect(answer.success).to.be.true;
            expect(answer.result.pipelines[0]).to.include({ stt_engine: 'iobroker', tts_engine: 'iobroker' });
        });

        it('answers a question that was typed', async () => {
            asked.length = 0;
            const messages = await request(
                ws,
                {
                    id: 2,
                    type: 'assist_pipeline/run',
                    start_stage: 'intent',
                    end_stage: 'intent',
                    input: { text: 'Is a window open?' },
                    conversation_id: null,
                },
                m => m.type === 'event' && m.event.type === 'run-end',
            );
            expect(asked).to.deep.equal([
                { command: 'ask', message: { text: 'Is a window open?', source: 'lovelace.0:admin' } },
            ]);
            expect(messages[0]).to.include({ type: 'result', success: true });
            expect(eventTypes(messages)).to.deep.equal(['run-start', 'intent-start', 'intent-end', 'run-end']);
            expect(eventData(messages, 'intent-end').intent_output.response.speech.plain.speech).to.equal(
                'You asked: Is a window open?',
            );
        });

        it('answers a question that was spoken, and speaks the answer', async () => {
            asked.length = 0;
            let speech;
            let handler;
            const messages = await request(
                ws,
                {
                    id: 3,
                    type: 'assist_pipeline/run',
                    start_stage: 'stt',
                    end_stage: 'tts',
                    input: { sample_rate: 16000 },
                    conversation_id: null,
                },
                m => m.type === 'event' && m.event.type === 'run-end',
                m => {
                    if (m.type !== 'event') {
                        return;
                    }
                    if (m.event.type === 'run-start') {
                        handler = m.event.data.runner_data.stt_binary_handler_id;
                        // the frontend plays the answer from the start, long before there is one
                        speech = fetchSpeech(m.event.data.tts_output.url);
                    } else if (m.event.type === 'stt-start') {
                        ws.send(audio(handler, 200, 0));
                        ws.send(audio(handler, 600, 4000));
                        // the user presses the microphone again
                        ws.send(audio(handler, 0, 0));
                    }
                },
            );
            expect(asked.map(a => a.command)).to.deep.equal(['transcribe', 'ask', 'tts']);
            expect(asked[0].message).to.include({ format: 'pcm', sampleRate: 16000 });
            expect(Buffer.from(asked[0].message.audio, 'base64').length).to.equal(0.8 * 16000 * 2);
            expect(asked[1].message).to.deep.equal({
                text: 'How warm is it?',
                source: 'lovelace.0:admin',
                spoken: true,
            });
            expect(asked[2].message).to.deep.equal({ text: 'You asked: How warm is it?' });

            expect(eventTypes(messages)).to.deep.equal([
                'run-start',
                'stt-start',
                'stt-end',
                'intent-start',
                'intent-end',
                'tts-start',
                'tts-end',
                'run-end',
            ]);
            expect(eventData(messages, 'stt-end').stt_output.text).to.equal('How warm is it?');

            const played = await speech;
            expect(played.status).to.equal(200);
            expect(played.headers['content-type']).to.include('audio/wav');
            expect(played.body.equals(SPOKEN)).to.be.true;

            // Safari asks for the first bytes before it plays anything
            const part = await fetchSpeech(eventData(messages, 'run-start').tts_output.url, { Range: 'bytes=0-3' });
            expect(part.status).to.equal(206);
            expect(part.body.toString('latin1')).to.equal('RIFF');
        });

        it('has no spoken answer for a name nobody was given', async () => {
            const answer = await fetchSpeech('/api/tts_proxy/00112233445566778899aabbccddeeff.wav');
            expect(answer.status).to.equal(404);
        });
    });
};
