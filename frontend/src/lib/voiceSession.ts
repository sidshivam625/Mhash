// Browser side of voice questions: microphone -> PCM16 16 kHz -> WebSocket -> server -> Gemini Live, and the model's
// audio (PCM16 24 kHz) queued back out. Control events arrive as JSON text frames (see VoiceEvent). The server, not
// the browser, runs the lookups the model asks for, so no data or credential reaches this code except the answer.
import type { VoiceEvent } from '@/api/types/public';
import { downsample, floatToPcm16, pcm16ToFloat } from './audio';

const CHUNK_SAMPLES = 8000;          // 0.5 s of 16 kHz audio, well under the server's 64 KB frame cap
const START_DELAY_S = 0.05;

export interface VoiceSession {
  stop: () => void;
}

export async function startVoiceSession(options: { incident: string; lang: string; onEvent: (event: VoiceEvent) => void; staff?: boolean; entityKey?: string }): Promise<VoiceSession> {
  const { incident, lang, onEvent, staff = false, entityKey = '' } = options;
  if (!navigator.mediaDevices?.getUserMedia) throw new Error('This browser cannot use the microphone.');

  const stream = await navigator.mediaDevices.getUserMedia({ audio: { channelCount: 1, echoCancellation: true, noiseSuppression: true } });
  const audio = new AudioContext();
  await audio.resume();
  // When the app is hosted apart from the API (Vercel + Cloud Run), WebSockets cannot go through the host's /api proxy, so
  // VITE_VOICE_HOST names the backend directly. Otherwise voice uses the page's own host.
  const voiceHost = (import.meta.env.VITE_VOICE_HOST as string | undefined) || '';
  const scheme = voiceHost || location.protocol === 'https:' ? 'wss' : 'ws';
  const socket = new WebSocket(`${scheme}://${voiceHost || location.host}${staff ? '/api/staff/live' : '/api/live'}?incident=${encodeURIComponent(incident)}&lang=${encodeURIComponent(lang)}${staff && entityKey ? `&entity=${encodeURIComponent(entityKey)}` : ''}`);
  socket.binaryType = 'arraybuffer';

  const source = audio.createMediaStreamSource(stream);
  const processor = audio.createScriptProcessor(4096, 1, 1);    // deprecated but universally supported; an AudioWorklet is the successor
  const mute = audio.createGain();
  mute.gain.value = 0;                                          // the processor must be connected to run, but must not play the mic back
  source.connect(processor); processor.connect(mute); mute.connect(audio.destination);

  let ready = false, stopped = false, playhead = 0, outputRate = 24000;
  const playing = new Set<AudioBufferSourceNode>();

  processor.onaudioprocess = event => {
    if (!ready || socket.readyState !== WebSocket.OPEN) return;
    const pcm = floatToPcm16(downsample(event.inputBuffer.getChannelData(0), audio.sampleRate));
    for (let i = 0; i < pcm.length; i += CHUNK_SAMPLES) socket.send(pcm.slice(i, i + CHUNK_SAMPLES).buffer);
  };

  const stopPlayback = () => {
    for (const node of playing) { try { node.stop(); } catch { /* already ended */ } }
    playing.clear();
    playhead = 0;
    onEvent({ type: 'playback', active: false });
  };

  function play(buffer: ArrayBuffer) {
    const samples = pcm16ToFloat(buffer);
    if (!samples.length) return;
    const audioBuffer = audio.createBuffer(1, samples.length, outputRate);
    audioBuffer.copyToChannel(new Float32Array(samples), 0);
    const node = audio.createBufferSource();
    node.buffer = audioBuffer;
    node.connect(audio.destination);
    playhead = Math.max(playhead, audio.currentTime + START_DELAY_S);
    node.start(playhead);
    playhead += audioBuffer.duration;
    playing.add(node);
    onEvent({ type: 'playback', active: true });
    node.onended = () => { playing.delete(node); if (!playing.size) onEvent({ type: 'playback', active: false }); };
  }

  function stop() {
    if (stopped) return;
    stopped = true;
    try {
      if (socket.readyState === WebSocket.OPEN) socket.send(JSON.stringify({ type: 'stop' }));
      socket.close();
    } catch { /* already closing */ }
    processor.disconnect(); source.disconnect();
    stream.getTracks().forEach(track => track.stop());
    stopPlayback();
    void audio.close().catch(() => undefined);
    onEvent({ type: 'closed' });
  }

  socket.onmessage = message => {
    if (message.data instanceof ArrayBuffer) return play(message.data);
    let event: VoiceEvent;
    try { event = JSON.parse(String(message.data)) as VoiceEvent; } catch { return; }
    if (event.type === 'ready') { ready = true; outputRate = event.output_rate || outputRate; }
    if (event.type === 'interrupted') stopPlayback();
    onEvent(event);
  };
  socket.onerror = () => { onEvent({ type: 'error', message: 'The voice connection failed.' }); stop(); };
  socket.onclose = () => stop();
  return { stop };
}
