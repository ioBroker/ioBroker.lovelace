"use strict";
var import_node_crypto = require("node:crypto");
var import_speechEnd = require("./speechEnd");
const WS_OPEN = 1;
const ASK_TIMEOUT_MS = 12e4;
const SPEECH_TIMEOUT_MS = 6e4;
const CAPABILITIES_TIMEOUT_MS = 3e3;
const CAPABILITIES_TTL_MS = 3e4;
const NO_AUDIO_TIMEOUT_MS = 1e4;
const MAX_RECORDING_S = 35;
const SPEECH_TTL_MS = ASK_TIMEOUT_MS + 2 * SPEECH_TIMEOUT_MS;
const SPEECH_KEEP_MS = 6e4;
const ASSISTANT_ID = "iobroker";
const ENDS_WITH_QUESTION = /[?？؟][\s"'»«“”„)\]]*$/u;
class ConversationModule {
  adapter;
  _sendResponse;
  lang;
  words;
  _timeout;
  /** the instance of ioBroker.assistant that answers, empty for the state `conversation` */
  assistant;
  defaultUser;
  /** what the assistant can do besides text, and when that was asked */
  capabilities = { stt: false, tts: false, checked: 0 };
  speeches = /* @__PURE__ */ new Map();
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
  constructor(options) {
    this.adapter = options.adapter;
    this._sendResponse = options.sendResponse;
    this.lang = options.lang;
    this.words = options.words;
    this._timeout = 3e4;
    this.assistant = /^[\w-]+\.\d+$/.test(options.assistant || "") ? options.assistant : "";
    this.defaultUser = options.defaultUser || "admin";
  }
  /**
   * Get the voice assistant object.
   */
  getVoiceAssistant() {
    const { stt, tts } = this.capabilities;
    return {
      conversation_engine: ASSISTANT_ID,
      conversation_language: this.lang,
      language: this.lang,
      name: "ioBroker",
      prefer_local_intents: false,
      // the frontend offers the microphone if there is an engine, and plays the answer if there is a voice
      stt_engine: stt ? ASSISTANT_ID : null,
      stt_language: stt ? this.lang : null,
      tts_engine: tts ? ASSISTANT_ID : null,
      tts_language: this.lang,
      tts_voice: null,
      wake_word_entity: null,
      wake_word_id: null,
      id: this.getVoiceAssistantId()
    };
  }
  /**
   * Get the voice assistant id.
   */
  getVoiceAssistantId() {
    return ASSISTANT_ID;
  }
  /**
   * Create an event object.
   *
   * @param eventType type of event
   * @param data data to send in event
   * @param id id of subscription
   */
  makeEvent(eventType, data, id) {
    return {
      id,
      type: "event",
      event: {
        type: eventType,
        data,
        timestamp: (/* @__PURE__ */ new Date()).toISOString()
      }
    };
  }
  /**
   * A word of `admin/words.js` in the language of the adapter.
   *
   * @param key - the key of the text
   * @param fallback - the text if the words are not loaded
   */
  text(key, fallback) {
    var _a;
    const entry = (_a = this.words) == null ? void 0 : _a[key];
    return entry && (entry[this.lang] || entry.en) || fallback;
  }
  /**
   * Send events of one request to its client, if it is still there.
   *
   * @param ws websocket connection to client
   * @param events the events, see {@link makeEvent}
   */
  sendEvents(ws, events) {
    if ((ws == null ? void 0 : ws.readyState) === WS_OPEN) {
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
  answerEvent(text, id, conversationId, waitsForReply = false) {
    return this.makeEvent(
      "intent-end",
      {
        processed_locally: false,
        intent_output: {
          response: {
            speech: {
              plain: {
                speech: text,
                extra_data: null
              }
            },
            card: {},
            language: this.lang,
            response_type: "action_done",
            data: { targets: [], success: [], failed: [] }
          },
          conversation_id: conversationId,
          continue_conversation: waitsForReply
        },
        conversation_id: conversationId
      },
      id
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
  sendSpeechResponse(text, ws, id, conversationId) {
    ws && ws.send(JSON.stringify([this.answerEvent(text, id, conversationId), this.makeEvent("run-end", null, id)]));
  }
  /**
   * Ask the assistant something and wait for its reply.
   *
   * @param command the message of ioBroker.assistant
   * @param message what to send with it
   * @param timeout how long to wait, in ms
   */
  async askAssistant(command, message, timeout) {
    var _a;
    return (_a = await this.adapter.sendToAsync(this.assistant, command, message, { timeout })) != null ? _a : {};
  }
  /**
   * Find out whether the assistant can listen and speak. The frontend shows the microphone and plays
   * the answer accordingly, so this has to be known before the dialog opens.
   */
  async updateCapabilities() {
    var _a;
    if (!this.assistant || Date.now() - this.capabilities.checked < CAPABILITIES_TTL_MS) {
      return;
    }
    let stt = false;
    let tts = false;
    try {
      const alive = await this.adapter.getForeignStateAsync(`system.adapter.${this.assistant}.alive`);
      if (alive == null ? void 0 : alive.val) {
        const instance = await this.adapter.getForeignObjectAsync(`system.adapter.${this.assistant}`);
        stt = !!((_a = instance == null ? void 0 : instance.native) == null ? void 0 : _a.voiceEnabled);
        const reply = await this.askAssistant(
          "ttsAvailable",
          {},
          CAPABILITIES_TIMEOUT_MS
        );
        tts = !!reply.available;
      }
    } catch (e) {
      this.adapter.log.debug(`Cannot ask ${this.assistant} whether it speaks: ${e.message}`);
    }
    this.capabilities = { stt, tts, checked: Date.now() };
  }
  /**
   * Process a message.
   *
   * @param ws websocket connection to client
   * @param message message received
   */
  async processMessage(ws, message) {
    var _a;
    if (message.type === "assist_pipeline/pipeline/get") {
      await this.updateCapabilities();
      this._sendResponse(ws, message.id, this.getVoiceAssistant());
      return true;
    } else if (message.type === "assist_pipeline/pipeline/list") {
      await this.updateCapabilities();
      this._sendResponse(ws, message.id, {
        pipelines: [this.getVoiceAssistant()],
        preferred_pipeline: this.getVoiceAssistantId()
      });
      return true;
    } else if (message.type === "assist_pipeline/run") {
      const input = (_a = message.input) != null ? _a : {};
      const text = message.text || input.text || "";
      if (!this.assistant) {
        await this.askByState(ws, message, text);
        return true;
      }
      this._sendResponse(ws, message.id);
      const id = Number(message.id);
      const conversationId = typeof message.conversation_id === "string" && message.conversation_id ? message.conversation_id : (0, import_node_crypto.randomBytes)(8).toString("hex");
      if (message.start_stage === "stt") {
        this.startRecording(ws, id, conversationId, Number(input.sample_rate), message.end_stage === "tts");
      } else {
        this.sendEvents(ws, [this.runStartEvent(id, conversationId)]);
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
  async askByState(ws, message, text) {
    ws._subscribes.conversations = ws._subscribes.conversations || [];
    const conversationId = message.conversation_id || Date.now();
    this._sendResponse(ws, message.id);
    ws.send(
      JSON.stringify([
        this.runStartEvent(Number(message.id), conversationId),
        this.intentStartEvent(Number(message.id), conversationId, text)
      ])
    );
    ws._subscribes.conversations.push({
      id: Number(message.id),
      conversationId,
      timer: this.adapter.setTimeout(
        (messageId) => {
          this.sendSpeechResponse(
            this.text("no_one_hears_you", "No one hears you."),
            ws,
            messageId,
            conversationId
          );
        },
        this._timeout,
        Number(message.id)
      )
    });
    await this.adapter.setState("conversation", text);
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
  runStartEvent(id, conversationId, recording) {
    var _a;
    return this.makeEvent(
      "run-start",
      {
        pipeline: this.getVoiceAssistantId(),
        language: this.lang,
        conversation_id: conversationId,
        runner_data: {
          stt_binary_handler_id: (_a = recording == null ? void 0 : recording.handler) != null ? _a : null,
          timeout: (this.assistant ? ASK_TIMEOUT_MS : this._timeout) / 1e3
        },
        ...recording ? { tts_output: this.speechOutput(recording.token) } : {}
      },
      id
    );
  }
  /**
   * The event that says the question is being answered.
   *
   * @param id id of the request
   * @param conversationId the conversation it belongs to
   * @param text the question
   */
  intentStartEvent(id, conversationId, text) {
    return this.makeEvent(
      "intent-start",
      {
        engine: ASSISTANT_ID,
        language: this.lang,
        intent_input: text,
        conversation_id: conversationId,
        device_id: null,
        satellite_id: null,
        prefer_local_intents: false
      },
      id
    );
  }
  /**
   * Where the browser fetches a spoken answer.
   *
   * @param token names the answer
   */
  speechOutput(token) {
    return { token, url: `/api/tts_proxy/${token}.wav`, mime_type: "audio/wav", stream_response: false };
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
  fail(ws, id, code, message, token) {
    this.sendEvents(ws, [this.makeEvent("error", { code, message }, id), this.makeEvent("run-end", null, id)]);
    if (token) {
      this.say(token, (0, import_speechEnd.silentWav)());
    }
  }
  /**
   * What to tell the user when the assistant did not reply at all.
   *
   * @param error what sendTo reported
   */
  noReply(error) {
    this.adapter.log.warn(`No reply from ${this.assistant}: ${(error == null ? void 0 : error.message) || String(error)}`);
    return this.text("assistant_no_reply", "The assistant does not answer. Is %s running?").replace(
      "%s",
      this.assistant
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
  async answer(ws, id, conversationId, text, speech) {
    var _a, _b;
    this.sendEvents(ws, [this.intentStartEvent(id, conversationId, text)]);
    let reply;
    try {
      reply = await this.askAssistant(
        "ask",
        {
          text,
          // the assistant keeps one conversation per source, and names the source in its journal
          source: `${this.adapter.namespace}:${((_a = ws.__auth) == null ? void 0 : _a.username) || this.defaultUser}`,
          // asks the model for an answer that is short enough to listen to
          ...(speech == null ? void 0 : speech.speak) ? { spoken: true } : {}
        },
        ASK_TIMEOUT_MS
      );
    } catch (e) {
      this.fail(ws, id, "intent-failed", this.noReply(e), speech == null ? void 0 : speech.token);
      return;
    }
    const answer = String((_b = reply.answer) != null ? _b : "").trim();
    if (reply.error || !answer) {
      this.fail(ws, id, "intent-failed", reply.error || this.noReply("empty answer"), speech == null ? void 0 : speech.token);
      return;
    }
    const waitsForReply = !!(speech == null ? void 0 : speech.speak) && ENDS_WITH_QUESTION.test(answer);
    this.sendEvents(ws, [this.answerEvent(answer, id, conversationId, waitsForReply)]);
    if (speech) {
      await this.speak(ws, id, answer, speech);
    }
    this.sendEvents(ws, [this.makeEvent("run-end", null, id)]);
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
  async speak(ws, id, text, speech) {
    if (!speech.speak) {
      this.say(speech.token, (0, import_speechEnd.silentWav)());
      return;
    }
    this.sendEvents(ws, [
      this.makeEvent(
        "tts-start",
        {
          engine: ASSISTANT_ID,
          language: this.lang,
          voice: null,
          tts_input: text,
          acknowledge_override: false
        },
        id
      )
    ]);
    let wav;
    try {
      const reply = await this.askAssistant(
        "tts",
        { text },
        SPEECH_TIMEOUT_MS
      );
      if (reply.audio) {
        wav = Buffer.from(reply.audio, "base64");
      } else {
        this.adapter.log.warn(`${this.assistant} could not speak the answer: ${reply.error || "no audio"}`);
      }
    } catch (e) {
      this.adapter.log.warn(`${this.assistant} could not speak the answer: ${e.message}`);
    }
    this.say(speech.token, wav != null ? wav : (0, import_speechEnd.silentWav)());
    this.sendEvents(ws, [
      this.makeEvent(
        "tts-end",
        {
          tts_output: {
            media_id: `media-source://tts/${ASSISTANT_ID}?message=${encodeURIComponent(text)}`,
            ...this.speechOutput(speech.token)
          }
        },
        id
      )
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
  startRecording(ws, id, conversationId, sampleRate, speak) {
    var _a, _b;
    if (!(sampleRate > 0)) {
      sampleRate = 16e3;
    }
    (_a = ws._recordings) != null ? _a : ws._recordings = /* @__PURE__ */ new Map();
    const handler = ((_b = ws._lastRecording) != null ? _b : 0) % 255 + 1;
    ws._lastRecording = handler;
    const token = (0, import_node_crypto.randomBytes)(16).toString("hex");
    this.expectSpeech(token);
    ws._recordings.set(handler, {
      id,
      conversationId,
      sampleRate,
      chunks: [],
      bytes: 0,
      detector: new import_speechEnd.SpeechEndDetector(sampleRate),
      timer: this.adapter.setTimeout(() => void this.finishRecording(ws, handler), NO_AUDIO_TIMEOUT_MS),
      token,
      speak: speak && this.capabilities.tts
    });
    this.sendEvents(ws, [
      this.runStartEvent(id, conversationId, { handler, token }),
      this.makeEvent(
        "stt-start",
        {
          engine: ASSISTANT_ID,
          metadata: {
            language: this.lang,
            format: "wav",
            codec: "pcm",
            bit_rate: 16,
            sample_rate: sampleRate,
            channel: 1
          },
          audio_processing: {
            requires_external_vad: false,
            prefers_auto_gain_enabled: true,
            prefers_noise_reduction_enabled: true
          }
        },
        id
      )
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
  processAudio(ws, data) {
    var _a;
    if (!Buffer.isBuffer(data) || !data.length) {
      return;
    }
    const handler = data[0];
    const recording = (_a = ws._recordings) == null ? void 0 : _a.get(handler);
    if (!recording) {
      return;
    }
    if (data.length > 1) {
      const room = recording.sampleRate * 2 * MAX_RECORDING_S - recording.bytes;
      const pcm = data.subarray(1, 1 + Math.max(0, room));
      recording.chunks.push(pcm);
      recording.bytes += pcm.length;
      this.adapter.clearTimeout(recording.timer);
      recording.timer = this.adapter.setTimeout(
        () => void this.finishRecording(ws, handler),
        NO_AUDIO_TIMEOUT_MS
      );
      if (recording.detector.push(pcm) !== "done") {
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
  async finishRecording(ws, handler) {
    var _a, _b;
    const recording = (_a = ws._recordings) == null ? void 0 : _a.get(handler);
    if (!recording) {
      return;
    }
    ws._recordings.delete(handler);
    this.adapter.clearTimeout(recording.timer);
    const { id, token } = recording;
    const nothingHeard = () => this.fail(
      ws,
      id,
      "stt-no-text-recognized",
      this.text("assistant_nothing_heard", "I did not hear anything."),
      token
    );
    const { pcm, sampleRate } = (0, import_speechEnd.downsample)(Buffer.concat(recording.chunks), recording.sampleRate);
    if (!pcm.length) {
      nothingHeard();
      return;
    }
    let reply;
    try {
      reply = await this.askAssistant(
        "transcribe",
        { audio: pcm.toString("base64"), format: "pcm", sampleRate },
        SPEECH_TIMEOUT_MS
      );
    } catch (e) {
      this.fail(ws, id, "stt-stream-failed", this.noReply(e), token);
      return;
    }
    if (reply.error) {
      this.fail(ws, id, "stt-stream-failed", reply.error, token);
      return;
    }
    const text = String((_b = reply.text) != null ? _b : "").trim();
    if (!text) {
      nothingHeard();
      return;
    }
    this.sendEvents(ws, [this.makeEvent("stt-end", { stt_output: { text } }, id)]);
    await this.answer(ws, id, recording.conversationId, text, { token, speak: recording.speak });
  }
  /**
   * Forget the voice requests of a connection that closed.
   *
   * @param ws websocket connection to client
   */
  clearWs(ws) {
    var _a, _b, _c;
    for (const recording of (_b = (_a = ws._recordings) == null ? void 0 : _a.values()) != null ? _b : []) {
      this.adapter.clearTimeout(recording.timer);
      this.say(recording.token, (0, import_speechEnd.silentWav)());
    }
    (_c = ws._recordings) == null ? void 0 : _c.clear();
  }
  /**
   * Note that a browser is going to ask for a spoken answer that does not exist yet.
   *
   * @param token names the answer
   */
  expectSpeech(token) {
    let resolve;
    const audio = new Promise((done) => resolve = done);
    const timer = this.adapter.setTimeout(() => this.say(token, (0, import_speechEnd.silentWav)()), SPEECH_TTL_MS);
    this.speeches.set(token, { audio, resolve, timer });
  }
  /**
   * Hand a spoken answer to the browser that waits for it.
   *
   * @param token names the answer
   * @param wav the answer as a WAV file
   */
  say(token, wav) {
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
  async replyWithSpeech(req, res) {
    const speech = this.speeches.get(String(req.params.token || "").replace(/\.wav$/, ""));
    if (!speech) {
      res.status(404).end();
      return;
    }
    const wav = await speech.audio;
    if (res.writableEnded) {
      return;
    }
    const headers = { "Content-Type": "audio/wav", "Cache-Control": "no-store", "Accept-Ranges": "bytes" };
    const ranges = req.range(wav.length);
    if (Array.isArray(ranges) && ranges.length === 1) {
      const { start, end } = ranges[0];
      res.status(206).set({ ...headers, "Content-Range": `bytes ${start}-${end}/${wav.length}` }).end(wav.subarray(start, end + 1));
      return;
    }
    res.status(200).set(headers).end(wav);
  }
  /**
   * Release the timers, and every browser that still waits for an answer.
   */
  cleanup() {
    for (const [token, speech] of this.speeches) {
      speech.resolve((0, import_speechEnd.silentWav)());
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
  onStateChange(id, state, websocketServer) {
    var _a;
    if (state) {
      if (id === `${this.adapter.namespace}.conversation`) {
        if (state.ack) {
          if (websocketServer) {
            for (const client of websocketServer.clients) {
              if (((_a = client._subscribes) == null ? void 0 : _a.conversations) && client.readyState === WS_OPEN) {
                for (const conversation of client._subscribes.conversations) {
                  conversation.timer && this.adapter.clearTimeout(conversation.timer);
                  this.sendSpeechResponse(
                    state.val,
                    client,
                    conversation.id,
                    conversation.conversationId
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
  augmentServices(services) {
    services.conversation = {
      process: {
        name: "Process",
        description: "Launches a conversation from a transcribed text.",
        fields: {
          text: {
            example: "Turn all lights on",
            required: true,
            selector: { text: null },
            name: "Text",
            description: "Transcribed text input."
          },
          language: {
            example: "NL",
            selector: { text: null },
            name: "Language",
            description: "Language of text. Defaults to server language."
          },
          agent_id: {
            example: "homeassistant",
            selector: { conversation_agent: null },
            name: "Agent",
            description: "Conversation agent to process your request. The conversation agent is the brains of your assistant. It processes the incoming text commands."
          }
        },
        response: { optional: true }
      },
      reload: {
        name: "Reload",
        description: "Reloads the intent configuration.",
        fields: {
          language: {
            example: "NL",
            selector: { text: null },
            name: "Language",
            description: "Language to clear cached intents for. Defaults to server language."
          },
          agent_id: {
            example: "homeassistant",
            selector: { conversation_agent: null },
            name: "Agent",
            description: "Conversation agent to reload."
          }
        }
      }
    };
    delete services.conversation;
  }
}
module.exports = ConversationModule;
//# sourceMappingURL=conversation.js.map
