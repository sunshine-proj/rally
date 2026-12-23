/** Co-driver voice using the Web Speech API (works offline on most platforms). */
import type { Pacenote } from '../game/track/Pacenotes';

export class CoDriver {
  enabled = true;
  private voice: SpeechSynthesisVoice | null = null;

  constructor() {
    if (typeof speechSynthesis === 'undefined') return;
    const pick = () => {
      const voices = speechSynthesis.getVoices();
      this.voice = voices.find((v) => /en[-_](GB|IE|AU)/i.test(v.lang)) ?? voices.find((v) => v.lang.startsWith('en')) ?? null;
    };
    pick();
    speechSynthesis.addEventListener?.('voiceschanged', pick);
  }

  call(note: Pacenote, distance: number): void {
    if (!this.enabled || typeof speechSynthesis === 'undefined') return;
    let text = note.text.replace('Hairpin', 'hairpin');
    if (distance > 70) text = `${Math.round(distance / 10) * 10}, ${text}`;
    const u = new SpeechSynthesisUtterance(text);
    if (this.voice) u.voice = this.voice;
    u.rate = 1.35;
    u.pitch = 0.95;
    u.volume = 0.9;
    speechSynthesis.cancel();
    speechSynthesis.speak(u);
  }

  stop(): void {
    if (typeof speechSynthesis !== 'undefined') speechSynthesis.cancel();
  }
}
