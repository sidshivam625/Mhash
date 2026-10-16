// PCM helpers for the voice feature. Pure functions so they can be tested without a browser audio stack.

/** Average-decimate microphone samples down to `toRate` (the Live API expects 16 kHz mono). */
export function downsample(input: Float32Array, fromRate: number, toRate = 16000): Float32Array {
  if (fromRate === toRate) return input;
  const ratio = fromRate / toRate, length = Math.floor(input.length / ratio), out = new Float32Array(length);
  for (let i = 0; i < length; i++) {
    const start = Math.floor(i * ratio), end = Math.min(input.length, Math.floor((i + 1) * ratio));
    let sum = 0;
    for (let j = start; j < end; j++) sum += input[j] as number;
    out[i] = sum / Math.max(1, end - start);
  }
  return out;
}

export function floatToPcm16(samples: Float32Array): Int16Array {
  const out = new Int16Array(samples.length);
  for (let i = 0; i < samples.length; i++) {
    const s = Math.max(-1, Math.min(1, samples[i] as number));
    out[i] = s < 0 ? s * 0x8000 : s * 0x7fff;
  }
  return out;
}

export function pcm16ToFloat(buffer: ArrayBuffer): Float32Array {
  const view = new Int16Array(buffer.slice(0, buffer.byteLength & ~1)), out = new Float32Array(view.length);
  for (let i = 0; i < view.length; i++) out[i] = (view[i] as number) / 0x8000;
  return out;
}
