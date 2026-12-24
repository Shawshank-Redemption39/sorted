// Records a voice note with the phone's microphone and hands back a small WAV file (see wav.ts).
// The browser records in its own format; that is opened and saved again as WAV, so an iPhone's and
// an Android's note come out the same.
import { toWav, WAV_RATE } from "../../../../packages/engines/src/voice/wav.ts";

export interface Recorder {
  /** How loud it is right now, 0 to 1. */
  level(): number;
  stop(): void;
  /** The finished note, however it was stopped (a tap, the time limit, a phone call). */
  done: Promise<Uint8Array>;
}

export const canRecord = () => typeof MediaRecorder !== "undefined" && Boolean(navigator.mediaDevices?.getUserMedia);

/** Call it from the tap itself: iPhones only open sound from a tap. */
export async function startRecording(maxSeconds: number): Promise<Recorder> {
  const sound = new AudioContext();
  let mic: MediaStream | null = null;
  const close = () => {
    mic?.getTracks().forEach((t) => t.stop());
    void sound.close().catch(() => {});
  };
  try {
    mic = await navigator.mediaDevices.getUserMedia({ audio: { echoCancellation: true, noiseSuppression: true } });
    await sound.resume();
    const meter = sound.createAnalyser();
    meter.fftSize = 512;
    sound.createMediaStreamSource(mic).connect(meter);
    const wave = new Uint8Array(meter.fftSize);

    const rec = new MediaRecorder(mic);
    const parts: Blob[] = [];
    rec.ondataavailable = (e) => e.data.size && parts.push(e.data);
    const ended = new Promise<void>((ok) => (rec.onstop = () => ok()));
    const stop = () => {
      clearTimeout(limit);
      if (rec.state !== "inactive") rec.stop();
    };
    const limit = setTimeout(stop, maxSeconds * 1000);
    rec.start();
    const done = ended
      .then(async () => {
        const heard = await sound.decodeAudioData(await new Blob(parts, { type: rec.mimeType }).arrayBuffer());
        const length = Math.min(Math.ceil(heard.duration * WAV_RATE), maxSeconds * WAV_RATE);
        const small = new OfflineAudioContext(1, Math.max(1, length), WAV_RATE);
        const from = small.createBufferSource();
        from.buffer = heard;
        from.connect(small.destination);
        from.start();
        return toWav((await small.startRendering()).getChannelData(0));
      })
      .finally(close);
    return {
      stop,
      done,
      level() {
        meter.getByteTimeDomainData(wave);
        return Math.min(1, Math.max(...wave.map((v) => Math.abs(v - 128))) / 64);
      },
    };
  } catch (e) {
    close();
    throw e;
  }
}

/** Nothing but silence: the microphone was covered, or the phone gave the app no sound. */
export function isSilent(wav: Uint8Array): boolean {
  const samples = new Int16Array(wav.buffer, 44);
  return samples.every((s) => Math.abs(s) < 200);
}

export async function toBase64(bytes: Uint8Array): Promise<string> {
  const url = await new Promise<string>((ok, no) => {
    const r = new FileReader();
    r.onload = () => ok(r.result as string);
    r.onerror = () => no(r.error);
    r.readAsDataURL(new Blob([bytes as BlobPart]));
  });
  return url.slice(url.indexOf(",") + 1);
}
