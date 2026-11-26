import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { audioEngine } from '@/services/audioEngine';
import {
  getPersonalFmBatch,
  getSongComments,
  getTrackLyrics,
  resolveTrackPlayUrl,
} from '@/services/kugouApi';
import {
  fetchTrackQualityOptions,
  getQualityBadge,
  getQualityLabel,
  QUALITY_META,
  type PersonalFmAction,
  type PersonalFmMode,
  type PersonalFmPoolId,
} from '@/services/kugouConceptNative';
import { useLibraryStore } from '@/stores/library';
import { useSettingsStore } from '@/stores/settings';
import type { CommentItem, LyricLine, PlayMode, QualityOption, SoundQuality, Track } from '@/types/music';

export const usePlayerStore = defineStore('player', () => {
  const settings = useSettingsStore();
  const library = useLibraryStore();

  const currentTrack = ref<Track | null>(null);
  const queue = ref<Track[]>([]);
  const isPlaying = ref(false);
  const isLoading = ref(false);
  const isSwitchingQuality = ref(false);
  const currentTime = ref(0);
  const duration = ref(0);
  const playMode = ref<PlayMode>('loop');
  const playbackRate = ref(1.0);
  const isPersonalFm = ref(false);

  // Desktop-parity Personal FM State (4 Radio Modes x 3 Song Pools + Dynamic Buffer)
  const FM_PREF_KEY = 'echo_fm_prefs_v1';
  const fmMode = ref<PersonalFmMode>('normal');
  const fmSongPoolId = ref<PersonalFmPoolId>(0);
  const fmTracks = ref<Track[]>([]);
  const fmLoading = ref(false);

  try {
    const rawFm = localStorage.getItem(FM_PREF_KEY);
    if (rawFm) {
      const parsed = JSON.parse(rawFm);
      if (['normal', 'small', 'peak', 'radio'].includes(parsed.mode)) fmMode.value = parsed.mode;
      if ([0, 1, 2].includes(parsed.songPoolId)) fmSongPoolId.value = parsed.songPoolId;
    }
  } catch {
    // ignore
  }

  function persistFmPrefs() {
    try {
      localStorage.setItem(
        FM_PREF_KEY,
        JSON.stringify({ mode: fmMode.value, songPoolId: fmSongPoolId.value }),
      );
    } catch {
      // ignore
    }
  }

  // Active Resolved Quality & 7-Tier Options for Current Song
  const activeQuality = ref<SoundQuality>(settings.soundQuality);
  const qualityOptions = ref<QualityOption[]>([]);

  // Modals & Drawers
  const showFullPlayer = ref(false);
  const showQueueSheet = ref(false);
  const showQualitySheet = ref(false);
  const showCommentsSheet = ref(false);
  const activeArtistName = ref('');
  const pendingDownloadTrack = ref<Track | null>(null);

  function openDownload(track?: Track | null) {
    const target = track || currentTrack.value;
    if (!target) return;
    if (target.source === 'local') {
      showToast('该曲目已是本机本地音频');
      return;
    }
    pendingDownloadTrack.value = target;
  }

  function openArtist(name: string) {
    const clean = name.trim();
    if (!clean || clean === '本地音乐人' || clean === '未知歌手') return;
    showFullPlayer.value = false;
    activeArtistName.value = clean;
  }

  function closeArtist() {
    activeArtistName.value = '';
  }

  // Lyrics & Comments
  const lyrics = ref<LyricLine[]>([]);
  const hotComments = ref<CommentItem[]>([]);
  const latestComments = ref<CommentItem[]>([]);
  const commentTotal = ref(0);

  // Toast message
  const toastMessage = ref('');
  let toastTimer: ReturnType<typeof setTimeout> | null = null;

  function showToast(msg: string, ms = 2800) {
    toastMessage.value = msg;
    if (toastTimer) clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toastMessage.value = '';
    }, ms);
  }

  const activeQualityBadge = computed(() => {
    if (currentTrack.value?.source === 'local') {
      return currentTrack.value.hasSq ? 'SQ' : 'HQ';
    }
    return getQualityBadge(activeQuality.value);
  });

  const activeQualityLabel = computed(() => getQualityLabel(activeQuality.value));

  // Build fallback display options while privilege request is loading
  const displayQualityOptions = computed<QualityOption[]>(() => {
    if (qualityOptions.value.length > 0) return qualityOptions.value;
    const isSuper = Boolean(settings.userProfile?.isSuperVip);
    return QUALITY_META.map((m) => ({
      quality: m.quality,
      label: m.label,
      badge: m.badge,
      hash: currentTrack.value?.hash || '',
      size: 0,
      sizeText: '',
      exists: true,
      obtainable: m.quality === '128',
      freeListen: m.quality === '128',
      needVip: m.quality !== '128',
      requireVipType: m.requireSuperVip ? 'suvip' : m.quality === '128' ? '' : 'concept',
      disabledReason: m.requireSuperVip && !isSuper ? '需超级 VIP' : '',
    }));
  });

  // Sleep timer countdown
  let sleepInterval: ReturnType<typeof setInterval> | null = null;
  function setSleepTimer(minutes: number) {
    settings.sleepTimerMinutes = minutes;
    if (sleepInterval) clearInterval(sleepInterval);
    if (minutes <= 0) {
      settings.sleepRemainingSec = 0;
      showToast('已关闭睡眠定时');
      return;
    }
    settings.sleepRemainingSec = minutes * 60;
    showToast(`睡眠定时已开启：${minutes} 分钟后自动暂停`);
    sleepInterval = setInterval(() => {
      if (settings.sleepRemainingSec > 1) {
        settings.sleepRemainingSec--;
      } else {
        settings.sleepRemainingSec = 0;
        settings.sleepTimerMinutes = 0;
        if (sleepInterval) clearInterval(sleepInterval);
        audioEngine.pause();
        showToast('🌙 睡眠定时时间到，晚安好梦');
      }
    }, 1000);
  }

  const activeLyricIndex = computed(() => {
    const ms = currentTime.value * 1000;
    if (lyrics.value.length === 0) return -1;
    for (let i = lyrics.value.length - 1; i >= 0; i--) {
      if (ms >= lyrics.value[i].timeMs - 80) {
        return i;
      }
    }
    return 0;
  });

  audioEngine.setCallbacks({
    onTimeUpdate: (cur, dur) => {
      currentTime.value = cur;
      if (dur > 0) duration.value = dur;
    },
    onPlayStateChange: (playing) => {
      isPlaying.value = playing;
    },
    onEnded: () => {
      handleTrackEnded();
    },
    onError: (msg) => {
      isLoading.value = false;
      isSwitchingQuality.value = false;
      showToast(msg);
    },
    onPrev: () => {
      playPrev();
    },
    onNext: () => {
      playNext();
    },
  });

  let playRequestSeq = 0;

  async function playTrack(track: Track, newQueue?: Track[], fmMode = false) {
    const reqId = ++playRequestSeq;
    isPersonalFm.value = fmMode;
    if (newQueue && newQueue.length > 0) {
      queue.value = [...newQueue];
    } else if (!queue.value.some((t) => (t.hash || t.id) === (track.hash || track.id))) {
      queue.value.unshift(track);
    }

    currentTrack.value = { ...track };
    currentTime.value = 0;
    duration.value = track.duration || 0;
    isLoading.value = true;
    qualityOptions.value = [];

    lyrics.value = [{ timeMs: 0, durationMs: 3000, text: '正在加载歌词...' }];
    hotComments.value = [];
    latestComments.value = [];
    commentTotal.value = 0;

    getTrackLyrics(track).then((lines) => {
      if (reqId === playRequestSeq && currentTrack.value?.id === track.id) {
        lyrics.value = lines;
      }
    });

    if (track.source === 'kugou' && track.hash) {
      getSongComments(track.hash).then((res) => {
        if (reqId === playRequestSeq && currentTrack.value?.id === track.id) {
          hotComments.value = res.hot;
          latestComments.value = res.latest;
          commentTotal.value = res.total;
        }
      });
    }

    try {
      const resolved = await resolveTrackPlayUrl(track, settings.soundQuality, false);
      if (reqId !== playRequestSeq || currentTrack.value?.id !== track.id) return;

      activeQuality.value = resolved.resolvedQuality;
      if (resolved.qualityOptions.length > 0) {
        qualityOptions.value = resolved.qualityOptions;
      }
      if (resolved.cover && (currentTrack.value.cover === '/logo.png' || !currentTrack.value.cover)) {
        currentTrack.value.cover = resolved.cover;
      }
      if (resolved.duration && resolved.duration > 0) {
        duration.value = resolved.duration;
      }

      library.recordHistory(currentTrack.value);
      await audioEngine.loadAndPlay(resolved.urls, currentTrack.value, 0);
      isLoading.value = false;

      if (resolved.downgradeNotice) {
        showToast(resolved.downgradeNotice, 3200);
      }
    } catch (err) {
      if (reqId !== playRequestSeq) return;
      isLoading.value = false;
      showToast((err as Error)?.message || '暂时无法获取该曲目音源', 3600);
    }
  }

  /**
   * Opens the 7-tier Sound Quality selector and refreshes current track's quality options if needed
   */
  async function openQualitySelector() {
    showQualitySheet.value = true;
    const track = currentTrack.value;
    if (track && track.source === 'kugou' && track.hash) {
      try {
        const priv = await fetchTrackQualityOptions(track, settings.userProfile);
        if (currentTrack.value?.id === track.id && priv.options.length > 0) {
          qualityOptions.value = priv.options;
        }
      } catch {
        // keep existing options
      }
    }
  }

  /**
   * Seamlessly switches audio quality for the currently playing song (keeping playback position!)
   */
  async function selectSoundQuality(targetQuality: SoundQuality) {
    const opt = displayQualityOptions.value.find((o) => o.quality === targetQuality);
    if (opt?.disabledReason) {
      showToast(`${opt.label}不可用：${opt.disabledReason}`);
      return;
    }

    settings.soundQuality = targetQuality;
    if (!currentTrack.value || currentTrack.value.source === 'local') {
      activeQuality.value = targetQuality;
      showQualitySheet.value = false;
      showToast(`已将默认音质设为「${getQualityLabel(targetQuality)}」`);
      return;
    }

    if (activeQuality.value === targetQuality && isPlaying.value) {
      showQualitySheet.value = false;
      return;
    }

    isSwitchingQuality.value = true;
    const resumeTime = currentTime.value;
    const track = currentTrack.value;

    try {
      const resolved = await resolveTrackPlayUrl(track, targetQuality, true);
      if (currentTrack.value?.id !== track.id) return;

      activeQuality.value = resolved.resolvedQuality;
      if (resolved.qualityOptions.length > 0) {
        qualityOptions.value = resolved.qualityOptions;
      }
      await audioEngine.loadAndPlay(resolved.urls, track, resumeTime);
      showQualitySheet.value = false;
      showToast(`已切换至「${getQualityLabel(resolved.resolvedQuality)}」音质`);
    } catch (err) {
      showToast((err as Error)?.message || '切换音质失败，继续保持当前播放');
    } finally {
      isSwitchingQuality.value = false;
    }
  }

  async function togglePlay() {
    if (!currentTrack.value && queue.value.length > 0) {
      await playTrack(queue.value[0]);
      return;
    }
    if (!audioEngine.hasSource() && currentTrack.value) {
      await playTrack(currentTrack.value);
      return;
    }
    try {
      await audioEngine.togglePlay();
    } catch {
      if (currentTrack.value) {
        await playTrack(currentTrack.value);
      }
    }
  }

  function seekTo(seconds: number) {
    currentTime.value = seconds;
    audioEngine.seek(seconds);
  }

  function setRate(rate: number) {
    playbackRate.value = rate;
    audioEngine.setPlaybackRate(rate);
    showToast(`倍速已切换为 ${rate}x`);
  }

  function cyclePlayMode() {
    const order: PlayMode[] = ['loop', 'single', 'shuffle', 'sequence'];
    const next = order[(order.indexOf(playMode.value) + 1) % order.length];
    playMode.value = next;
    const labels: Record<PlayMode, string> = {
      loop: '列表循环',
      single: '单曲循环',
      shuffle: '随机漫游',
      sequence: '顺序播放',
    };
    showToast(`播放模式：${labels[next]}`);
  }

  async function handleTrackEnded() {
    if (playMode.value === 'single' && currentTrack.value) {
      seekTo(0);
      await audioEngine.play();
      return;
    }
    await playNext(true);
  }

  async function playNext(fromAutoEnd = false) {
    if (isPersonalFm.value) {
      const idx = queue.value.findIndex((t) => t.id === currentTrack.value?.id);
      if (idx >= 0 && idx < queue.value.length - 1) {
        const nextTrack = queue.value[idx + 1];
        await playTrack(nextTrack, undefined, true);
        // Replenish FM buffer in background when running low (< 3 tracks remaining)
        if (queue.value.length - 1 - (idx + 1) < 3) {
          replenishFmTracks('play');
        }
      } else {
        const more = await getPersonalFmBatch({
          mode: fmMode.value,
          songPoolId: fmSongPoolId.value,
          action: 'play',
          hash: currentTrack.value?.hash,
          playtime: currentTime.value,
          isOverplay: fromAutoEnd,
          remainSongcnt: 0,
        });
        if (more.length > 0) {
          const existingKeys = new Set(queue.value.map((t) => t.hash || t.id));
          const fresh = more.filter((t) => !existingKeys.has(t.hash || t.id));
          const combined = [...queue.value, ...(fresh.length > 0 ? fresh : more)];
          fmTracks.value = combined;
          const nextTrack = fresh[0] || more[0];
          if (nextTrack) await playTrack(nextTrack, combined, true);
        }
      }
      return;
    }

    if (queue.value.length === 0) return;
    const curIdx = queue.value.findIndex((t) => t.id === currentTrack.value?.id);

    if (playMode.value === 'shuffle') {
      const randIdx = Math.floor(Math.random() * queue.value.length);
      await playTrack(queue.value[randIdx]);
      return;
    }

    if (curIdx + 1 < queue.value.length) {
      await playTrack(queue.value[curIdx + 1]);
    } else if (playMode.value === 'loop' || !fromAutoEnd) {
      await playTrack(queue.value[0]);
    }
  }

  async function playPrev() {
    if (currentTime.value > 4) {
      seekTo(0);
      return;
    }
    if (queue.value.length === 0) return;
    const curIdx = queue.value.findIndex((t) => t.id === currentTrack.value?.id);
    const prevIdx = curIdx > 0 ? curIdx - 1 : queue.value.length - 1;
    await playTrack(queue.value[prevIdx], undefined, isPersonalFm.value);
  }

  async function replenishFmTracks(action: PersonalFmAction = 'play') {
    try {
      const more = await getPersonalFmBatch({
        mode: fmMode.value,
        songPoolId: fmSongPoolId.value,
        action,
        hash: currentTrack.value?.hash,
        remainSongcnt: fmTracks.value.length,
      });
      if (more.length > 0) {
        const seen = new Set(fmTracks.value.map((t) => t.hash || t.id));
        const fresh = more.filter((t) => !seen.has(t.hash || t.id));
        if (fresh.length > 0) {
          fmTracks.value = [...fmTracks.value, ...fresh];
          if (isPersonalFm.value) {
            queue.value = [...fmTracks.value];
          }
        }
      }
    } catch {
      // ignore background refill error
    }
  }

  async function loadPersonalFm(options?: {
    autoPlay?: boolean;
    action?: PersonalFmAction;
    reset?: boolean;
  }) {
    fmLoading.value = true;
    try {
      const batch = await getPersonalFmBatch({
        mode: fmMode.value,
        songPoolId: fmSongPoolId.value,
        action: options?.action || 'play',
        hash: currentTrack.value?.hash,
      });
      if (batch.length > 0) {
        fmTracks.value = batch;
        if (options?.autoPlay) {
          await playTrack(batch[0], batch, true);
        }
      } else {
        showToast('私人 FM 暂时繁忙，请稍后重试');
      }
    } finally {
      fmLoading.value = false;
    }
  }

  async function setFmMode(mode: PersonalFmMode) {
    if (fmMode.value === mode && fmTracks.value.length > 0) return;
    fmMode.value = mode;
    persistFmPrefs();
    await loadPersonalFm({ autoPlay: isPersonalFm.value, action: 'update_recommend_source', reset: true });
  }

  async function setFmSongPool(poolId: PersonalFmPoolId) {
    if (fmSongPoolId.value === poolId && fmTracks.value.length > 0) return;
    fmSongPoolId.value = poolId;
    persistFmPrefs();
    await loadPersonalFm({ autoPlay: isPersonalFm.value, action: 'change_song_pool', reset: true });
  }

  async function playFmTrack(track: Track) {
    await playTrack(track, fmTracks.value.length > 0 ? fmTracks.value : [track], true);
  }

  async function dislikeFmTrack(track?: Track | null) {
    const target = track || currentTrack.value || fmTracks.value[0];
    if (!target) return;
    const key = target.hash || target.id;
    showToast(`已标记不喜欢《${target.title}》，后续将减少类似推荐`);

    const wasCurrent = currentTrack.value && (currentTrack.value.hash || currentTrack.value.id) === key;
    const prevIdx = fmTracks.value.findIndex((t) => (t.hash || t.id) === key);
    fmTracks.value = fmTracks.value.filter((t) => (t.hash || t.id) !== key);
    if (isPersonalFm.value) {
      queue.value = [...fmTracks.value];
    }

    // Report 'garbage' feedback to KuGou Personal FM API & pull fresh replacement tracks
    getPersonalFmBatch({
      mode: fmMode.value,
      songPoolId: fmSongPoolId.value,
      action: 'garbage',
      hash: target.hash,
      playtime: currentTime.value,
      remainSongcnt: fmTracks.value.length,
    })
      .then((more) => {
        const seen = new Set(fmTracks.value.map((t) => t.hash || t.id));
        const fresh = more.filter((t) => !seen.has(t.hash || t.id) && (t.hash || t.id) !== key);
        if (fresh.length > 0) {
          fmTracks.value = [...fmTracks.value, ...fresh];
          if (isPersonalFm.value) queue.value = [...fmTracks.value];
        }
      })
      .catch(() => {});

    if (wasCurrent && fmTracks.value.length > 0) {
      const nextTrack = fmTracks.value[Math.min(Math.max(prevIdx, 0), fmTracks.value.length - 1)];
      if (nextTrack) await playTrack(nextTrack, fmTracks.value, true);
    } else if (fmTracks.value.length === 0) {
      await loadPersonalFm({ autoPlay: true, action: 'garbage' });
    }
  }

  function reportFmFavoriteFeedback(track: Track, liked: boolean) {
    if (!track.hash) return;
    getPersonalFmBatch({
      mode: fmMode.value,
      songPoolId: fmSongPoolId.value,
      action: liked ? 'click_red' : 'cancel_red',
      hash: track.hash,
      playtime: currentTime.value,
    }).catch(() => {});
  }

  async function startPersonalFm() {
    if (fmTracks.value.length === 0) {
      await loadPersonalFm({ autoPlay: true });
    } else {
      await playTrack(fmTracks.value[0], fmTracks.value, true);
    }
  }

  function removeFromQueue(trackId: string) {
    queue.value = queue.value.filter((t) => t.id !== trackId);
  }

  return {
    currentTrack,
    queue,
    isPlaying,
    isLoading,
    isSwitchingQuality,
    currentTime,
    duration,
    playMode,
    playbackRate,
    isPersonalFm,
    fmMode,
    fmSongPoolId,
    fmTracks,
    fmLoading,
    activeQuality,
    activeQualityBadge,
    activeQualityLabel,
    qualityOptions,
    displayQualityOptions,
    showFullPlayer,
    showQueueSheet,
    showQualitySheet,
    showCommentsSheet,
    activeArtistName,
    openArtist,
    closeArtist,
    pendingDownloadTrack,
    openDownload,
    lyrics,
    activeLyricIndex,
    hotComments,
    latestComments,
    commentTotal,
    toastMessage,
    showToast,
    setSleepTimer,
    playTrack,
    openQualitySelector,
    selectSoundQuality,
    togglePlay,
    seekTo,
    setRate,
    cyclePlayMode,
    playNext,
    playPrev,
    loadPersonalFm,
    setFmMode,
    setFmSongPool,
    playFmTrack,
    dislikeFmTrack,
    reportFmFavoriteFeedback,
    startPersonalFm,
    removeFromQueue,
  };
});
