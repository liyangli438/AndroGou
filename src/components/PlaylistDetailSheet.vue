<script setup lang="ts">
import { Play, X, Loader2 } from 'lucide-vue-next';
import SongRowCard from '@/components/SongRowCard.vue';
import MiniPlayerBar from '@/components/MiniPlayerBar.vue';
import { usePlayerStore } from '@/stores/player';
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

function playAll() {
  if (props.tracks.length > 0) {
    player.playTrack(props.tracks[0], props.tracks);
  }
}

function playSingle(track: Track) {
  player.playTrack(track, props.tracks);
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
          style="padding-top: var(--safe-top)"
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
              <div class="mt-3 flex items-center gap-2">
                <button
                  type="button"
                  :disabled="tracks.length === 0"
                  class="inline-flex items-center gap-1.5 rounded-full px-4 py-1.5 text-xs font-semibold text-white echo-accent-bg shadow-sm disabled:opacity-40 active:scale-95 transition"
                  @click="playAll"
                >
                  <Play class="h-3.5 w-3.5 fill-current" />
                  播放全部 ({{ tracks.length }})
                </button>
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
              v-else-if="tracks.length === 0"
              class="py-16 text-center text-sm echo-muted"
            >
              暂无曲目数据
            </div>
            <SongRowCard
              v-else
              v-for="(t, idx) in tracks"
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
