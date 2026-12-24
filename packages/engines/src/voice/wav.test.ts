import { describe, expect, it } from "vitest";
import { splitWav, toWav, wavSeconds, WAV_RATE } from "./wav.ts";

const loud = (seconds: number) => new Float32Array(seconds * WAV_RATE).map((_, i) => (i % 2 ? 0.5 : -0.5));

describe("voice notes as WAV", () => {
  it("writes a header players understand and keeps too-loud sound in range", () => {
    const wav = toWav(new Float32Array([0, 1, -1, 2]));
    expect(new TextDecoder().decode(wav.subarray(0, 4)) + new TextDecoder().decode(wav.subarray(8, 12))).toBe("RIFFWAVE");
    expect(new DataView(wav.buffer).getUint32(40, true)).toBe(8);
    expect([...new Int16Array(wav.buffer.slice(44))]).toEqual([0, 32767, -32767, 32767]);
  });

  it("a short note stays in one piece", () => {
    const wav = toWav(loud(20));
    expect(splitWav(wav)).toEqual([wav]);
  });

  it("a minute is cut into pieces speech to text accepts, at the pause, losing nothing", () => {
    const s = loud(60);
    s.fill(0, 26 * WAV_RATE, 26.5 * WAV_RATE); // a pause at 26 seconds
    const wav = toWav(s);
    const parts = splitWav(wav);
    expect(Math.max(...parts.map(wavSeconds))).toBeLessThanOrEqual(29);
    expect(wavSeconds(parts[0])).toBeGreaterThanOrEqual(26);
    expect(wavSeconds(parts[0])).toBeLessThanOrEqual(26.5);
    expect(Buffer.concat(parts.map((p) => p.subarray(44))).equals(Buffer.from(wav.subarray(44)))).toBe(true);
  });
});
