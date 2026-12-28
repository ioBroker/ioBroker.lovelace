"use strict";
var __defProp = Object.defineProperty;
var __getOwnPropDesc = Object.getOwnPropertyDescriptor;
var __getOwnPropNames = Object.getOwnPropertyNames;
var __hasOwnProp = Object.prototype.hasOwnProperty;
var __export = (target, all) => {
  for (var name in all)
    __defProp(target, name, { get: all[name], enumerable: true });
};
var __copyProps = (to, from, except, desc) => {
  if (from && typeof from === "object" || typeof from === "function") {
    for (let key of __getOwnPropNames(from))
      if (!__hasOwnProp.call(to, key) && key !== except)
        __defProp(to, key, { get: () => from[key], enumerable: !(desc = __getOwnPropDesc(from, key)) || desc.enumerable });
  }
  return to;
};
var __toCommonJS = (mod) => __copyProps(__defProp({}, "__esModule", { value: true }), mod);
var speechEnd_exports = {};
__export(speechEnd_exports, {
  SpeechEndDetector: () => SpeechEndDetector,
  downsample: () => downsample,
  silentWav: () => silentWav
});
module.exports = __toCommonJS(speechEnd_exports);
const FRAME_MS = 20;
const MIN_SPEECH_LEVEL = 350;
const SPEECH_FACTOR = 3;
const MAX_ROOM_LEVEL = 1e3;
const SPEECH_START_FRAMES = 3;
class SpeechEndDetector {
  frameSize;
  silenceMs;
  noSpeechMs;
  maxMs;
  sum = 0;
  count = 0;
  elapsedMs = 0;
  quietMs = 0;
  loudFrames = 0;
  room;
  _state = "waiting";
  _heardSpeech = false;
  /**
   * @param sampleRate - samples per second of the recording
   * @param options - the pauses and limits, see {@link SpeechEndOptions}
   */
  constructor(sampleRate, options = {}) {
    var _a, _b, _c;
    this.frameSize = Math.max(1, Math.round(sampleRate * FRAME_MS / 1e3));
    this.silenceMs = (_a = options.silenceMs) != null ? _a : 900;
    this.noSpeechMs = (_b = options.noSpeechMs) != null ? _b : 8e3;
    this.maxMs = (_c = options.maxMs) != null ? _c : 3e4;
  }
  /** `waiting` for the first word, `speaking`, or `done` */
  get state() {
    return this._state;
  }
  /** Whether anything loud enough to be speech was recorded */
  get heardSpeech() {
    return this._heardSpeech;
  }
  /**
   * Add the next piece of the recording.
   *
   * @param pcm - 16-bit little endian mono samples
   * @returns the state after this piece
   */
  push(pcm) {
    for (let i = 0; i + 1 < pcm.length; i += 2) {
      const sample = pcm.readInt16LE(i);
      this.sum += sample * sample;
      if (++this.count === this.frameSize) {
        this.frame(Math.sqrt(this.sum / this.count));
        this.sum = 0;
        this.count = 0;
      }
    }
    return this._state;
  }
  /**
   * Judge one frame by its loudness.
   *
   * @param level - RMS of the samples of the frame
   */
  frame(level) {
    if (this._state === "done") {
      return;
    }
    this.elapsedMs += FRAME_MS;
    if (this.room === void 0) {
      this.room = Math.min(level, MAX_ROOM_LEVEL);
    }
    const loud = level > Math.max(this.room * SPEECH_FACTOR, MIN_SPEECH_LEVEL);
    if (loud) {
      this.quietMs = 0;
      if (++this.loudFrames >= SPEECH_START_FRAMES && this._state === "waiting") {
        this._state = "speaking";
        this._heardSpeech = true;
      }
    } else {
      this.loudFrames = 0;
      this.room = Math.min(level < this.room ? level : this.room + (level - this.room) * 0.05, MAX_ROOM_LEVEL);
      if (this._state === "speaking") {
        this.quietMs += FRAME_MS;
        if (this.quietMs >= this.silenceMs) {
          this._state = "done";
        }
      }
    }
    if (this.elapsedMs >= this.maxMs || this._state === "waiting" && this.elapsedMs >= this.noSpeechMs) {
      this._state = "done";
    }
  }
}
const SPEECH_SAMPLE_RATE = 16e3;
function downsample(pcm, sampleRate) {
  const factor = Math.floor(sampleRate / SPEECH_SAMPLE_RATE);
  if (factor < 2 || sampleRate % factor !== 0) {
    return { pcm, sampleRate };
  }
  const samples = Math.floor(pcm.length / 2 / factor);
  const out = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) {
    let sum = 0;
    for (let j = 0; j < factor; j++) {
      sum += pcm.readInt16LE((i * factor + j) * 2);
    }
    out.writeInt16LE(Math.round(sum / factor), i * 2);
  }
  return { pcm: out, sampleRate: sampleRate / factor };
}
function silentWav() {
  const sampleRate = SPEECH_SAMPLE_RATE;
  const data = Buffer.alloc(sampleRate / 5);
  const header = Buffer.alloc(44);
  header.write("RIFF", 0);
  header.writeUInt32LE(36 + data.length, 4);
  header.write("WAVE", 8);
  header.write("fmt ", 12);
  header.writeUInt32LE(16, 16);
  header.writeUInt16LE(1, 20);
  header.writeUInt16LE(1, 22);
  header.writeUInt32LE(sampleRate, 24);
  header.writeUInt32LE(sampleRate * 2, 28);
  header.writeUInt16LE(2, 32);
  header.writeUInt16LE(16, 34);
  header.write("data", 36);
  header.writeUInt32LE(data.length, 40);
  return Buffer.concat([header, data]);
}
// Annotate the CommonJS export names for ESM import in node:
0 && (module.exports = {
  SpeechEndDetector,
  downsample,
  silentWav
});
//# sourceMappingURL=speechEnd.js.map
