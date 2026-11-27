<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { Play, X, Loader2, ArrowUpDown, ArrowUpNarrowWide, ArrowDownWideNarrow } from 'lucide-vue-next';
import SongRowCard from '@/components/SongRowCard.vue';
import MiniPlayerBar from '@/components/MiniPlayerBar.vue';
import { usePlayerStore } from '@/stores/player';
import { registerBackHandler } from '@/utils/backHandler';
import {
  TRACK_SORT_OPTIONS,
  loadSavedSortPref,
  saveSortPref,
  sortTracks,
  type TrackSortKey,
  type TrackSortOrder,
} from '@/utils/trackSort';
import type { Track } from '@/types/music';

const props = defineProps<{
  open: boolean;
  title: string;
  subtitle?: string;
  cover?: string;
  tracks: Track[];
  loading?: boolean;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

const player = usePlayerStore();
const sortKey = ref<TrackSortKey>('default');
const sortOrder = ref<TrackSortOrder>('asc');

const sortScope = computed(() => `playlist:${props.title || 'default'}`);

watch(
  [() => props.open, sortScope],
  ([isOpen, scope]) => {
    if (isOpen) {
      const saved = loadSavedSortPref(scope);
      sortKey.value = saved.key;
      sortOrder.value = saved.order;
    }
  },
  { immediate: true },
);

watch([sortKey, sortOrder], ([k, o]) => {
  if (props.open) {
    saveSortPref(sortScope.value, k, o);
  }
});

const sortedTracks = computed(() => sortTracks(props.tracks, sortKey.value, sortOrder.value));

function toggleSortOrder() {
  sortOrder.value = sortOrder.value === 'asc' ? 'desc' : 'asc';
}

function playAll() {
  if (sortedTracks.value.length > 0) {
    player.playTrack(sortedTracks.value[0], sortedTracks.value);
  }
}

function playSingle(track: Track) {
  player.playTrack(track, sortedTracks.value);
}

// Register into global LIFO back stack so Android system back / edge-swipe closes this sheet
let unregisterBack: (() => void) | null = null;
watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      if (!unregisterBack) {
        unregisterBack = registerBackHandler(() => {
          emit('close');
          return true;
        });
      }
    } else if (unregisterBack) {
      unregisterBack();
      unregisterBack = null;
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  unregisterBack?.();
  unregisterBack = null;
});

// Interactive in-page left-edge swipe-right gesture to dismiss the sheet
const swipeOffsetX = ref(0);
const isSwiping = ref(false);
let touchStartX = 0;
let touchStartY = 0;
let touchStartTime = 0;
let swipeTracking = false;

function onTouchStart(e: TouchEvent) {
  if (e.touches.length !== 1) return;
  const touch = e.touches[0];
  if (touch.clientX <= 72) {
    touchStartX = touch.clientX;
    touchStartY = touch.clientY;
    touchStartTime = Date.now();
    swipeTracking = true;
    isSwiping.value = false;
    swipeOffsetX.value = 0;
  } else {
    swipeTracking = false;
  }
}

function onTouchMove(e: TouchEvent) {
  if (!swipeTracking || e.touches.length !== 1) return;
  const touch = e.touches[0];
  const dx = touch.clientX - touchStartX;
  const dy = touch.clientY - touchStartY;

  if (!isSwiping.value) {
    if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) {
      // Vertical scroll dominates; cancel horizontal swipe
      swipeTracking = false;
      return;
    }
    if (dx > 14 && dx > Math.abs(dy) * 1.4) {
      isSwiping.value = true;
    }
  }

  if (isSwiping.value) {
    swipeOffsetX.value = Math.max(0, dx);
  }
}

function onTouchEnd() {
  if (!swipeTracking) return;
  const elapsed = Math.max(Date.now() - touchStartTime, 1);
  const velocity = swipeOffsetX.value / elapsed; // px/ms
  const shouldClose = isSwiping.value && (swipeOffsetX.value >= 90 || (swipeOffsetX.value >= 48 && velocity > 0.35));

  swipeTracking = false;
  isSwiping.value = false;
  swipeOffsetX.value = 0;

  if (shouldClose) {
    emit('close');
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition duration-250 ease-out"
      enter-from-class="translate-y-full opacity-0"
      enter-to-class="translate-y-0 opacity-100"
      leave-active-class="transition duration-200 ease-in"
      leave-from-class="translate-y-0 opacity-100"
      leave-to-class="translate-y-full opacity-0"
    >
      <div
        v-if="open"
        class="fixed inset-0 z-40 flex justify-center echo-bg"
      >
        <div
          class="relative flex flex-col h-full w-full max-w-[480px] echo-bg sm:border-x sm:border-black/5 dark:sm:border-white/5"
          :class="isSwiping ? '' : 'transition-transform duration-200 ease-out'"
          :style="{
            paddingTop: 'var(--safe-top)',
            transform: swipeOffsetX > 0 ? `translateX(${swipeOffsetX}px)` : undefined,
          }"
          @touchstart.passive="onTouchStart"
          @touchmove.passive="onTouchMove"
          @touchend.passive="onTouchEnd"
          @touchcancel.passive="onTouchEnd"
        >
          <!-- Header Bar -->
          <div class="flex items-center justify-between px-4 py-3 border-b border-black/5 dark:border-white/5 shrink-0">
            <span class="text-sm font-semibold echo-subtext truncate max-w-[80%]">{{ title }}</span>
            <button
              type="button"
              class="h-8 w-8 rounded-full echo-card flex items-center justify-center echo-text active:scale-90 transition"
              @click="emit('close')"
            >
              <X class="h-4 w-4" />
            </button>
          </div>

          <!-- Hero Card -->
          <div class="px-4 py-4 flex items-center gap-4 echo-surface shrink-0">
            <img
              :src="cover || tracks[0]?.cover || '/logo.png'"
              class="h-24 w-24 rounded-2xl object-cover shadow-md shrink-0"
              alt="cover"
              @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
            />
            <div class="min-w-0 flex-1">
              <h2 class="text-lg font-bold echo-text line-clamp-2">{{ title }}</h2>
              <p v-if="subtitle" class="mt-1 text-xs echo-subtext line-clamp-2">{{ subtitle }}</p>
              <div class="mt-3 flex items-center gap-2 flex-wrap">
                <button
                  type="button"
                  :disabled="sortedTracks.length === 0"
                  class="inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold text-white echo-accent-bg shadow-sm disabled:opacity-40 active:scale-95 transition"
                  @click="playAll"
                >
                  <Play class="h-3.5 w-3.5 fill-current" />
                  播放全部 ({{ sortedTracks.length }})
                </button>

                <!-- Track Sort Selector + Asc/Desc Toggle -->
                <div
                  v-if="tracks.length > 1"
                  class="inline-flex items-center gap-1 rounded-full echo-card px-2.5 py-1 text-xs echo-subtext"
                >
                  <ArrowUpDown class="h-3 w-3 shrink-0 echo-accent-text" />
                  <select
                    v-model="sortKey"
                    aria-label="曲目排序规则"
                    class="bg-transparent text-xs font-medium echo-text outline-none cursor-pointer pr-0.5"
                  >
                    <option
                      v-for="opt in TRACK_SORT_OPTIONS"
                      :key="opt.key"
                      :value="opt.key"
                      class="text-black"
                    >
                      {{ opt.label }}
                    </option>
                  </select>
                  <span class="opacity-30">|</span>
                  <button
                    type="button"
                    class="inline-flex items-center gap-0.5 text-xs font-semibold echo-accent-text active:scale-90 transition"
                    :title="sortOrder === 'asc' ? '当前正序，点击切换倒序' : '当前倒序，点击切换正序'"
                    @click="toggleSortOrder"
                  >
                    <ArrowUpNarrowWide v-if="sortOrder === 'asc'" class="h-3.5 w-3.5" />
                    <ArrowDownWideNarrow v-else class="h-3.5 w-3.5" />
                    <span>{{ sortOrder === 'asc' ? '正序' : '倒序' }}</span>
                  </button>
                </div>
              </div>
            </div>
          </div>

          <!-- Track List -->
          <div class="flex-1 overflow-y-auto px-4 py-3 space-y-2 pb-6">
            <div v-if="loading" class="flex flex-col items-center justify-center py-16 echo-subtext">
              <Loader2 class="h-7 w-7 animate-spin echo-accent-text" />
              <span class="mt-2 text-xs">正在同步曲目列表...</span>
            </div>
            <div
              v-else-if="sortedTracks.length === 0"
              class="py-16 text-center text-sm echo-muted"
            >
              暂无曲目数据
            </div>
            <SongRowCard
              v-else
              v-for="(t, idx) in sortedTracks"
              :key="t.id + '-' + idx"
              :track="t"
              :index="idx"
              @play="playSingle"
            />
          </div>

          <!-- Persistent Floating Mini Player Bar inside Playlist / Daily Recommend / Favorites -->
          <div
            v-if="player.currentTrack"
            class="shrink-0 pt-1.5 border-t border-black/5 dark:border-white/5 echo-bg"
            style="padding-bottom: calc(0.25rem + var(--safe-bottom))"
          >
            <MiniPlayerBar />
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
