import type { ArenaAudioSettings, ArenaSfxEvent } from "@/types/clinicalArena";

/**
 * Royalty-free built-in Web Audio API synthesizer + custom audio file controller
 * for STEM Genius Clinical Arena. Never blocks examination timers if browser
 * autoplay is restricted; participants have independent mute & volume controls.
 */
class ClinicalArenaAudioController {
  private ctx: AudioContext | null = null;
  private musicAudioEl: HTMLAudioElement | null = null;
  private synthMusicTimer: ReturnType<typeof setInterval> | null = null;
  private userMuted = false;
  private userVolume = 0.7; // 0..1
  private isDucked = false;
  private activeMusicKey: string | null = null;
  private activeTrackBaseVolume = 0.35;

  private ensureContext(): AudioContext | null {
    if (typeof window === "undefined") return null;
    if (!this.ctx || this.ctx.state === "closed") {
      const Ctx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return null;
      this.ctx = new Ctx();
    }
    if (this.ctx.state === "suspended") {
      this.ctx.resume().catch(() => {});
    }
    return this.ctx;
  }

  public unlock(): boolean {
    const c = this.ensureContext();
    return Boolean(c);
  }

  public setUserMuted(muted: boolean) {
    this.userMuted = muted;
    this.syncMusicVolume();
    if (muted && this.musicAudioEl) {
      this.musicAudioEl.pause();
    }
  }

  public setUserVolume(volume: number) {
    this.userVolume = Math.max(0, Math.min(1, volume));
    this.syncMusicVolume();
  }

  public setDucked(ducked: boolean) {
    this.isDucked = ducked;
    this.syncMusicVolume();
  }

  private effectiveMusicGain(settings?: Partial<ArenaAudioSettings>): number {
    if (this.userMuted) return 0;
    const base = settings?.music_volume ?? this.activeTrackBaseVolume;
    const duckFactor = this.isDucked && (settings?.duck_during_speech ?? true) ? 0.25 : 1;
    return Math.max(0, Math.min(1, base * this.userVolume * duckFactor));
  }

  private syncMusicVolume() {
    if (this.musicAudioEl) {
      this.musicAudioEl.volume = this.userMuted
        ? 0
        : Math.max(
            0,
            Math.min(
              1,
              this.activeTrackBaseVolume * this.userVolume * (this.isDucked ? 0.25 : 1)
            )
          );
    }
  }

  private playTone(freq: number, durationSec: number, type: OscillatorType = "sine", delaySec = 0, gainVal = 0.14) {
    if (this.userMuted) return;
    const ctx = this.ensureContext();
    if (!ctx) return;

    const now = ctx.currentTime + delaySec;
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, now);

    const scaled = gainVal * this.userVolume * (this.isDucked ? 0.5 : 1);
    gain.gain.setValueAtTime(0.0001, now);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.001, scaled), now + 0.015);
    gain.gain.exponentialRampToValueAtTime(0.0001, now + durationSec);

    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start(now);
    osc.stop(now + durationSec + 0.03);
  }

  public playSfx(event: ArenaSfxEvent, settings?: ArenaAudioSettings) {
    if (this.userMuted) return;
    if (settings && !settings.sfx_enabled) return;
    if (settings?.disabled_sfx?.[event]) return;

    const customUrl = settings?.custom_sfx?.[event];
    if (customUrl) {
      try {
        const audio = new Audio(customUrl);
        audio.volume = Math.max(0, Math.min(1, this.userVolume));
        void audio.play().catch(() => {});
        return;
      } catch {
        // fallback to built-in tone
      }
    }

    switch (event) {
      case "starting_bell":
        this.playTone(880, 0.35, "triangle", 0, 0.18);
        this.playTone(1320, 0.45, "sine", 0.08, 0.15);
        break;
      case "countdown_tick":
        this.playTone(660, 0.12, "sine", 0, 0.16);
        break;
      case "start_signal":
        this.playTone(523.25, 0.12, "triangle", 0, 0.2);
        this.playTone(659.25, 0.12, "triangle", 0.1, 0.2);
        this.playTone(1046.5, 0.32, "triangle", 0.2, 0.22);
        break;
      case "question_transition":
        this.playTone(587.33, 0.14, "sine", 0, 0.12);
        this.playTone(783.99, 0.18, "sine", 0.1, 0.12);
        break;
      case "station_transition":
        this.playTone(523.25, 0.25, "triangle", 0, 0.16);
        this.playTone(659.25, 0.25, "triangle", 0.12, 0.16);
        this.playTone(783.99, 0.35, "triangle", 0.24, 0.16);
        break;
      case "time_warning":
        this.playTone(740, 0.1, "square", 0, 0.09);
        this.playTone(740, 0.1, "square", 0.16, 0.09);
        break;
      case "time_up":
        this.playTone(330, 0.28, "sawtooth", 0, 0.12);
        this.playTone(246.94, 0.36, "sawtooth", 0.18, 0.12);
        break;
      case "correct":
        this.playTone(587.33, 0.12, "triangle", 0, 0.18);
        this.playTone(880, 0.26, "triangle", 0.1, 0.2);
        break;
      case "incorrect":
        this.playTone(220, 0.18, "sawtooth", 0, 0.1);
        this.playTone(185, 0.26, "sawtooth", 0.14, 0.1);
        break;
      case "leaderboard_reveal":
        this.playTone(440, 0.12, "triangle", 0, 0.15);
        this.playTone(554.37, 0.12, "triangle", 0.1, 0.15);
        this.playTone(659.25, 0.25, "triangle", 0.2, 0.18);
        break;
      case "victory":
        this.playTone(523.25, 0.16, "triangle", 0, 0.2);
        this.playTone(659.25, 0.16, "triangle", 0.13, 0.2);
        this.playTone(783.99, 0.16, "triangle", 0.26, 0.2);
        this.playTone(1046.5, 0.55, "triangle", 0.4, 0.24);
        break;
    }
  }

  public syncBackgroundMusic(settings: ArenaAudioSettings | undefined, stage: "lobby" | "countdown" | "exam" | "leaderboard") {
    if (!settings || !settings.music_enabled || this.userMuted) {
      this.stopMusic();
      return;
    }

    const allowedForStage =
      (stage === "lobby" && settings.play_in_lobby) ||
      (stage === "countdown" && settings.play_in_countdown) ||
      (stage === "exam" && settings.play_in_exam) ||
      (stage === "leaderboard" && settings.play_in_leaderboard);

    if (!allowedForStage) {
      this.stopMusic();
      return;
    }

    const key = settings.music_track === "custom" ? `custom:${settings.custom_music_url || ""}` : `synth:${settings.music_track}`;
    this.activeTrackBaseVolume = settings.music_volume ?? 0.35;
    if (this.activeMusicKey === key) {
      const vol = this.effectiveMusicGain(settings);
      if (this.musicAudioEl) {
        this.musicAudioEl.volume = vol;
        if (this.musicAudioEl.paused) void this.musicAudioEl.play().catch(() => {});
      }
      return;
    }

    this.stopMusic();
    this.activeMusicKey = key;

    if (settings.music_track === "custom" && settings.custom_music_url) {
      const el = new Audio(settings.custom_music_url);
      el.loop = settings.loop_music !== false;
      el.volume = this.effectiveMusicGain(settings);
      this.musicAudioEl = el;
      void el.play().catch(() => {});
      return;
    }

    // Built-in procedural Web Audio background pulse (safe offline/royalty-free)
    const chords: Record<string, number[][]> = {
      calm_focus: [
        [261.63, 329.63, 392.0],
        [220.0, 261.63, 329.63],
        [174.61, 220.0, 261.63],
        [196.0, 246.94, 293.66],
      ],
      competitive_pulse: [
        [293.66, 349.23, 440.0],
        [261.63, 329.63, 392.0],
        [220.0, 293.66, 349.23],
        [246.94, 329.63, 392.0],
      ],
      clinical_ambient: [
        [246.94, 293.66, 369.99],
        [220.0, 277.18, 329.63],
      ],
    };

    const progression = chords[settings.music_track] || chords.calm_focus;
    let step = 0;
    const playStep = () => {
      if (this.userMuted) return;
      const gain = this.effectiveMusicGain(settings) * 0.08;
      if (gain <= 0.002) return;
      const chord = progression[step % progression.length];
      chord.forEach((f, idx) => {
        this.playTone(f, 1.35, "sine", idx * 0.08, gain);
      });
      step += 1;
    };

    playStep();
    this.synthMusicTimer = setInterval(playStep, 1800);
  }

  public stopMusic() {
    this.activeMusicKey = null;
    if (this.musicAudioEl) {
      this.musicAudioEl.pause();
      this.musicAudioEl.currentTime = 0;
      this.musicAudioEl = null;
    }
    if (this.synthMusicTimer) {
      clearInterval(this.synthMusicTimer);
      this.synthMusicTimer = null;
    }
  }
}

export const clinicalArenaAudio = new ClinicalArenaAudioController();
