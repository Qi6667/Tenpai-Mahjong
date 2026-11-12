let context: AudioContext | null = null;
export function playTileSound(enabled: boolean) {
  if (!enabled) return;
  synthTileSound();
}
function synthTileSound() {
  try {
    context ??= new AudioContext();
    if (context.state === 'suspended') void context.resume();
    const oscillator = context.createOscillator(),
      gain = context.createGain(),
      t = context.currentTime;
    oscillator.type = 'triangle';
    oscillator.frequency.setValueAtTime(1050, t);
    oscillator.frequency.exponentialRampToValueAtTime(320, t + 0.045);
    gain.gain.setValueAtTime(0.055, t);
    gain.gain.exponentialRampToValueAtTime(0.001, t + 0.065);
    oscillator.connect(gain);
    gain.connect(context.destination);
    oscillator.start(t);
    oscillator.stop(t + 0.07);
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
