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
 * Pure Native HTML5 Audio Engine + Android Native MediaSession Bridge
 * Directly streams MP3 / OGG / FLAC / M4A / Hi-Res URLs from KuGou CDN with multi-URL failover,
 * and syncs real Android MediaSession + MediaStyle ForegroundService for lock-screen / HyperOS media pill.
 */
class EchoAudioEngine {
  private audio: HTMLAudioElement;
  private callbacks: EngineCallbacks = {};
  private candidateUrls: string[] = [];
  private candidateIndex = 0;
  private pendingStartTime = 0;
  private currentTrack: Track | null = null;

  constructor() {
    this.audio = new Audio();
    this.audio.preload = 'auto';
    this.bindEvents();
    this.bindNativeMediaActions();
  }

  private bindNativeMediaActions() {
    if (typeof window === 'undefined') return;
    window.__androgouMediaAction = (action: string, valueMs?: number) => {
      switch (action) {
        case 'play':
          this.audio.play().catch(() => {});
          break;
        case 'pause':
          this.audio.pause();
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
      typeof isPlayingOverride === 'boolean' ? isPlayingOverride : !this.audio.paused;
    const durSec =
      Number.isFinite(this.audio.duration) && this.audio.duration > 0
        ? this.audio.duration
        : this.currentTrack.duration || 0;
    const posSec = Number.isFinite(this.audio.currentTime) ? this.audio.currentTime : 0;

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

  private bindEvents() {
    this.audio.addEventListener('timeupdate', () => {
      this.callbacks.onTimeUpdate?.(
        this.audio.currentTime || 0,
        Number.isFinite(this.audio.duration) ? this.audio.duration : 0,
      );
    });

    this.audio.addEventListener('loadedmetadata', () => {
      if (this.pendingStartTime > 0 && Number.isFinite(this.audio.duration)) {
        if (this.pendingStartTime < this.audio.duration - 1) {
          this.audio.currentTime = this.pendingStartTime;
        }
        this.pendingStartTime = 0;
      }
      this.callbacks.onTimeUpdate?.(
        this.audio.currentTime || 0,
        Number.isFinite(this.audio.duration) ? this.audio.duration : 0,
      );
      this.syncNativeMediaState();
    });

    this.audio.addEventListener('ended', () => {
      this.callbacks.onEnded?.();
    });

    this.audio.addEventListener('play', () => {
      this.callbacks.onPlayStateChange?.(true);
      this.syncNativeMediaState(true);
    });

    this.audio.addEventListener('pause', () => {
      this.callbacks.onPlayStateChange?.(false);
      this.syncNativeMediaState(false);
    });

    this.audio.addEventListener('error', () => {
      // Automatically fail over to next backup CDN URL if available
      if (this.candidateIndex + 1 < this.candidateUrls.length) {
        this.candidateIndex++;
        const nextUrl = this.candidateUrls[this.candidateIndex];
        this.audio.src = nextUrl;
        this.audio.play().catch(() => {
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

    // Never set crossOrigin on <audio> so direct CDN 302 redirects & streams always play natively!
    this.audio.removeAttribute('crossorigin');
    this.audio.src = list[0];
    this.updateMediaSession(track);
    this.syncNativeMediaState(true);

    try {
      await this.audio.play();
    } catch (err) {
      const errName = (err as Error)?.name || '';
      if (errName === 'AbortError') return; // superseded by rapid track click
      if (this.candidateIndex + 1 < this.candidateUrls.length) {
        this.candidateIndex++;
        this.audio.src = this.candidateUrls[this.candidateIndex];
        await this.audio.play().catch((e2) => {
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
    return Boolean(this.audio.src);
  }

  async play(): Promise<void> {
    if (!this.audio.src) return;
    await this.audio.play();
  }

  async togglePlay(): Promise<boolean> {
    if (!this.audio.src) return false;
    if (this.audio.paused) {
      await this.audio.play();
      return true;
    } else {
      this.audio.pause();
      return false;
    }
  }

  pause() {
    this.audio.pause();
  }

  seek(seconds: number) {
    if (Number.isFinite(seconds) && seconds >= 0) {
      this.audio.currentTime = seconds;
      this.syncNativeMediaState();
    }
  }

  setVolume(vol: number) {
    this.audio.volume = Math.max(0, Math.min(1, vol));
  }

  setPlaybackRate(rate: number) {
    this.audio.playbackRate = Math.max(0.5, Math.min(2.0, rate));
  }

  /**
   * Smooth rhythm visualizer bars for Full-Screen Lyric View
   */
  getSpectrumFrame(bars = 44): number[] {
    const out = new Array<number>(bars).fill(0.05);
    if (this.audio.paused) return out;

    const t = performance.now() / 1000;
    for (let i = 0; i < bars; i++) {
      const centerWeight = 1 - Math.abs(i - bars * 0.42) / (bars * 0.78);
      const wave1 = Math.sin(t * 5.4 + i * 0.38) * 0.5 + 0.5;
      const wave2 = Math.cos(t * 8.9 - i * 0.52) * 0.5 + 0.5;
      out[i] = Math.max(
        0.06,
        Math.min(0.92, (wave1 * 0.55 + wave2 * 0.45) * Math.max(0.24, centerWeight)),
      );
    }
    return out;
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
        this.audio.play().catch(() => {});
      });
      navigator.mediaSession.setActionHandler('pause', () => {
        this.audio.pause();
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
