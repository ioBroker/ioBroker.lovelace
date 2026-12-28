import { expect } from 'chai';
import { SpeechEndDetector, downsample, silentWav } from './speechEnd';

const RATE = 16000;

/**
 * A recording of a steady tone, which is as loud as speech for the detector
 *
 * @param ms - length
 * @param amplitude - peak of the samples (full scale is 32767)
 * @param rate - samples per second
 */
function tone(ms: number, amplitude: number, rate = RATE): Buffer {
    const samples = Math.round((rate * ms) / 1000);
    const pcm = Buffer.alloc(samples * 2);
    for (let i = 0; i < samples; i++) {
        pcm.writeInt16LE(Math.round(amplitude * Math.sin((2 * Math.PI * 220 * i) / rate)), i * 2);
    }
    return pcm;
}

/**
 * A recording of a room: noise of the given strength, the same on every run
 *
 * @param ms - length
 * @param amplitude - peak of the samples
 * @param rate - samples per second
 */
function room(ms: number, amplitude = 0, rate = RATE): Buffer {
    const samples = Math.round((rate * ms) / 1000);
    const pcm = Buffer.alloc(samples * 2);
    let seed = 42;
    for (let i = 0; i < samples; i++) {
        seed = (seed * 1103515245 + 12345) % 2147483648;
        pcm.writeInt16LE(Math.round(((seed / 2147483648) * 2 - 1) * amplitude), i * 2);
    }
    return pcm;
}

describe('modules/speechEnd SpeechEndDetector', function () {
    it('waits while nobody speaks', function () {
        const detector = new SpeechEndDetector(RATE);
        expect(detector.push(room(1000))).to.equal('waiting');
        expect(detector.heardSpeech).to.equal(false);
    });

    it('is done a moment after the speaker stopped, and not before', function () {
        const detector = new SpeechEndDetector(RATE);
        detector.push(room(300));
        expect(detector.push(tone(1000, 4000))).to.equal('speaking');
        expect(detector.push(room(500))).to.equal('speaking');
        expect(detector.push(room(500))).to.equal('done');
        expect(detector.heardSpeech).to.equal(true);
    });

    it('takes a pause between two words for what it is', function () {
        const detector = new SpeechEndDetector(RATE);
        detector.push(room(300));
        detector.push(tone(500, 4000));
        detector.push(room(400));
        expect(detector.push(tone(500, 4000))).to.equal('speaking');
        // the pause counts from the last word
        expect(detector.push(room(600))).to.equal('speaking');
    });

    it('does not take a click for a word', function () {
        const detector = new SpeechEndDetector(RATE);
        detector.push(room(300));
        detector.push(tone(40, 8000));
        expect(detector.push(room(2000))).to.equal('waiting');
    });

    it('tells speech from a room that is not silent', function () {
        const detector = new SpeechEndDetector(RATE);
        expect(detector.push(room(1000, 300))).to.equal('waiting');
        expect(detector.push(tone(800, 4000))).to.equal('speaking');
        expect(detector.push(room(1000, 300))).to.equal('done');
    });

    it('hears a recording that starts with a word', function () {
        const detector = new SpeechEndDetector(RATE);
        expect(detector.push(tone(800, 8000))).to.equal('speaking');
        expect(detector.push(room(1000))).to.equal('done');
    });

    it('gives up when nobody says anything', function () {
        const detector = new SpeechEndDetector(RATE);
        expect(detector.push(room(7900))).to.equal('waiting');
        expect(detector.push(room(200))).to.equal('done');
        expect(detector.heardSpeech).to.equal(false);
    });

    it('ends a recording that never ends', function () {
        const detector = new SpeechEndDetector(RATE);
        detector.push(room(300));
        expect(detector.push(tone(29000, 4000))).to.equal('speaking');
        expect(detector.push(tone(800, 4000))).to.equal('done');
    });

    it('gets the same result from pieces of any size, at any sample rate', function () {
        const recording = Buffer.concat([room(300, 0, 48000), tone(700, 4000, 48000), room(1000, 0, 48000)]);
        const detector = new SpeechEndDetector(48000);
        let done = -1;
        // the frontend sends what the audio worklet hands it, which is not a multiple of a frame
        for (let offset = 0; offset < recording.length && done < 0; offset += 2 * 1111) {
            if (detector.push(recording.subarray(offset, offset + 2 * 1111)) === 'done') {
                done = offset / 2 / 48;
            }
        }
        // 300 ms of room, 700 ms of speech, a pause of 900 ms: done after about 1.9 s
        expect(done).to.be.within(1850, 1950);
    });

    it('takes the pauses it is told', function () {
        const detector = new SpeechEndDetector(RATE, { silenceMs: 200, noSpeechMs: 500, maxMs: 1000 });
        detector.push(tone(300, 4000));
        expect(detector.push(room(220))).to.equal('done');
        expect(new SpeechEndDetector(RATE, { noSpeechMs: 500 }).push(room(520))).to.equal('done');
    });
});

describe('modules/speechEnd downsample', function () {
    it('reduces 48 kHz to 16 kHz by averaging', function () {
        const pcm = Buffer.alloc(12);
        [300, 600, 900, -30, -60, -90].forEach((sample, i) => pcm.writeInt16LE(sample, i * 2));
        const result = downsample(pcm, 48000);
        expect(result.sampleRate).to.equal(16000);
        expect([result.pcm.readInt16LE(0), result.pcm.readInt16LE(2)]).to.deep.equal([600, -60]);
    });

    it('halves 44.1 kHz', function () {
        const result = downsample(tone(100, 1000, 44100), 44100);
        expect(result.sampleRate).to.equal(22050);
        expect(result.pcm.length).to.equal(4410);
    });

    it('leaves alone what is small enough, and what does not divide', function () {
        const pcm = tone(100, 1000);
        expect(downsample(pcm, 16000)).to.deep.equal({ pcm, sampleRate: 16000 });
        expect(downsample(pcm, 24000).sampleRate).to.equal(24000);
        expect(downsample(pcm, 50000).sampleRate).to.equal(50000);
    });
});

describe('modules/speechEnd silentWav', function () {
    it('is a WAV file a browser plays', function () {
        const wav = silentWav();
        expect(wav.toString('latin1', 0, 4)).to.equal('RIFF');
        expect(wav.toString('latin1', 8, 12)).to.equal('WAVE');
        expect(wav.readUInt32LE(4)).to.equal(wav.length - 8);
        expect(wav.readUInt32LE(40)).to.equal(wav.length - 44);
        expect(wav.subarray(44).every(byte => byte === 0)).to.equal(true);
    });
});
