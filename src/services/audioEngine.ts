import type { Track } from '@/types/music';

type EngineCallbacks = {
  onTimeUpdate?: (currentTime: number, duration: number) => void;
  onEnded?: () => void;
  onPlayStateChange?: (playing: boolean) => void;
  onError?: (message: string) => void;
  onPrev?: () => void;
  onNext?: () => void;
};

interface AndroidMediaBridge {
  updateMediaState?: (
    title: string,
    artist: string,
    album: string,
    coverUrl: string,
    isPlaying: boolean,
    durationMs: number,
    positionMs: number,
  ) => void;
}

declare global {
  interface Window {
    __androgouMediaAction?: (action: string, valueMs?: number) => void;
  }
}

/**
 * Pure Native HTML5 Audio Engine + Real Web Audio FFT Analyser + Android Native MediaSession Bridge
 * Uses a real AnalyserNode for same-origin / blob / local tracks (true bass/vocal/treble FFT),
 * and safely uses a clean unattached <audio> element for cross-origin direct CDN streams so audio is NEVER muted by CORS.
 */
class EchoAudioEngine {
  private corsAudio: HTMLAudioElement;
  private directAudio: HTMLAudioElement;
  private activeAudio: HTMLAudioElement;

  private audioCtx: AudioContext | null = null;
  private analyser: AnalyserNode | null = null;
  private freqBins: Uint8Array<ArrayBuffer> | null = null;
  private smoothedBarsMap = new Map<number, number[]>();

  // Adaptive AGC & Center-Out Ripple Wavefront state (audio output remains 100% bit-clean!)
  private agcFloor = 0.08;
  private agcPeak = 0.55;
  private wavefrontHistory: number[] = new Array(28).fill(0.06);
  private lastWavePushAt = 0;
  private prevCenterEnergy = 0;

  private callbacks: EngineCallbacks = {};
  private candidateUrls: string[] = [];
  private candidateIndex = 0;
  private pendingStartTime = 0;
  private currentTrack: Track | null = null;
  private volume = 1;
  private playbackRate = 1;

  constructor() {
    this.corsAudio = new Audio();
    this.corsAudio.preload = 'auto';
    this.corsAudio.crossOrigin = 'anonymous';

    this.directAudio = new Audio();
    this.directAudio.preload = 'auto';

    this.activeAudio = this.corsAudio;
    this.bindEvents(this.corsAudio);
    this.bindEvents(this.directAudio);
    this.bindNativeMediaActions();
  }

  private isCorsAnalyzableUrl(url: string): boolean {
    if (!url) return false;
    if (url.startsWith('/') || url.startsWith('blob:') || url.startsWith('data:')) return true;
    try {
      const parsed = new URL(url, window.location.href);
      return parsed.origin === window.location.origin;
    } catch {
      return false;
    }
  }

  private ensureAnalyserConnected() {
    if (typeof window === 'undefined') return;
    if (this.analyser) {
      if (this.audioCtx?.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      return;
    }
    const Ctx =
      window.AudioContext ||
      (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
    if (!Ctx) return;

    try {
      const ctx = new Ctx();
      const analyser = ctx.createAnalyser();
      analyser.fftSize = 512;
      analyser.smoothingTimeConstant = 0.72;
      // Wide unclipped dB capture window; per-song dynamic range is normalized cleanly by adaptive AGC below
      analyser.minDecibels = -90;
      analyser.maxDecibels = -10;

      const source = ctx.createMediaElementSource(this.corsAudio);
      source.connect(analyser);
      analyser.connect(ctx.destination);

      this.audioCtx = ctx;
      this.analyser = analyser;
      this.freqBins = new Uint8Array(new ArrayBuffer(analyser.frequencyBinCount));
    } catch {
      // If Web Audio fails, playback still works normally via HTML5 audio
      this.analyser = null;
    }
  }

  private selectAudioForUrl(url: string): HTMLAudioElement {
    const useCors = this.isCorsAnalyzableUrl(url);
    const nextEl = useCors ? this.corsAudio : this.directAudio;
    const otherEl = useCors ? this.directAudio : this.corsAudio;

    if (!otherEl.paused) {
      otherEl.pause();
    }
    if (otherEl.src) {
      otherEl.removeAttribute('src');
      otherEl.load();
    }

    this.activeAudio = nextEl;
    this.activeAudio.volume = this.volume;
    this.activeAudio.playbackRate = this.playbackRate;

    if (useCors) {
      this.ensureAnalyserConnected();
    }
    return this.activeAudio;
  }

  private bindNativeMediaActions() {
    if (typeof window === 'undefined') return;
    window.__androgouMediaAction = (action: string, valueMs?: number) => {
      switch (action) {
        case 'play':
          this.play().catch(() => {});
          break;
        case 'pause':
          this.pause();
          break;
        case 'next':
          this.callbacks.onNext?.();
          break;
        case 'prev':
          this.callbacks.onPrev?.();
          break;
        case 'seek':
          if (typeof valueMs === 'number' && Number.isFinite(valueMs)) {
            this.seek(Math.max(0, valueMs / 1000));
          }
          break;
      }
    };
  }

  private syncNativeMediaState(isPlayingOverride?: boolean) {
    if (typeof window === 'undefined' || !this.currentTrack) return;
    const bridge = (window as unknown as { EchoAndroidBridge?: AndroidMediaBridge })
      .EchoAndroidBridge;
    if (!bridge?.updateMediaState) return;

    const playing =
      typeof isPlayingOverride === 'boolean' ? isPlayingOverride : !this.activeAudio.paused;
    const durSec =
      Number.isFinite(this.activeAudio.duration) && this.activeAudio.duration > 0
        ? this.activeAudio.duration
        : this.currentTrack.duration || 0;
    const posSec = Number.isFinite(this.activeAudio.currentTime)
      ? this.activeAudio.currentTime
      : 0;

    try {
      bridge.updateMediaState(
        this.currentTrack.title || '安狗音乐',
        this.currentTrack.artist || '未知歌手',
        this.currentTrack.album || '安狗音乐',
        this.currentTrack.cover || '',
        playing,
        Math.round(durSec * 1000),
        Math.round(posSec * 1000),
      );
    } catch {
      // ignore bridge errors
    }
  }

  private bindEvents(el: HTMLAudioElement) {
    el.addEventListener('timeupdate', () => {
      if (el !== this.activeAudio) return;
      this.callbacks.onTimeUpdate?.(
        el.currentTime || 0,
        Number.isFinite(el.duration) ? el.duration : 0,
      );
    });

    el.addEventListener('loadedmetadata', () => {
      if (el !== this.activeAudio) return;
      if (this.pendingStartTime > 0 && Number.isFinite(el.duration)) {
        if (this.pendingStartTime < el.duration - 1) {
          el.currentTime = this.pendingStartTime;
        }
        this.pendingStartTime = 0;
      }
      this.callbacks.onTimeUpdate?.(
        el.currentTime || 0,
        Number.isFinite(el.duration) ? el.duration : 0,
      );
      this.syncNativeMediaState();
    });

    el.addEventListener('ended', () => {
      if (el !== this.activeAudio) return;
      this.callbacks.onEnded?.();
    });

    el.addEventListener('play', () => {
      if (el !== this.activeAudio) return;
      if (el === this.corsAudio && this.audioCtx?.state === 'suspended') {
        this.audioCtx.resume().catch(() => {});
      }
      this.callbacks.onPlayStateChange?.(true);
      this.syncNativeMediaState(true);
    });

    el.addEventListener('pause', () => {
      if (el !== this.activeAudio) return;
      this.callbacks.onPlayStateChange?.(false);
      this.syncNativeMediaState(false);
    });

    el.addEventListener('error', () => {
      if (el !== this.activeAudio) return;
      // Automatically fail over to next backup CDN URL if available
      if (this.candidateIndex + 1 < this.candidateUrls.length) {
        this.candidateIndex++;
        const nextUrl = this.candidateUrls[this.candidateIndex];
        const nextEl = this.selectAudioForUrl(nextUrl);
        nextEl.src = nextUrl;
        nextEl.play().catch(() => {
          this.callbacks.onError?.('当前音源加载失败，请切换音质或重试');
        });
        return;
      }
      if (this.candidateUrls.length > 0) {
        this.callbacks.onError?.('音频资源不可用，请尝试切换其他音质');
      }
    });
  }

  setCallbacks(cb: EngineCallbacks) {
    this.callbacks = cb;
  }

  async loadAndPlay(urls: string | string[], track: Track, resumeFromSec = 0) {
    const list = (Array.isArray(urls) ? urls : [urls])
      .map((u) => String(u || '').trim())
      .filter(Boolean);

    if (list.length === 0) {
      this.callbacks.onError?.('未获取到有效播放地址');
      return;
    }

    this.candidateUrls = list;
    this.candidateIndex = 0;
    this.pendingStartTime = resumeFromSec > 0 ? resumeFromSec : 0;
    this.currentTrack = { ...track };

    const el = this.selectAudioForUrl(list[0]);
    el.src = list[0];
    this.updateMediaSession(track);
    this.syncNativeMediaState(true);

    try {
      await el.play();
    } catch (err) {
      const errName = (err as Error)?.name || '';
      if (errName === 'AbortError') return; // superseded by rapid track click
      if (this.candidateIndex + 1 < this.candidateUrls.length) {
        this.candidateIndex++;
        const fallbackUrl = this.candidateUrls[this.candidateIndex];
        const nextEl = this.selectAudioForUrl(fallbackUrl);
        nextEl.src = fallbackUrl;
        await nextEl.play().catch((e2) => {
          if ((e2 as Error)?.name !== 'AbortError') {
            this.callbacks.onError?.('播放启动失败，请点击播放按钮重试');
          }
        });
      } else {
        this.callbacks.onError?.('播放启动失败，请点击播放按钮重试');
      }
    }
  }

  hasSource(): boolean {
    return Boolean(this.activeAudio.src);
  }

  getPreciseCurrentTime(): number {
    return Number.isFinite(this.activeAudio.currentTime) ? this.activeAudio.currentTime : 0;
  }

  async play(): Promise<void> {
    if (!this.activeAudio.src) return;
    if (this.activeAudio === this.corsAudio && this.audioCtx?.state === 'suspended') {
      await this.audioCtx.resume().catch(() => {});
    }
    await this.activeAudio.play();
  }

  async togglePlay(): Promise<boolean> {
    if (!this.activeAudio.src) return false;
    if (this.activeAudio.paused) {
      await this.play();
      return true;
    } else {
      this.activeAudio.pause();
      return false;
    }
  }

  pause() {
    this.activeAudio.pause();
  }

  seek(seconds: number) {
    if (Number.isFinite(seconds) && seconds >= 0) {
      this.activeAudio.currentTime = seconds;
      this.syncNativeMediaState();
    }
  }

  setVolume(vol: number) {
    this.volume = Math.max(0, Math.min(1, vol));
    this.activeAudio.volume = this.volume;
  }

  setPlaybackRate(rate: number) {
    this.playbackRate = Math.max(0.5, Math.min(2.0, rate));
    this.activeAudio.playbackRate = this.playbackRate;
  }

  /**
   * Real-time Audio Spectrum Frame (60fps)
   * Uses software Adaptive AGC (auto-fits quiet piano & loud drops without ever altering audio quality)
   * + Center-Out Ripple Wavefront so beat peaks visibly radiate smoothly from center to both sides!
   */
  getSpectrumFrame(bars = 40): number[] {
    let smoothedBars = this.smoothedBarsMap.get(bars);
    if (!smoothedBars) {
      smoothedBars = new Array<number>(bars).fill(0.06);
      this.smoothedBarsMap.set(bars, smoothedBars);
    }

    if (this.activeAudio.paused) {
      for (let i = 0; i < bars; i++) {
        smoothedBars[i] = Math.max(0.06, smoothedBars[i] * 0.84);
      }
      return smoothedBars.slice();
    }

    const now = performance.now();
    const center = (bars - 1) / 2;
    const halfSpan = Math.max(1, center);

    // 1. Genuine real-time FFT from Web Audio AnalyserNode + Adaptive AGC + Center-Out Wavefront
    if (this.activeAudio === this.corsAudio && this.analyser && this.freqBins) {
      this.analyser.getByteFrequencyData(this.freqBins);
      const binCount = this.freqBins.length; // 256 bins (fftSize 512)

      // Compute musical band energies: bass kicks (40-250Hz: bins 1..6), vocals/mids (250-2.5kHz: bins 6..32), highs (2.5-7kHz: bins 32..80)
      let bassSum = 0;
      for (let b = 1; b <= 6 && b < binCount; b++) bassSum += this.freqBins[b];
      const bass = bassSum / (6 * 255);

      let midSum = 0;
      for (let b = 6; b <= 30 && b < binCount; b++) midSum += this.freqBins[b];
      const mid = midSum / (25 * 255);

      let highSum = 0;
      for (let b = 30; b <= 74 && b < binCount; b++) highSum += this.freqBins[b];
      const high = highSum / (45 * 255);

      const rawEnergy = bass * 0.56 + mid * 0.34 + high * 0.1;

      if (rawEnergy > 0.002) {
        // Adaptive AGC: tracks rolling floor & peak over ~2s so loud & quiet songs both breathe with rich contrast
        if (rawEnergy > this.agcPeak) {
          this.agcPeak = this.agcPeak + (rawEnergy - this.agcPeak) * 0.25;
        } else {
          this.agcPeak = Math.max(0.22, this.agcPeak * 0.994);
        }

        if (rawEnergy < this.agcFloor) {
          this.agcFloor = this.agcFloor + (rawEnergy - this.agcFloor) * 0.12;
        } else {
          // Gently pull floor upward toward steady-state background so beats pop out sharply!
          this.agcFloor = Math.min(this.agcPeak * 0.68, this.agcFloor + (rawEnergy - this.agcFloor) * 0.018);
        }

        const span = Math.max(0.14, this.agcPeak - this.agcFloor);
        const agcNorm = Math.max(0, Math.min(1, (rawEnergy - this.agcFloor) / span));

        // Emphasize transient beat punch (sudden rises jump cleanly, steady loudness stays balanced)
        const delta = Math.max(0, rawEnergy - this.prevCenterEnergy);
        this.prevCenterEnergy = this.prevCenterEnergy * 0.72 + rawEnergy * 0.28;
        const punch = Math.min(0.45, delta * 3.4);

        const centerSample = Math.max(0.08, Math.min(1, Math.pow(agcNorm, 1.35) * 0.82 + punch));

        // Advance the outward-traveling wavefront ring buffer at ~30Hz (~33ms per step) for silky visible propagation
        if (now - this.lastWavePushAt >= 32) {
          this.lastWavePushAt = now;
          this.wavefrontHistory.unshift(centerSample);
          if (this.wavefrontHistory.length > 28) {
            this.wavefrontHistory.pop();
          }
        } else {
          // Keep slot 0 live at 60fps for crisp zero-latency center response
          this.wavefrontHistory[0] = this.wavefrontHistory[0] * 0.4 + centerSample * 0.6;
        }

        // Map wavefront history symmetrically from center outward + subtle outer treble shimmer
        const rawTargets = new Array<number>(bars).fill(0.06);
        const histMax = this.wavefrontHistory.length - 1;
        for (let i = 0; i < bars; i++) {
          const distFrac = Math.abs(i - center) / halfSpan; // 0 at center -> 1 at outer edges
          // Fractional index into wavefront history for smooth sub-bar wave travel
          const hPos = distFrac * Math.min(16, histMax);
          const h0 = Math.floor(hPos);
          const h1 = Math.min(histMax, h0 + 1);
          const tLerp = hPos - h0;
          const waveVal = this.wavefrontHistory[h0] * (1 - tLerp) + this.wavefrontHistory[h1] * tLerp;

          // Blend a gentle touch of real mid/high shimmer into outer bars and taper elegantly toward edges
          const outerShimmer = (mid * 0.5 + high * 0.5) * distFrac * 0.28;
          const edgeEnvelope = 1 - Math.pow(distFrac, 1.85) * 0.58;
          rawTargets[i] = Math.max(0.06, Math.min(0.98, (waveVal + outerShimmer) * edgeEnvelope));
        }

        // 3-tap spatial Gaussian smoothing eliminates jittery spikes and produces liquid smooth wave silhouettes
        for (let i = 0; i < bars; i++) {
          const left = rawTargets[Math.max(0, i - 1)];
          const midVal = rawTargets[i];
          const right = rawTargets[Math.min(bars - 1, i + 1)];
          const smoothTarget = left * 0.22 + midVal * 0.56 + right * 0.22;

          const prev = smoothedBars[i];
          const alpha = smoothTarget > prev ? 0.36 : 0.16;
          smoothedBars[i] = prev + (smoothTarget - prev) * alpha;
        }
        return smoothedBars.slice();
      }
    }

    // 2. Smooth center-out wavefront fallback (for cross-origin native streams without CORS FFT access)
    const t = this.activeAudio.currentTime || now / 1000;
    for (let i = 0; i < bars; i++) {
      const dist = Math.abs(i - center) / halfSpan;
      const w1 = Math.sin(t * 5.2 - dist * 5.4) * 0.45;
      const w2 = Math.sin(t * 8.4 - dist * 7.8 + 0.9) * 0.3;
      const w3 = Math.cos(t * 3.1 - dist * 2.6) * 0.25;
      const normalized = Math.max(0, (w1 + w2 + w3 + 1) * 0.5);
      const envelope = 1 - Math.pow(dist, 1.8) * 0.6;
      const target = Math.max(0.07, Math.min(0.94, Math.pow(normalized, 1.35) * envelope));
      const prev = smoothedBars[i];
      smoothedBars[i] = prev + (target - prev) * 0.22;
    }
    return smoothedBars.slice();
  }

  updateMediaSession(track: Track) {
    if (!('mediaSession' in navigator)) return;
    try {
      navigator.mediaSession.metadata = new MediaMetadata({
        title: track.title,
        artist: track.artist,
        album: track.album || '安狗音乐',
        artwork: track.cover
          ? [
              { src: track.cover, sizes: '256x256', type: 'image/jpeg' },
              { src: track.cover, sizes: '512x512', type: 'image/jpeg' },
            ]
          : [],
      });
      navigator.mediaSession.setActionHandler('play', () => {
        this.play().catch(() => {});
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        this.pause();
      });
      navigator.mediaSession.setActionHandler('previoustrack', () => {
        this.callbacks.onPrev?.();
      });
      navigator.mediaSession.setActionHandler('nexttrack', () => {
        this.callbacks.onNext?.();
      });
      navigator.mediaSession.setActionHandler('seekto', (details) => {
        if (typeof details.seekTime === 'number') {
          this.seek(details.seekTime);
        }
      });
    } catch {
      // ignore
    }
  }
}

export const audioEngine = new EchoAudioEngine();
