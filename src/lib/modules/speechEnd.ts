/**
 * Finds the end of what somebody says into a microphone.
 *
 * The frontend streams the microphone as 16-bit mono PCM and goes on recording until the server tells
 * it what was said. Home Assistant decides on the server when the speaker is done, and so does this:
 * the speaker is done when it has been quiet for a moment after something loud enough to be speech.
 *
 * It judges by loudness alone. That is enough here: the browser has already removed noise and levelled
 * the volume, and whatever is recorded goes to a real speech recognition afterwards, so a wrong guess
 * costs a second of waiting and not the answer.
 */

/** The length of the pieces the loudness is measured in */
const FRAME_MS = 20;
/** Loudness (RMS of the samples, full scale is 32768) below which nothing is speech, however quiet the room */
const MIN_SPEECH_LEVEL = 350;
/** How much louder than the room speech has to be */
const SPEECH_FACTOR = 3;
/** The room is never taken to be louder than this: a recording that starts with a word has no silence to measure */
const MAX_ROOM_LEVEL = 1000;
/** So many loud frames in a row are a word, fewer are a click */
const SPEECH_START_FRAMES = 3;

export interface SpeechEndOptions {
    /** The pause that ends what was said, in ms */
    silenceMs?: number;
    /** How long to wait for the first word, in ms */
    noSpeechMs?: number;
    /** The longest recording, in ms */
    maxMs?: number;
}

export type SpeechState = 'waiting' | 'speaking' | 'done';

/**
 * Takes the recording piece by piece and says when it is complete.
 */
export class SpeechEndDetector {
    private readonly frameSize: number;
    private readonly silenceMs: number;
    private readonly noSpeechMs: number;
    private readonly maxMs: number;

    private sum = 0;
    private count = 0;
    private elapsedMs = 0;
    private quietMs = 0;
    private loudFrames = 0;
    private room: number | undefined;
    private _state: SpeechState = 'waiting';
    private _heardSpeech = false;

    /**
     * @param sampleRate - samples per second of the recording
     * @param options - the pauses and limits, see {@link SpeechEndOptions}
     */
    constructor(sampleRate: number, options: SpeechEndOptions = {}) {
        this.frameSize = Math.max(1, Math.round((sampleRate * FRAME_MS) / 1000));
        this.silenceMs = options.silenceMs ?? 900;
        this.noSpeechMs = options.noSpeechMs ?? 8000;
        this.maxMs = options.maxMs ?? 30000;
    }

    /** `waiting` for the first word, `speaking`, or `done` */
    get state(): SpeechState {
        return this._state;
    }

    /** Whether anything loud enough to be speech was recorded */
    get heardSpeech(): boolean {
        return this._heardSpeech;
    }

    /**
     * Add the next piece of the recording.
     *
     * @param pcm - 16-bit little endian mono samples
     * @returns the state after this piece
     */
    push(pcm: Buffer): SpeechState {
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
    private frame(level: number): void {
        if (this._state === 'done') {
            return;
        }
        this.elapsedMs += FRAME_MS;
        if (this.room === undefined) {
            this.room = Math.min(level, MAX_ROOM_LEVEL);
        }
        const loud = level > Math.max(this.room * SPEECH_FACTOR, MIN_SPEECH_LEVEL);

        if (loud) {
            this.quietMs = 0;
            if (++this.loudFrames >= SPEECH_START_FRAMES && this._state === 'waiting') {
                this._state = 'speaking';
                this._heardSpeech = true;
            }
        } else {
            this.loudFrames = 0;
            // The room: it gets quieter at once and louder only slowly, so a word does not raise it.
            this.room = Math.min(level < this.room ? level : this.room + (level - this.room) * 0.05, MAX_ROOM_LEVEL);
            if (this._state === 'speaking') {
                this.quietMs += FRAME_MS;
                if (this.quietMs >= this.silenceMs) {
                    this._state = 'done';
                }
            }
        }

        if (this.elapsedMs >= this.maxMs || (this._state === 'waiting' && this.elapsedMs >= this.noSpeechMs)) {
            this._state = 'done';
        }
    }
}

/** The sample rate speech recognition works with; more only makes the recording bigger */
const SPEECH_SAMPLE_RATE = 16000;

/**
 * Reduce a recording to about 16 kHz by averaging neighbouring samples. A browser records with 44.1 or
 * 48 kHz, which is three times what speech recognition uses and three times as much to send.
 *
 * Only whole factors are used, so the result is 16 kHz for 48 kHz and 22.05 kHz for 44.1 kHz; a rate
 * that does not divide is left alone.
 *
 * @param pcm - 16-bit little endian mono samples
 * @param sampleRate - samples per second of `pcm`
 * @returns the samples and their rate
 */
export function downsample(pcm: Buffer, sampleRate: number): { pcm: Buffer; sampleRate: number } {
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

/**
 * A short WAV of silence. The frontend starts to play the spoken answer the moment a voice request
 * begins, so there has to be something to play when there is nothing to say.
 */
export function silentWav(): Buffer {
    const sampleRate = SPEECH_SAMPLE_RATE;
    const data = Buffer.alloc(sampleRate / 5); // 0.1 s of 16-bit mono
    const header = Buffer.alloc(44);
    header.write('RIFF', 0);
    header.writeUInt32LE(36 + data.length, 4);
    header.write('WAVE', 8);
    header.write('fmt ', 12);
    header.writeUInt32LE(16, 16);
    header.writeUInt16LE(1, 20); // PCM
    header.writeUInt16LE(1, 22); // mono
    header.writeUInt32LE(sampleRate, 24);
    header.writeUInt32LE(sampleRate * 2, 28);
    header.writeUInt16LE(2, 32);
    header.writeUInt16LE(16, 34);
    header.write('data', 36);
    header.writeUInt32LE(data.length, 40);
    return Buffer.concat([header, data]);
}
