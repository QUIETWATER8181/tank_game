// Radio traffic for the artillery-support loop. Pure line selection lives here so the
// wording is testable in Node; the browser half speaks through `speechSynthesis` when it is
// available and falls back to a two-tone radio chirp when it is not. Subtitles are always
// rendered by the HUD, so the call is readable even with sound off.
export const RADIO_LINES = Object.freeze({
  call: Object.freeze({ text: '炮火支援，五发覆盖，注意落点', tone: 'warn' }),
  callInZone: Object.freeze({ text: '炮火支援，五发覆盖；警告，你在覆盖区内', tone: 'bad' }),
  firstImpact: Object.freeze({ text: '落点确认，覆盖开始', tone: 'warn' }),
  lastImpact: Object.freeze({ text: '覆盖结束', tone: 'good' }),
  cooldown: Object.freeze({ text: '炮火支援装填中', tone: 'warn' })
});
export function strikeCallLine(inZone = false) {
  return inZone ? RADIO_LINES.callInZone : RADIO_LINES.call;
}
// The barrage walks five shells; the first one confirms the call and the last one closes it.
export function strikeImpactLine(index, total) {
  if (!Number.isFinite(index) || !Number.isFinite(total) || total <= 0) return null;
  if (index <= 0) return RADIO_LINES.firstImpact;
  if (index >= total - 1) return RADIO_LINES.lastImpact;
  return null;
}
// `speak` / `beep` are injectable so a unit test can assert the fallback order without a
// browser. Returning true from speak means the line was actually voiced.
export function createRadio({ onLine, speak, beep } = {}) {
  let context = null;
  let disposed = false;
  const defaultSpeak = text => {
    const synth = globalThis.speechSynthesis;
    const Utterance = globalThis.SpeechSynthesisUtterance;
    if (!synth || typeof Utterance !== 'function') return false;
    try {
      const utterance = new Utterance(text);
      utterance.lang = 'zh-CN';
      utterance.rate = 1.12;
      utterance.pitch = .78;
      utterance.volume = .85;
      // A radio call replaces the previous one instead of queueing behind a long backlog.
      synth.cancel();
      synth.speak(utterance);
      return true;
    } catch { return false; }
  };
  const defaultBeep = () => {
    try {
      const AudioContext = globalThis.AudioContext || globalThis.webkitAudioContext;
      if (!AudioContext) return;
      context ||= new AudioContext();
      if (context.state === 'suspended') context.resume().catch(() => {});
      const now = context.currentTime;
      const oscillator = context.createOscillator();
      const gain = context.createGain();
      oscillator.type = 'square';
      oscillator.frequency.setValueAtTime(760, now);
      oscillator.frequency.setValueAtTime(520, now + .09);
      gain.gain.setValueAtTime(.035, now);
      gain.gain.exponentialRampToValueAtTime(.0001, now + .18);
      oscillator.connect(gain).connect(context.destination);
      oscillator.start(now);
      oscillator.stop(now + .19);
    } catch { /* audio is optional */ }
  };
  const voice = speak || defaultSpeak;
  const chirp = beep || defaultBeep;
  return {
    say(line) {
      if (disposed || !line) return false;
      onLine?.(line);
      let spoken = false;
      try { spoken = Boolean(voice(line.text)); } catch { spoken = false; }
      if (!spoken) { try { chirp(); } catch { /* optional */ } }
      return spoken;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      try { globalThis.speechSynthesis?.cancel?.(); } catch { /* optional */ }
      try { context?.close?.(); } catch { /* optional */ }
      context = null;
    }
  };
}
