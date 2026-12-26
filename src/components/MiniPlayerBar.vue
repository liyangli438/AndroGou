<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Play, Pause, SkipBack, SkipForward, ListMusic, Loader2, Heart } from 'lucide-vue-next';
import { audioEngine } from '@/services/audioEngine';
import { usePlayerStore } from '@/stores/player';
import { useLibraryStore } from '@/stores/library';
import { useSwipeGesture } from '@/composables/useSwipeGesture';

const player = usePlayerStore();
const library = useLibraryStore();

const trackTransition = ref<'track-next' | 'track-prev'>('track-next');
const heartPopping = ref(false);
const miniBars = ref<number[]>(new Array(18).fill(0.06));
let miniRafId: number | null = null;

// Build a smooth, organic SVG wave path from real-time FFT values
const miniWaveFillPath = computed(() => {
  const vals = miniBars.value;
  const n = vals.length;
  if (n < 2) return '';
  const w = 320;
  const h = 24;
  const step = w / (n - 1);
  const pts = vals.map((v, i) => {
    // Taper gently to zero at both left and right edges for seamless blending
    const edge = Math.sin((i / (n - 1)) * Math.PI);
    const amp = Math.max(0.04, v) * edge;
    return { x: i * step, y: h - 2 - amp * (h - 5) };
  });

  let d = `M 0 ${h} L ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const mx = ((pts[i].x + pts[i + 1].x) / 2).toFixed(1);
    const my = ((pts[i].y + pts[i + 1].y) / 2).toFixed(1);
    d += ` Q ${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)} ${mx} ${my}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)} L ${w} ${h} Z`;
  return d;
});

const miniWaveStrokePath = computed(() => {
  const vals = miniBars.value;
  const n = vals.length;
  if (n < 2) return '';
  const w = 320;
  const h = 24;
  const step = w / (n - 1);
  const pts = vals.map((v, i) => {
    const edge = Math.sin((i / (n - 1)) * Math.PI);
    const amp = Math.max(0.04, v) * edge;
    return { x: i * step, y: h - 2 - amp * (h - 5) };
  });

  let d = `M ${pts[0].x.toFixed(1)} ${pts[0].y.toFixed(1)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const mx = ((pts[i].x + pts[i + 1].x) / 2).toFixed(1);
    const my = ((pts[i].y + pts[i + 1].y) / 2).toFixed(1);
    d += ` Q ${pts[i].x.toFixed(1)} ${pts[i].y.toFixed(1)} ${mx} ${my}`;
  }
  const last = pts[pts.length - 1];
  d += ` L ${last.x.toFixed(1)} ${last.y.toFixed(1)}`;
  return d;
});

function tickMiniSpectrum() {
  if (player.currentTrack && !player.showFullPlayer) {
    miniBars.value = audioEngine.getSpectrumFrame(18);
  }
  if (player.isPlaying && !player.showFullPlayer) {
    miniRafId = requestAnimationFrame(tickMiniSpectrum);
  } else {
    miniRafId = null;
  }
}

watch(
  () => [player.isPlaying, player.showFullPlayer, !!player.currentTrack],
  ([playing, fullOpen, hasTrack]) => {
    if (playing && !fullOpen && hasTrack) {
      if (miniRafId === null) {
        miniRafId = requestAnimationFrame(tickMiniSpectrum);
      }
    } else {
      if (miniRafId !== null) {
        cancelAnimationFrame(miniRafId);
        miniRafId = null;
      }
      if (!playing) {
        miniBars.value = new Array(18).fill(0.06);
      }
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  if (miniRafId !== null) cancelAnimationFrame(miniRafId);
});

const progressPct = computed(() => {
  if (!player.duration || player.duration <= 0) return 0;
  return Math.min(100, (player.currentTime / player.duration) * 100);
});

const isFav = computed(() => library.isFavorite(player.currentTrack));

const primaryArtist = computed(() => {
  const raw = player.currentTrack?.artist || '';
  return raw.split(/\s*(?:\/|、|&|,|，)\s*/)[0]?.trim() || raw;
});

function handlePrev() {
  trackTransition.value = 'track-prev';
  player.playPrev();
}

function handleNext() {
  trackTransition.value = 'track-next';
  player.playNext();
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

const barSwipe = useSwipeGesture({
  axis: 'x',
  threshold: 36,
  velocityThreshold: 0.22,
  maxOffset: 84,
  ignoreSelector: 'input, textarea, select, [data-mini-no-swipe]',
  onSwipeNegative: () => handleNext(),
  onSwipePositive: () => handlePrev(),
});

function handleOpenFull() {
  if (barSwipe.didSwipe.value) return;
  player.showFullPlayer = true;
}
</script>

<template>
  <div
    v-if="player.currentTrack"
    class="relative mx-4 mb-2 rounded-[20px] echo-glass overflow-hidden cursor-pointer select-none touch-pan-y echo-pressable"
    v-bind="barSwipe.handlers"
    @click="handleOpenFull"
  >
    <!-- Ultra-thin Progress Hairline -->
    <div class="h-[1.5px] w-full bg-black/[0.05] dark:bg-white/[0.07]">
      <div
        class="h-full transition-all duration-200"
        :style="{ width: `${progressPct}%`, backgroundColor: 'var(--accent)' }"
      ></div>
    </div>

    <!-- Subtle Feathered SVG Audio Wave blended softly into Bottom Edge -->
    <svg
      v-if="player.isPlaying"
      viewBox="0 0 320 24"
      preserveAspectRatio="none"
      class="pointer-events-none absolute inset-x-0 bottom-0 w-full h-4 opacity-90"
      aria-hidden="true"
    >
      <defs>
        <linearGradient id="miniWaveGrad" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stop-color="var(--accent)" stop-opacity="0.16" />
          <stop offset="100%" stop-color="var(--accent)" stop-opacity="0.02" />
        </linearGradient>
      </defs>
      <path :d="miniWaveFillPath" fill="url(#miniWaveGrad)" />
      <path
        :d="miniWaveStrokePath"
        fill="none"
        stroke="var(--accent)"
        stroke-opacity="0.24"
        stroke-width="1"
        stroke-linecap="round"
      />
    </svg>

    <div
      class="relative z-10 flex items-center gap-3 px-3 py-2"
      :style="{
        transform: barSwipe.offset.value
          ? `translate3d(${barSwipe.offset.value * 0.55}px, 0, 0)`
          : undefined,
        opacity: barSwipe.offset.value
          ? Math.max(0.42, 1 - Math.abs(barSwipe.offset.value) / 140)
          : 1,
        transition: barSwipe.isDragging.value
          ? 'none'
          : 'transform 0.3s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.25s ease',
      }"
    >
      <Transition :name="trackTransition" mode="out-in">
        <div
          :key="player.currentTrack.id || player.currentTrack.hash"
          class="flex items-center gap-3 min-w-0 flex-1"
        >
          <div class="relative h-10 w-10 shrink-0">
            <img
              :src="player.currentTrack.cover || '/logo.png'"
              :alt="player.currentTrack.title"
              class="h-10 w-10 rounded-[10px] object-cover ring-1 ring-black/[0.06] dark:ring-white/[0.08] transition-transform duration-300"
              :class="player.isPlaying ? 'scale-100' : 'scale-[0.96] opacity-90'"
              @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
            />
            <span
              v-if="player.isPlaying"
              class="absolute -bottom-0.5 -right-0.5 h-3.5 w-3.5 rounded-full echo-ink-btn flex items-center justify-center shadow-sm"
            >
              <span class="h-1.5 w-1.5 rounded-full bg-emerald-400 animate-pulse"></span>
            </span>
          </div>

          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5 min-w-0">
              <span class="truncate text-[13px] font-semibold echo-text tracking-tight">
                {{ player.currentTrack.title }}
              </span>
              <button
                v-if="primaryArtist"
                type="button"
                data-mini-no-swipe
                class="truncate max-w-[38%] text-[11px] echo-muted hover:echo-text shrink transition"
                title="查看歌手主页"
                @click.stop="player.openArtist(primaryArtist)"
              >
                {{ player.currentTrack.artist }}
              </button>
              <button
                type="button"
                data-mini-no-swipe
                class="rounded px-1 py-0.5 text-[9px] font-semibold echo-tonal echo-subtext shrink-0 leading-none"
                title="切换音质"
                @click.stop="player.openQualitySelector()"
              >
                {{ player.activeQualityBadge }}
              </button>
              <span
                v-if="player.isPersonalFm"
                class="rounded px-1 py-0.5 text-[9px] font-semibold echo-accent-soft echo-accent-text shrink-0 leading-none"
              >
                FM
              </span>
            </div>
            <p class="mt-0.5 truncate text-[11px] echo-muted">
              {{
                player.activeLyricIndex >= 0 && player.lyrics[player.activeLyricIndex]
                  ? player.lyrics[player.activeLyricIndex].text
                  : player.currentTrack.artist
              }}
            </p>
          </div>
        </div>
      </Transition>

      <div class="flex items-center gap-0.5 shrink-0" data-mini-no-swipe @click.stop>
        <button
          type="button"
          class="relative p-1.5 rounded-full transition active:scale-90"
          :class="isFav ? 'text-rose-500' : 'echo-subtext'"
          title="我最喜爱"
          @click="handleToggleFav"
        >
          <span v-if="heartPopping" class="heart-burst-ring"></span>
          <Heart
            class="h-[15px] w-[15px]"
            :class="{ 'animate-heart-pop': heartPopping }"
            :stroke-width="1.8"
            :fill="isFav ? 'currentColor' : 'none'"
          />
        </button>

        <button
          type="button"
          class="p-1.5 rounded-full echo-subtext active:scale-90 transition"
          title="上一首"
          @click="handlePrev"
        >
          <SkipBack class="h-[15px] w-[15px]" :stroke-width="1.8" />
        </button>

        <button
          type="button"
          class="h-8 w-8 rounded-full echo-ink-btn flex items-center justify-center active:scale-90 transition mx-0.5"
          title="播放/暂停"
          @click="player.togglePlay()"
        >
          <Loader2 v-if="player.isLoading" class="h-3.5 w-3.5 animate-spin" />
          <Pause v-else-if="player.isPlaying" class="h-3.5 w-3.5 fill-current" />
          <Play v-else class="h-3.5 w-3.5 fill-current ml-0.5" />
        </button>

        <button
          type="button"
          class="p-1.5 rounded-full echo-subtext active:scale-90 transition"
          title="下一首"
          @click="handleNext"
        >
          <SkipForward class="h-[15px] w-[15px]" :stroke-width="1.8" />
        </button>

        <button
          type="button"
          class="p-1.5 rounded-full echo-subtext active:scale-90 transition"
          title="播放队列"
          @click="player.showQueueSheet = true"
        >
          <ListMusic class="h-[15px] w-[15px]" :stroke-width="1.8" />
        </button>
      </div>
    </div>
  </div>
</template>
