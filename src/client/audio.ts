let context: AudioContext | null = null;
let tileImpact: AudioBuffer | null = null;

function createTileImpact(audio: AudioContext) {
  const buffer = audio.createBuffer(1, Math.ceil(audio.sampleRate * 0.028), audio.sampleRate);
  const samples = buffer.getChannelData(0);
  let seed = 7419;
  let surface = 0;
  let low = 0;
  const surfaceFilter = 1 - Math.exp((-2 * Math.PI * 1900) / audio.sampleRate);
  const lowFilter = 1 - Math.exp((-2 * Math.PI * 280) / audio.sampleRate);

  for (let i = 0; i < samples.length; i++) {
    const t = i / audio.sampleRate;
    seed = (Math.imul(seed, 1664525) + 1013904223) | 0;
    const noise = seed / 2147483648;
    surface += (noise - surface) * surfaceFilter;
    low += (surface - low) * lowFilter;

    // Soft, filtered contact noise with a trace of felt friction; no ringing pure tones.
    const contact = Math.exp(-t / 0.0022) * 0.7;
    const friction = Math.exp(-t / 0.0055) * 0.12;
    const attack = Math.min(1, t / 0.00035);
    const release = Math.min(1, (samples.length - 1 - i) / (audio.sampleRate * 0.003));
    samples[i] = (surface - low) * (contact + friction) * attack * release;
  }

  return buffer;
}

export function playTileSound(enabled: boolean) {
  if (!enabled) return;
  synthTileSound();
}
function synthTileSound() {
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume().catch(() => {});
    tileImpact ??= createTileImpact(context);
    const source = context.createBufferSource();
    const gain = context.createGain();
    source.buffer = tileImpact;
    gain.gain.value = 0.18;
    source.connect(gain);
    gain.connect(context.destination);
    source.onended = () => {
      source.disconnect();
      gain.disconnect();
    };
    source.start();
  } catch {
    /* Audio is optional when the browser does not expose Web Audio. */
  }
}
export function speakCall(call: string, enabled: boolean) {
  if (!enabled) return;
  speakFallback(call);
}
function speakFallback(call: string) {
  if (!('speechSynthesis' in window)) return;
  const texts: Record<string, string> = {
    riichi: 'リーチ',
    chi: 'チー',
    pon: 'ポン',
    kan: 'カン',
    tsumo: 'ツモ',
  };
  if (!texts[call]) return;
  const voice = speechSynthesis.getVoices().find((v) => v.lang.startsWith('ja'));
  if (!voice) return;
  const utterance = new SpeechSynthesisUtterance(texts[call]);
  utterance.lang = 'ja-JP';
  utterance.voice = voice;
  utterance.rate = 1.05;
  utterance.volume = 0.7;
  speechSynthesis.speak(utterance);
}
