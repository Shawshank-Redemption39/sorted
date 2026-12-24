// Voice notes as plain WAV files: 16,000 samples a second, one channel, 16 bits. Every phone,
// Notion and both speech-to-text services take this format, and it can be cut without re-encoding.

export const WAV_RATE = 16_000;
const HEAD = 44;
const PER_SECOND = WAV_RATE * 2;

export const wavSeconds = (wav: Uint8Array) => Math.max(0, wav.length - HEAD) / PER_SECOND;

function withHead(sound: Uint8Array): Uint8Array {
  const out = new Uint8Array(HEAD + sound.length);
  const v = new DataView(out.buffer);
  const word = (at: number, s: string) => [...s].forEach((c, i) => v.setUint8(at + i, c.charCodeAt(0)));
  word(0, "RIFF");
  v.setUint32(4, HEAD - 8 + sound.length, true);
  word(8, "WAVEfmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); // plain samples
  v.setUint16(22, 1, true); // one channel
  v.setUint32(24, WAV_RATE, true);
  v.setUint32(28, PER_SECOND, true);
  v.setUint16(32, 2, true);
  v.setUint16(34, 16, true);
  word(36, "data");
  v.setUint32(40, sound.length, true);
  out.set(sound, HEAD);
  return out;
}

/** Samples between -1 and 1, already at WAV_RATE, as a WAV file. */
export function toWav(samples: Float32Array): Uint8Array {
  const v = new DataView(new ArrayBuffer(samples.length * 2));
  samples.forEach((s, i) => v.setInt16(i * 2, Math.round(Math.max(-1, Math.min(1, s)) * 32767), true));
  return withHead(new Uint8Array(v.buffer));
}

/** Cuts a file made by toWav into pieces of at most `max` seconds, each cut at the quietest moment
 *  of the piece's last few seconds so a word is rarely split. */
export function splitWav(wav: Uint8Array, max = 29): Uint8Array[] {
  const v = new DataView(wav.buffer, wav.byteOffset, wav.byteLength);
  const end = HEAD + Math.floor((wav.length - HEAD) / 2) * 2;
  const step = PER_SECOND / 10; // a tenth of a second
  const out: Uint8Array[] = [];
  let from = HEAD;
  while (end - from > max * PER_SECOND) {
    const last = from + max * PER_SECOND;
    let cut = last;
    let quietest = Infinity;
    for (let at = last - Math.min(5, max / 2) * PER_SECOND; at + step <= last; at += step) {
      let loud = 0;
      for (let i = at; i < at + step; i += 2) loud += Math.abs(v.getInt16(i, true));
      if (loud < quietest) [quietest, cut] = [loud, at + step / 2];
    }
    out.push(withHead(wav.subarray(from, cut)));
    from = cut;
  }
  out.push(withHead(wav.subarray(from, end)));
  return out;
}
