<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import {
  ChevronDown,
  Download,
  Heart,
  MessageSquareText,
  AudioWaveform,
  Repeat,
  Repeat1,
  Shuffle,
  ListOrdered,
  SkipBack,
  SkipForward,
  Play,
  Pause,
  ListMusic,
  Share2,
  Loader2,
  Radio,
} from 'lucide-vue-next';
import { Share } from '@capacitor/share';
import { audioEngine } from '@/services/audioEngine';
import { getSongComments } from '@/services/kugouApi';
import { usePlayerStore } from '@/stores/player';
import { useLibraryStore } from '@/stores/library';
import { useSettingsStore } from '@/stores/settings';
import { useSwipeGesture } from '@/composables/useSwipeGesture';
import type { LyricWord, Track } from '@/types/music';

const player = usePlayerStore();
const library = useLibraryStore();
const settings = useSettingsStore();

const viewTab = ref<'cover' | 'lyric'>('cover');
const lyricContainerRef = ref<HTMLElement | null>(null);
const discStageRef = ref<HTMLElement | null>(null);
const spectrumBars = ref<number[]>(new Array(44).fill(0.06));
const smoothTimeMs = ref<number>(0);
const trackTransition = ref<'track-next' | 'track-prev'>('track-next');
const heartPopping = ref(false);
let rafId: number | null = null;

const isFav = computed(() => library.isFavorite(player.currentTrack));

// Compute real adjacent tracks in queue for dual-disc live carousel
const liveAdjacentTracks = computed(() => {
  const cur = player.currentTrack;
  const list = player.queue;
  if (!cur || list.length <= 1) {
    return { prev: cur, current: cur, next: cur };
  }
  const curIdx = list.findIndex((t) => (t.hash || t.id) === (cur.hash || cur.id));
  if (curIdx < 0) {
    return { prev: list[list.length - 1], current: cur, next: list[0] };
  }
  const prev = list[curIdx > 0 ? curIdx - 1 : list.length - 1];
  const next = list[(curIdx + 1) % list.length];
  return { prev, current: cur, next };
});

// Dual-disc carousel state
const dragPx = ref(0);
const stageWidth = ref(390);
const isDiscDragging = ref(false);
const isDiscAnimating = ref(false);
const didDiscSwipe = ref(false);
const frozenSlots = ref<{ prev: Track | null; current: Track | null; next: Track | null } | null>(
  null,
);

let discActive = false;
let discMode: 'touch' | 'mouse' | null = null;
let discTouchId: number | null = null;
let discBoundEl: HTMLElement | null = null;
let discLastTouchEndAt = 0;
let discStartX = 0;
let discStartY = 0;
let discLastX = 0;
let discPrevDx = 0;
let discPrevTime = 0;
let discCurrDx = 0;
let discCurrTime = 0;
let discAxisLocked: 'x' | 'y' | null = null;
let discAnimTimer: ReturnType<typeof setTimeout> | null = null;
let discSwipeResetTimer: ReturnType<typeof setTimeout> | null = null;

const activeSlots = computed(() => frozenSlots.value || liveAdjacentTracks.value);

const carouselItems = computed(() => [
  { key: 'prev', offsetIndex: -1, track: activeSlots.value.prev },
  { key: 'current', offsetIndex: 0, track: activeSlots.value.current },
  { key: 'next', offsetIndex: 1, track: activeSlots.value.next },
]);

function measureStageWidth(): number {
  const w = discStageRef.value?.clientWidth || window.innerWidth || 390;
  stageWidth.value = Math.max(280, w);
  return stageWidth.value;
}

function getDiscSlotStyle(offsetIndex: number) {
  const width = stageWidth.value || 390;
  // Normalized distance from center: 0 = center, -1 = offscreen left, +1 = offscreen right
  const norm = offsetIndex + dragPx.value / width;
  const absNorm = Math.min(1.25, Math.abs(norm));
  // Smooth arch trajectory matching the drawn curve: crest at center, gracefully curving down-left / down-right offscreen
  const arcY = absNorm * absNorm * 68;
  const tiltDeg = norm * 16;
  const baseScale =
    offsetIndex === 0 && !player.isPlaying && !isDiscDragging.value && !isDiscAnimating.value
      ? 0.95
      : 1;
  const scale = baseScale * (1 - Math.min(0.12, absNorm * 0.12));
  const opacity = Math.max(0.15, 1 - absNorm * 0.55);

  return {
    transform: `translate3d(0, ${arcY}px, 0) rotate(${tiltDeg}deg) scale(${scale})`,
    opacity,
    transition: isDiscAnimating.value
      ? 'transform 0.38s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.32s ease'
      : 'none',
  };
}

function triggerCarouselSwitch(direction: -1 | 1, useExactAdjacent = true) {
  if (isDiscAnimating.value) return;
  const width = measureStageWidth();
  const snapshot = { ...liveAdjacentTracks.value };
  const targetTrack = direction === -1 ? snapshot.next : snapshot.prev;

  // If queue only has 1 song and not FM, just bounce back cleanly
  if (
    !player.isPersonalFm &&
    (!targetTrack ||
      (targetTrack.hash || targetTrack.id) === (snapshot.current?.hash || snapshot.current?.id))
  ) {
    isDiscAnimating.value = true;
    dragPx.value = 0;
    discAnimTimer = setTimeout(() => {
      isDiscAnimating.value = false;
    }, 340);
    return;
  }

  trackTransition.value = direction === -1 ? 'track-next' : 'track-prev';
  frozenSlots.value = snapshot;
  isDiscAnimating.value = true;
  // Slide outgoing disc completely off-screen and incoming real disc smoothly into dead center
  dragPx.value = direction * width;

  if (discAnimTimer) clearTimeout(discAnimTimer);
  discAnimTimer = setTimeout(() => {
    // Commit track switch and snap rail back to 0 in the same tick for zero-flicker handoff
    if (direction === -1) {
      if (useExactAdjacent && targetTrack && player.playMode !== 'shuffle' && !player.isPersonalFm) {
        player.playTrack(targetTrack, undefined, false);
      } else {
        player.playNext();
      }
    } else {
      if (useExactAdjacent && targetTrack) {
        player.playTrack(targetTrack, undefined, player.isPersonalFm);
      } else {
        player.playPrev();
      }
    }

    isDiscAnimating.value = false;
    dragPx.value = 0;
    frozenSlots.value = null;
  }, 380);
}

function detachDiscListeners() {
  if (discBoundEl) {
    discBoundEl.removeEventListener('touchmove', onDiscNativeTouchMove);
    discBoundEl.removeEventListener('touchend', onDiscNativeTouchEnd);
    discBoundEl.removeEventListener('touchcancel', onDiscNativeTouchCancel);
    discBoundEl = null;
  }
  window.removeEventListener('mousemove', onDiscWindowMouseMove);
  window.removeEventListener('mouseup', onDiscWindowMouseUp);
}

function beginDiscGesture(mode: 'touch' | 'mouse', clientX: number, clientY: number) {
  measureStageWidth();
  detachDiscListeners();
  discActive = true;
  discMode = mode;
  discStartX = clientX;
  discStartY = clientY;
  discLastX = clientX;
  const now = performance.now();
  discPrevDx = 0;
  discPrevTime = now;
  discCurrDx = 0;
  discCurrTime = now;
  discAxisLocked = null;
  isDiscDragging.value = false;
  didDiscSwipe.value = false;
}

function moveDiscGesture(clientX: number, clientY: number, nativeEvent: Event) {
  if (!discActive) return;

  discLastX = clientX;
  const dx = clientX - discStartX;
  const dy = clientY - discStartY;
  const absX = Math.abs(dx);
  const absY = Math.abs(dy);

  if (!discAxisLocked) {
    if (absX < 6 && absY < 6) return;
    if (absX >= absY * 0.88) {
      discAxisLocked = 'x';
      isDiscDragging.value = true;
    } else {
      discAxisLocked = 'y';
      detachDiscListeners();
      discActive = false;
      discMode = null;
      discTouchId = null;
      return;
    }
  }

  if (discAxisLocked === 'x') {
    if (nativeEvent.cancelable) nativeEvent.preventDefault();
    const now = performance.now();
    if (now - discCurrTime >= 16) {
      discPrevDx = discCurrDx;
      discPrevTime = discCurrTime;
      discCurrDx = dx;
      discCurrTime = now;
    }
    const maxDrag = stageWidth.value * 0.96;
    dragPx.value = Math.max(-maxDrag, Math.min(maxDrag, dx));
    if (absX > 8) {
      didDiscSwipe.value = true;
    }
  }
}

function endDiscGesture(endX: number) {
  if (!discActive) return;

  const wasHorizontal = isDiscDragging.value;
  const dx = endX - discStartX;
  const now = performance.now();
  const dt = Math.max(12, now - discPrevTime);
  const instVelocity = Math.abs(dx - discPrevDx) / dt;
  const sameDir = Math.sign(dx - discPrevDx) === Math.sign(dx) || Math.abs(dx - discPrevDx) < 2;

  detachDiscListeners();
  discActive = false;
  discMode = null;
  discTouchId = null;
  discAxisLocked = null;
  isDiscDragging.value = false;

  if (wasHorizontal) {
    // Natural mobile threshold: ~15% screen width (~54px) on slow drag, or gentle 18px flick
    const threshold = Math.min(58, stageWidth.value * 0.15);
    const shouldSwitch =
      Math.abs(dx) >= threshold || (sameDir && Math.abs(dx) >= 18 && instVelocity >= 0.22);

    if (shouldSwitch) {
      triggerCarouselSwitch(dx < 0 ? -1 : 1, true);
    } else {
      isDiscAnimating.value = true;
      dragPx.value = 0;
      if (discAnimTimer) clearTimeout(discAnimTimer);
      discAnimTimer = setTimeout(() => {
        isDiscAnimating.value = false;
      }, 340);
    }
  }

  if (didDiscSwipe.value) {
    if (discSwipeResetTimer) clearTimeout(discSwipeResetTimer);
    discSwipeResetTimer = setTimeout(() => {
      didDiscSwipe.value = false;
    }, 150);
  }
}

function findDiscTouch(list: TouchList): Touch | null {
  for (let i = 0; i < list.length; i++) {
    if (list[i].identifier === discTouchId) return list[i];
  }
  return null;
}

function onDiscNativeTouchMove(e: TouchEvent) {
  if (!discActive || discMode !== 'touch') return;
  const t = findDiscTouch(e.touches);
  if (!t) return;
  moveDiscGesture(t.clientX, t.clientY, e);
}

function onDiscNativeTouchEnd(e: TouchEvent) {
  if (!discActive || discMode !== 'touch') return;
  const t = findDiscTouch(e.changedTouches);
  if (!t) return;
  discLastTouchEndAt = performance.now();
  endDiscGesture(t.clientX);
}

function onDiscNativeTouchCancel() {
  if (!discActive || discMode !== 'touch') return;
  discLastTouchEndAt = performance.now();
  endDiscGesture(discLastX);
}

function onDiscTouchStart(e: TouchEvent) {
  if (viewTab.value !== 'cover' || isDiscAnimating.value || e.touches.length !== 1) return;
  const t = e.touches[0];
  beginDiscGesture('touch', t.clientX, t.clientY);
  discTouchId = t.identifier;
  const el = e.currentTarget as HTMLElement | null;
  if (el) {
    discBoundEl = el;
    el.addEventListener('touchmove', onDiscNativeTouchMove, { passive: false });
    el.addEventListener('touchend', onDiscNativeTouchEnd, { passive: true });
    el.addEventListener('touchcancel', onDiscNativeTouchCancel, { passive: true });
  }
}

function onDiscWindowMouseMove(e: MouseEvent) {
  if (!discActive || discMode !== 'mouse') return;
  moveDiscGesture(e.clientX, e.clientY, e);
}

function onDiscWindowMouseUp(e: MouseEvent) {
  if (!discActive || discMode !== 'mouse') return;
  endDiscGesture(e.clientX);
}

function onDiscMouseDown(e: MouseEvent) {
  if (viewTab.value !== 'cover' || isDiscAnimating.value || e.button !== 0) return;
  if (performance.now() - discLastTouchEndAt < 500) return;
  beginDiscGesture('mouse', e.clientX, e.clientY);
  window.addEventListener('mousemove', onDiscWindowMouseMove);
  window.addEventListener('mouseup', onDiscWindowMouseUp);
}

function handlePrevTrack() {
  if (viewTab.value === 'cover' && player.currentTime <= 4) {
    triggerCarouselSwitch(1, true);
  } else {
    trackTransition.value = 'track-prev';
    player.playPrev();
  }
}

function handleNextTrack() {
  if (viewTab.value === 'cover') {
    triggerCarouselSwitch(-1, false);
  } else {
    trackTransition.value = 'track-next';
    player.playNext();
  }
}

function handleToggleFav() {
  if (!player.currentTrack) return;
  const willLike = !isFav.value;
  library.toggleFavorite(player.currentTrack);
  if (willLike) {
    heartPopping.value = true;
    setTimeout(() => {
      heartPopping.value = false;
    }, 480);
  }
}

// Swipe down on top bar / cover to dismiss full player
const dismissSwipe = useSwipeGesture({
  axis: 'y',
  threshold: 88,
  velocityThreshold: 0.45,
  maxOffset: 180,
  canSwipeNegative: () => false,
  canSwipePositive: () => true,
  disabled: () => viewTab.value === 'lyric' || isDiscDragging.value,
  onSwipePositive: () => {
    player.showFullPlayer = false;
  },
});

function handleCoverTap() {
  if (didDiscSwipe.value || dismissSwipe.didSwipe.value || isDiscAnimating.value) return;
  viewTab.value = 'lyric';
}

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getWordFillPercent(word: LyricWord): number {
  const curMs = smoothTimeMs.value || player.currentTime * 1000;
  if (curMs <= word.startMs) return 0;
  if (curMs >= word.startMs + word.durationMs) return 100;
  return ((curMs - word.startMs) / Math.max(1, word.durationMs)) * 100;
}

function getWordGradientStyle(word: LyricWord) {
  const pct = getWordFillPercent(word);
  if (pct <= 0) {
    return { color: 'rgba(255,255,255,0.42)' };
  }
  if (pct >= 100) {
    return { color: '#ffffff' };
  }
  // Soft feathered edge (8% glow transition) updated at 60fps for Apple-Music smoothness
  const edge = Math.min(100, pct + 8);
  return {
    backgroundImage: `linear-gradient(90deg, #ffffff ${pct.toFixed(1)}%, rgba(255,255,255,0.42) ${edge.toFixed(1)}%)`,
    WebkitBackgroundClip: 'text',
    backgroundClip: 'text',
    color: 'transparent',
  };
}

const smoothActiveLyricIndex = computed(() => {
  const list = player.lyrics;
  if (!list.length) return -1;
  const curMs = smoothTimeMs.value || player.currentTime * 1000;
  let idx = -1;
  for (let i = 0; i < list.length; i++) {
    if (curMs >= list[i].timeMs - 60) {
      idx = i;
    } else {
      break;
    }
  }
  return idx >= 0 ? idx : player.activeLyricIndex;
});

watch(
  () => [smoothActiveLyricIndex.value, viewTab.value, player.showFullPlayer],
  async () => {
    if (!player.showFullPlayer || viewTab.value !== 'lyric') return;
    await nextTick();
    const container = lyricContainerRef.value;
    if (!container) return;
    const activeEl = container.querySelector('[data-active-lyric="true"]') as HTMLElement | null;
    if (activeEl) {
      const targetScroll =
        activeEl.offsetTop - container.clientHeight * 0.38 + activeEl.clientHeight / 2;
      container.scrollTo({
        top: Math.max(0, targetScroll),
        behavior: 'smooth',
      });
    }
  },
);

function tickSpectrum() {
  if (player.showFullPlayer) {
    spectrumBars.value = audioEngine.getSpectrumFrame(44);
    smoothTimeMs.value = audioEngine.getPreciseCurrentTime() * 1000;
  }
  rafId = requestAnimationFrame(tickSpectrum);
}

watch(
  () => player.showFullPlayer,
  (open) => {
    if (open && rafId === null) {
      rafId = requestAnimationFrame(tickSpectrum);
    } else if (!open && rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  if (rafId !== null) cancelAnimationFrame(rafId);
  if (discAnimTimer) clearTimeout(discAnimTimer);
  if (discSwipeResetTimer) clearTimeout(discSwipeResetTimer);
  detachDiscListeners();
  stopDanmakuScheduler();
});

async function handleShare() {
  if (!player.currentTrack) return;
  const text = `正在用 EchoMusic 听 ${player.currentTrack.artist} 的《${player.currentTrack.title}》`;
  try {
    await Share.share({
      title: player.currentTrack.title,
      text,
    });
  } catch {
    try {
      await navigator.clipboard.writeText(text);
      player.showToast('已复制歌曲分享文案到剪贴板');
    } catch {
      player.showToast(text);
    }
  }
}

// Combine hot comments first, falling back to latest comments; filter concise single-line gems
const danmakuPool = computed(() => {
  const merged = [...player.hotComments, ...player.latestComments];
  const seen = new Set<string>();
  const clean: string[] = [];
  for (const c of merged) {
    const txt = (c.content || '').replace(/\s+/g, ' ').trim();
    if (!txt || txt.length < 2 || seen.has(txt)) continue;
    seen.add(txt);
    // Keep concise comments intact instead of ugly mid-sentence ellipsis; gently trim essays > 36 chars
    clean.push(txt.length > 36 ? txt.slice(0, 34).trimEnd() + '…' : txt);
    if (clean.length >= 24) break;
  }
  return clean;
});

// Collision-free constant-speed 2-lane danmaku scheduler
interface ActiveDanmaku {
  uid: number;
  text: string;
  lane: 0 | 1;
  durationSec: number;
  travelPx: number;
}

const danmakuContainerRef = ref<HTMLElement | null>(null);
const activeDanmakus = ref<ActiveDanmaku[]>([]);
let danmakuUid = 0;
let danmakuCursor = 0;
let danmakuTickTimer: ReturnType<typeof setInterval> | null = null;
const laneFreeAt = [0, 0];

function estimateTextWidthPx(text: string): number {
  let px = 26; // horizontal padding
  for (const ch of text) {
    px += /[\u0000-\u00ff]/.test(ch) ? 6.8 : 11.6;
  }
  return Math.ceil(px);
}

function stopDanmakuScheduler() {
  if (danmakuTickTimer) {
    clearInterval(danmakuTickTimer);
    danmakuTickTimer = null;
  }
}

function resetDanmakuStage() {
  activeDanmakus.value = [];
  danmakuCursor = 0;
  laneFreeAt[0] = 0;
  laneFreeAt[1] = 0;
}

function spawnNextDanmakuIfReady() {
  if (!player.showFullPlayer || !settings.showDanmaku || !player.isPlaying) return;
  const pool = danmakuPool.value;
  if (pool.length === 0) return;

  const now = performance.now();
  const stageW = danmakuContainerRef.value?.clientWidth || Math.min(window.innerWidth, 440);
  const SPEED_PX_PER_SEC = 54; // Constant speed guarantees zero rear-end collisions!
  const SAFE_GAP_PX = 56;

  // Pick a lane that is physically clear (stagger lane 1 slightly behind lane 0 on start)
  for (const lane of [0, 1] as const) {
    if (now < laneFreeAt[lane]) continue;
    // Prevent both lanes spawning on the exact same millisecond
    const otherLane = lane === 0 ? 1 : 0;
    if (lane === 1 && laneFreeAt[0] === 0) continue;

    const text = pool[danmakuCursor % pool.length];
    danmakuCursor++;

    const itemW = estimateTextWidthPx(text);
    const travelPx = -(stageW + itemW + 32);
    const durationSec = Math.abs(travelPx) / SPEED_PX_PER_SEC;

    // Lane is free only AFTER this item's tail clears the right edge + safe gap
    const tailClearMs = ((itemW + SAFE_GAP_PX) / SPEED_PX_PER_SEC) * 1000;
    laneFreeAt[lane] = now + tailClearMs;
    if (lane === 0 && laneFreeAt[otherLane] < now + 1800) {
      laneFreeAt[otherLane] = now + 1800;
    }

    const uid = ++danmakuUid;
    activeDanmakus.value.push({
      uid,
      text,
      lane,
      durationSec,
      travelPx,
    });

    // Cap DOM nodes cleanly
    if (activeDanmakus.value.length > 10) {
      activeDanmakus.value.shift();
    }
    break;
  }
}

function removeDanmaku(uid: number) {
  activeDanmakus.value = activeDanmakus.value.filter((d) => d.uid !== uid);
}

watch(
  () => [player.showFullPlayer, settings.showDanmaku, player.currentTrack?.id, danmakuPool.value.length] as const,
  ([open, show], oldVals) => {
    const trackChanged = oldVals && oldVals[2] !== player.currentTrack?.id;
    if (!open || !show) {
      stopDanmakuScheduler();
      resetDanmakuStage();
      return;
    }
    if (trackChanged) {
      resetDanmakuStage();
    }
    if (!danmakuTickTimer) {
      spawnNextDanmakuIfReady();
      danmakuTickTimer = setInterval(spawnNextDanmakuIfReady, 320);
    } else if (activeDanmakus.value.length === 0 && danmakuPool.value.length > 0) {
      spawnNextDanmakuIfReady();
    }
  },
  { immediate: true },
);

// Ensure comments are loaded when opening full player or toggling danmaku ON
watch(
  () => [player.showFullPlayer, settings.showDanmaku, player.currentTrack?.hash] as const,
  async ([open, show, hash]) => {
    if (!open || !show || !hash) return;
    if (player.hotComments.length > 0 || player.latestComments.length > 0) return;
    try {
      const res = await getSongComments(hash);
      if (player.currentTrack?.hash === hash) {
        player.hotComments = res.hot;
        player.latestComments = res.latest;
        player.commentTotal = res.total;
      }
    } catch {
      // ignore transient network errors
    }
  },
  { immediate: true },
);
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition duration-300 cubic-bezier(0.22, 1, 0.36, 1)"
      enter-from-class="translate-y-full opacity-60"
      enter-to-class="translate-y-0 opacity-100"
      leave-active-class="transition duration-220 ease-in"
      leave-from-class="translate-y-0 opacity-100"
      leave-to-class="translate-y-full opacity-0"
    >
      <div
        v-if="player.showFullPlayer && player.currentTrack"
        class="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#121A26] text-white select-none"
        :style="{
          paddingTop: 'var(--safe-top)',
          paddingBottom: 'var(--safe-bottom)',
          transform: dismissSwipe.offset.value > 0
            ? `translate3d(0, ${dismissSwipe.offset.value}px, 0) scale(${Math.max(0.94, 1 - dismissSwipe.offset.value / 1400)})`
            : undefined,
          borderRadius: dismissSwipe.offset.value > 8 ? '28px' : '0px',
          transition: dismissSwipe.isDragging.value
            ? 'none'
            : 'transform 0.32s cubic-bezier(0.22, 1, 0.36, 1), border-radius 0.25s ease',
        }"
        v-bind="dismissSwipe.handlers"
      >
        <!-- Atmospheric Blurred Cover Background -->
        <div class="pointer-events-none absolute inset-0 overflow-hidden">
          <img
            :src="player.currentTrack.cover || '/logo.png'"
            alt=""
            class="h-full w-full object-cover scale-150 blur-3xl opacity-40 transition-all duration-700"
          />
          <div class="absolute inset-0 bg-gradient-to-b from-[#0F1724]/70 via-[#111927]/80 to-[#0C121D]/95"></div>
        </div>

        <!-- Subtle Drag Handle Pill -->
        <div class="relative z-10 flex justify-center pt-2">
          <span class="h-1 w-9 rounded-full bg-white/25"></span>
        </div>

        <!-- Top Bar -->
        <div class="relative z-10 flex items-center justify-between px-4 py-2.5">
          <button
            type="button"
            class="h-9 w-9 rounded-full bg-white/10 flex items-center justify-center active:scale-90 transition"
            @click="player.showFullPlayer = false"
          >
            <ChevronDown class="h-5 w-5" />
          </button>

          <!-- Sliding Pill Segmented Control -->
          <div class="relative grid grid-cols-2 items-center rounded-full bg-white/10 p-1 backdrop-blur-md">
            <div
              class="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc(50%-4px)] rounded-full bg-white shadow-sm transition-transform duration-300"
              :style="{
                transform: viewTab === 'lyric' ? 'translate3d(100%, 0, 0)' : 'translate3d(0, 0, 0)',
                transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
              }"
            ></div>
            <button
              type="button"
              class="relative z-10 rounded-full px-4 py-1 text-xs font-semibold transition-colors duration-200"
              :class="viewTab === 'cover' ? 'text-slate-900' : 'text-white/75'"
              @click="viewTab = 'cover'"
            >
              封面
            </button>
            <button
              type="button"
              class="relative z-10 rounded-full px-4 py-1 text-xs font-semibold transition-colors duration-200"
              :class="viewTab === 'lyric' ? 'text-slate-900' : 'text-white/75'"
              @click="viewTab = 'lyric'"
            >
              歌词
            </button>
          </div>

          <button
            type="button"
            class="h-9 w-9 rounded-full bg-white/10 flex items-center justify-center active:scale-90 transition"
            title="分享"
            @click="handleShare"
          >
            <Share2 class="h-4 w-4" />
          </button>
        </div>

        <!-- Floating Hot Comment Danmaku (Overlay below top bar so it never shrinks the vinyl disc!) -->
        <div
          v-if="settings.showDanmaku && danmakuPool.length > 0"
          ref="danmakuContainerRef"
          class="danmaku-lane-mask absolute inset-x-0 z-20 h-12 overflow-hidden pointer-events-none select-none"
          style="top: calc(var(--safe-top) + 56px)"
        >
          <div
            v-for="item in activeDanmakus"
            :key="item.uid"
            class="danmaku-item absolute text-[11px] font-normal tracking-wide text-white/78 bg-white/[0.06] backdrop-blur-sm px-2.5 py-0.5 rounded-full"
            :style="{
              top: item.lane === 0 ? '2px' : '24px',
              animationDuration: `${item.durationSec.toFixed(2)}s`,
              animationPlayState: player.isPlaying ? 'running' : 'paused',
              '--danmaku-travel': `${item.travelPx}px`,
            }"
            @animationend="removeDanmaku(item.uid)"
          >
            {{ item.text }}
          </div>
        </div>

        <!-- Center Content Area -->
        <div class="relative z-10 flex-1 min-h-0 flex flex-col justify-center px-6 overflow-hidden">
          <Transition name="player-pane" mode="out-in">
            <!-- COVER VIEW (Dual-Disc Live Carousel with Gentle Shallow Arc) -->
            <div
              v-if="viewTab === 'cover'"
              key="cover"
              class="relative flex flex-col items-center justify-center space-y-4 pt-4 touch-pan-y"
            >
              <!-- Full-Bleed Dual-Disc Carousel Stage (overflow-x: clip avoids bottom shadow cutoff!) -->
              <div
                ref="discStageRef"
                class="relative -mx-6 w-[calc(100%+3rem)] h-[288px] sm:h-[308px] flex items-center select-none touch-pan-y shrink-0"
                style="overflow-x: clip; overflow-y: visible"
                @touchstart="onDiscTouchStart"
                @mousedown="onDiscMouseDown"
              >
                <!-- 3-Slot Track Rail (Prev | Current | Next) -->
                <div
                  class="relative w-full h-full flex items-center"
                  :style="{
                    transform: `translate3d(${dragPx}px, 0, 0)`,
                    transition: isDiscDragging
                      ? 'none'
                      : isDiscAnimating
                        ? 'transform 0.38s cubic-bezier(0.22, 1, 0.36, 1)'
                        : 'none',
                    willChange: isDiscDragging || isDiscAnimating ? 'transform' : 'auto',
                  }"
                >
                  <div
                    v-for="slot in carouselItems"
                    :key="slot.key"
                    class="absolute inset-0 flex items-center justify-center"
                    :style="{
                      transform: `translate3d(${slot.offsetIndex * 100}%, 0, 0)`,
                    }"
                  >
                    <div
                      class="relative w-68 sm:w-72 aspect-square flex items-center justify-center cursor-pointer"
                      :style="getDiscSlotStyle(slot.offsetIndex)"
                      @click="slot.offsetIndex === 0 && handleCoverTap()"
                    >
                      <!-- Soft Ambient Outer Halo Ring -->
                      <div
                        class="pointer-events-none absolute -inset-2 rounded-full bg-white/[0.06] ring-1 ring-white/10 shadow-[0_20px_54px_rgba(0,0,0,0.62)]"
                      ></div>

                      <!-- Spinning Vinyl Platter (only center active disc rotates; pauses in place) -->
                      <div
                        class="animate-vinyl relative h-full w-full rounded-full flex items-center justify-center overflow-hidden bg-[#0b0c10] ring-1 ring-white/15 shadow-2xl"
                        :style="{
                          animationDuration: '22s',
                          animationPlayState:
                            slot.offsetIndex === 0 && player.isPlaying && !isDiscDragging && !isDiscAnimating
                              ? 'running'
                              : 'paused',
                          backgroundImage:
                            'repeating-radial-gradient(circle at center, rgba(255,255,255,0.045) 0px, rgba(255,255,255,0.045) 1px, transparent 2px, transparent 5px)',
                        }"
                      >
                        <!-- Subtle Diagonal Specular Sheen on Vinyl Grooves -->
                        <div
                          class="pointer-events-none absolute inset-0 rounded-full"
                          style="
                            background: linear-gradient(
                              135deg,
                              rgba(255, 255, 255, 0.14) 0%,
                              rgba(255, 255, 255, 0.02) 32%,
                              transparent 50%,
                              rgba(255, 255, 255, 0.08) 82%,
                              rgba(255, 255, 255, 0.02) 100%
                            );
                          "
                        ></div>

                        <!-- Circular Album Artwork Center Label -->
                        <div
                          class="relative h-[68%] w-[68%] rounded-full overflow-hidden ring-[3px] ring-[#14161d] shadow-[0_0_0_1px_rgba(255,255,255,0.14)]"
                        >
                          <img
                            :src="slot.track?.cover || '/logo.png'"
                            :alt="slot.track?.title || 'cover'"
                            class="h-full w-full object-cover"
                            @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
                          />
                          <!-- Delicate Center Spindle Hole -->
                          <div
                            class="pointer-events-none absolute inset-0 flex items-center justify-center"
                          >
                            <div
                              class="h-6 w-6 rounded-full bg-[#0c0e14]/85 ring-2 ring-white/25 backdrop-blur-xs flex items-center justify-center shadow-inner"
                            >
                              <div class="h-1.5 w-1.5 rounded-full bg-white/35"></div>
                            </div>
                          </div>
                        </div>
                      </div>
                    </div>
                  </div>
                </div>
              </div>

              <Transition :name="trackTransition" mode="out-in">
                <div
                  :key="player.currentTrack.id || player.currentTrack.hash"
                  class="w-full text-center space-y-1.5"
                >
                  <h2 class="text-lg sm:text-xl font-extrabold tracking-tight truncate">
                    {{ player.currentTrack.title }}
                  </h2>
                  <p class="text-xs sm:text-sm text-white/70 truncate">
                    <button
                      type="button"
                      class="hover:underline hover:text-white active:opacity-75 transition"
                      @click="
                        player.openArtist(
                          player.currentTrack.artist.split(/\s*(?:\/|、|&|,|，)\s*/)[0] ||
                            player.currentTrack.artist,
                        )
                      "
                    >
                      {{ player.currentTrack.artist }}
                    </button>
                    <span v-if="player.currentTrack.album"> · {{ player.currentTrack.album }}</span>
                  </p>

                  <!-- Interactive Quality, Danmaku & Subtle FM Pills -->
                  <div class="pt-0.5 flex items-center justify-center gap-2 flex-wrap">
                    <span
                      v-if="player.isPersonalFm"
                      class="inline-flex items-center gap-1 rounded-md px-2 py-0.5 text-[10px] font-medium bg-white/8 text-white/60 border border-white/10"
                    >
                      <Radio class="h-2.5 w-2.5" />
                      FM
                    </span>
                    <button
                      type="button"
                      class="rounded-md px-2 py-0.5 text-[11px] font-bold bg-sky-400/20 text-sky-200 border border-sky-300/30 active:scale-95 transition"
                      @click="player.openQualitySelector()"
                    >
                      {{ player.activeQualityLabel }} · {{ player.activeQualityBadge }} ▾
                    </button>
                    <button
                      type="button"
                      class="rounded-md px-2 py-0.5 text-[11px] font-bold border transition"
                      :class="
                        settings.showDanmaku
                          ? 'bg-emerald-400/20 text-emerald-300 border-emerald-300/30'
                          : 'bg-white/10 text-white/50 border-white/10'
                      "
                      @click="settings.showDanmaku = !settings.showDanmaku"
                    >
                      弹幕 {{ settings.showDanmaku ? 'ON' : 'OFF' }}
                    </button>
                  </div>

                  <p
                    v-if="smoothActiveLyricIndex >= 0 && player.lyrics[smoothActiveLyricIndex]"
                    class="pt-1 text-xs sm:text-sm text-white/80 font-medium truncate cursor-pointer"
                    @click="viewTab = 'lyric'"
                  >
                    {{ player.lyrics[smoothActiveLyricIndex].text }}
                  </p>
                </div>
              </Transition>
            </div>

            <!-- AMLL WORD-BY-WORD LYRICS VIEW -->
            <div
              v-else
              key="lyric"
              ref="lyricContainerRef"
              class="h-full overflow-y-auto no-scrollbar py-24 space-y-5"
            >
            <div
              v-for="(line, idx) in player.lyrics"
              :key="idx + '-' + line.timeMs"
              :data-active-lyric="idx === smoothActiveLyricIndex"
              class="amll-line cursor-pointer pr-4"
              :class="
                idx === smoothActiveLyricIndex
                  ? 'amll-line-active'
                  : Math.abs(idx - smoothActiveLyricIndex) === 1
                    ? 'amll-line-near'
                    : 'amll-line-inactive'
              "
              @click="player.seekTo(line.timeMs / 1000)"
            >
              <div
                v-if="idx === smoothActiveLyricIndex && line.words && line.words.length > 0"
                class="text-[22px] font-bold leading-snug tracking-tight"
              >
                <span
                  v-for="(w, wIdx) in line.words"
                  :key="wIdx"
                  class="inline"
                  :style="getWordGradientStyle(w)"
                >
                  {{ w.text }}
                </span>
              </div>
              <div
                v-else
                class="text-[22px] font-bold leading-snug tracking-tight"
                :class="idx === smoothActiveLyricIndex ? 'text-white' : 'text-white/90'"
              >
                {{ line.text }}
              </div>

              <p
                v-if="settings.showTranslation && line.translation"
                class="mt-1 text-sm text-white/65 font-medium"
              >
                {{ line.translation }}
              </p>
            </div>
          </div>
          </Transition>
        </div>

        <!-- Bottom Bar -->
        <div class="relative z-10 px-6 pb-3.5 pt-1 space-y-2">
          <!-- Center-Out Symmetric Audio FFT Visualizer Bars (60fps GPU scaleY) -->
          <div class="flex items-end justify-between h-6 gap-[3px] px-1">
            <span
              v-for="(val, idx) in spectrumBars"
              :key="idx"
              class="flex-1 h-full rounded-full origin-bottom bg-gradient-to-t from-white/40 to-white/90"
              :style="{
                transform: `scaleY(${Math.max(0.08, val).toFixed(3)})`,
                opacity: (0.45 + val * 0.55).toFixed(2),
                willChange: 'transform',
              }"
            ></span>
          </div>

          <!-- Action Row: Favorite / Comments / Sound Quality Selector (matching desktop screenshot [HR] badge!) / Speed -->
          <div class="flex items-center justify-between px-1">
            <button
              type="button"
              class="relative p-2 rounded-full transition active:scale-90"
              :class="isFav ? 'text-rose-400' : 'text-white/75'"
              @click="handleToggleFav"
            >
              <span v-if="heartPopping" class="heart-burst-ring"></span>
              <Heart
                class="h-5 w-5"
                :class="{ 'animate-heart-pop': heartPopping }"
                :fill="isFav ? 'currentColor' : 'none'"
              />
            </button>

            <button
              type="button"
              class="relative p-2 rounded-full text-white/75 active:scale-90 transition"
              title="歌曲评论"
              @click="player.showCommentsSheet = true"
            >
              <MessageSquareText class="h-5 w-5" />
              <span
                v-if="player.commentTotal > 0"
                class="absolute -top-0.5 -right-2 rounded-full bg-white/15 px-1.5 text-[9px] font-bold"
              >
                {{ player.commentTotal > 99 ? '99+' : player.commentTotal }}
              </span>
            </button>

            <!-- Sound Quality Button (Waveform + [SD/HQ/SQ/HR] Superscript Badge matching screenshot!) -->
            <button
              type="button"
              class="relative p-2 rounded-full text-white/85 active:scale-90 transition"
              title="音质选择"
              @click="player.openQualitySelector()"
            >
              <AudioWaveform class="h-5 w-5" />
              <span
                class="absolute -top-0.5 -right-2.5 rounded px-1 py-0.2 text-[9px] font-extrabold leading-tight bg-amber-400/25 text-amber-200 border border-amber-300/30"
              >
                {{ player.activeQualityBadge }}
              </span>
            </button>

            <!-- Download Track Button (MP3 / OGG / FLAC / Hi-Res) -->
            <button
              type="button"
              class="p-2 rounded-full text-white/75 active:scale-90 transition"
              title="下载歌曲（可选格式）"
              @click="player.openDownload(player.currentTrack)"
            >
              <Download class="h-5 w-5" />
            </button>

            <button
              type="button"
              class="rounded-full bg-white/10 px-2.5 py-1 text-xs font-bold text-white/80 active:scale-95"
              @click="
                player.setRate(
                  player.playbackRate === 1
                    ? 1.25
                    : player.playbackRate === 1.25
                      ? 1.5
                      : player.playbackRate === 1.5
                        ? 0.85
                        : 1,
                )
              "
            >
              {{ player.playbackRate }}x
            </button>
          </div>

          <!-- Seek Slider -->
          <div class="space-y-1">
            <input
              type="range"
              min="0"
              :max="Math.max(player.duration, 1)"
              step="0.5"
              :value="player.currentTime"
              class="echo-slider w-full"
              :style="{
                background: `linear-gradient(to right, #ffffff ${
                  player.duration ? (player.currentTime / player.duration) * 100 : 0
                }%, rgba(255,255,255,0.2) 0%)`,
                height: '4px',
                borderRadius: '999px',
              }"
              @input="(e) => player.seekTo(Number((e.target as HTMLInputElement).value))"
            />
            <div class="flex justify-between text-[11px] font-mono text-white/55">
              <span>{{ formatTime(player.currentTime) }}</span>
              <span>{{ formatTime(player.duration) }}</span>
            </div>
          </div>

          <!-- Transport Controls -->
          <div class="flex items-center justify-between pt-1">
            <button
              type="button"
              class="p-2.5 rounded-full text-white/75 active:scale-90 transition"
              @click="player.cyclePlayMode()"
            >
              <Repeat1 v-if="player.playMode === 'single'" class="h-5 w-5 text-amber-300" />
              <Shuffle v-else-if="player.playMode === 'shuffle'" class="h-5 w-5 text-amber-300" />
              <ListOrdered v-else-if="player.playMode === 'sequence'" class="h-5 w-5" />
              <Repeat v-else class="h-5 w-5" />
            </button>

            <button
              type="button"
              class="p-3 rounded-full text-white active:scale-90 transition"
              @click="handlePrevTrack"
            >
              <SkipBack class="h-6 w-6 fill-current" />
            </button>

            <button
              type="button"
              class="h-16 w-16 rounded-full bg-white text-slate-900 flex items-center justify-center shadow-xl active:scale-90 transition-transform duration-200"
              @click="player.togglePlay()"
            >
              <Loader2 v-if="player.isLoading" class="h-7 w-7 animate-spin" />
              <Pause v-else-if="player.isPlaying" class="h-7 w-7 fill-current" />
              <Play v-else class="h-7 w-7 fill-current ml-1" />
            </button>

            <button
              type="button"
              class="p-3 rounded-full text-white active:scale-90 transition"
              @click="handleNextTrack"
            >
              <SkipForward class="h-6 w-6 fill-current" />
            </button>

            <button
              type="button"
              class="p-2.5 rounded-full text-white/75 active:scale-90 transition"
              @click="player.showQueueSheet = true"
            >
              <ListMusic class="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
