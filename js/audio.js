/**
 * Mobile-Friendly Audio Controller
 * - Unlocks cleanly on the first user tap (required by iOS Safari & Android Chrome)
 * - Keeps pencil ASMR soft at 3% default volume (matching the Swift app default)
 */

const SFX_FILES = {
  arrival: "./assets/arrival.wav",
  gift: "./assets/gift.wav",
  rose: "./assets/rose.wav",
  legendary: "./assets/legendary.wav",
  fanfare: "./assets/tier-fanfare.mp3",
  paperRemove: "./assets/paper-remove.mp3"
};

export class AudioController {
  constructor() {
    this.unlocked = false;
    this.pencilVolume = 0.03; // 3% default per user preference
    this.sfxVolume = 0.42;

    this.pencilAudio = new Audio("./assets/pencil-asmr.wav");
    this.pencilAudio.loop = true;
    this.pencilAudio.volume = this.pencilVolume;
    this.pencilAudio.preload = "auto";

    this.writingAudio = new Audio("./assets/writing-name-asmr.wav");
    this.writingAudio.loop = true;
    this.writingAudio.volume = this.pencilVolume;
    this.writingAudio.preload = "auto";

    this.activeLoop = null;
  }

  unlock() {
    if (this.unlocked) return;
    this.unlocked = true;
    // Prime looping tracks silently on first tap so later playback succeeds on mobile
    for (const track of [this.pencilAudio, this.writingAudio]) {
      const prevVol = track.volume;
      track.volume = 0;
      track.play().then(() => {
        track.pause();
        track.currentTime = 0;
        track.volume = prevVol;
      }).catch(() => {
        track.volume = prevVol;
      });
    }
  }

  startDrawingLoop(mode = "sketch") {
    if (!this.unlocked) return;
    const target = mode === "signature" ? this.writingAudio : this.pencilAudio;
    if (this.activeLoop === target && !target.paused) return;

    this.stopDrawingLoop();
    this.activeLoop = target;
    target.volume = this.pencilVolume;
    target.play().catch(() => {});
  }

  stopDrawingLoop() {
    if (this.activeLoop) {
      try {
        this.activeLoop.pause();
      } catch {
        // ignore
      }
      this.activeLoop = null;
    }
  }

  playSfx(name) {
    if (!this.unlocked) return;
    const src = SFX_FILES[name];
    if (!src) return;
    try {
      const clip = new Audio(src);
      clip.volume = this.sfxVolume;
      clip.play().catch(() => {});
    } catch {
      // ignore playback errors
    }
  }
}
