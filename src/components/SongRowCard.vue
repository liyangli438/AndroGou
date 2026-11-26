<script setup lang="ts">
import { computed } from 'vue';
import { Download, FolderPlus, Heart, ListPlus } from 'lucide-vue-next';
import { usePlayerStore } from '@/stores/player';
import { useLibraryStore } from '@/stores/library';
import type { Track } from '@/types/music';

const props = defineProps<{
  track: Track;
  index?: number;
  compact?: boolean;
}>();

const emit = defineEmits<{
  (e: 'play', track: Track): void;
}>();

const player = usePlayerStore();
const library = useLibraryStore();

const isCurrent = computed(
  () =>
    player.currentTrack &&
    (player.currentTrack.hash || player.currentTrack.id) === (props.track.hash || props.track.id),
);

const isFav = computed(() => library.isFavorite(props.track));

const artistNames = computed(() =>
  props.track.artist
    .split(/\s*(?:\/|、|&|,|，)\s*/)
    .map((s) => s.trim())
    .filter(Boolean),
);

function handleQueueAdd() {
  if (!player.queue.some((t) => (t.hash || t.id) === (props.track.hash || props.track.id))) {
    player.queue.push(props.track);
    player.showToast(`已加入播放队列：${props.track.title}`);
  } else {
    player.showToast('已在当前播放队列中');
  }
}
</script>

<template>
  <div
    class="group flex items-center gap-3 rounded-2xl p-2.5 transition-all active:scale-[0.985] cursor-pointer"
    :class="isCurrent ? 'echo-accent-soft' : 'echo-card hover:opacity-95'"
    @click="emit('play', track)"
  >
    <div v-if="typeof index === 'number'" class="w-5 text-center text-xs font-semibold echo-muted">
      <span v-if="isCurrent" class="echo-accent-text font-bold">♪</span>
      <span v-else>{{ index + 1 }}</span>
    </div>

    <div class="relative h-12 w-12 shrink-0 overflow-hidden rounded-xl bg-black/10">
      <img
        :src="track.cover || '/logo.png'"
        :alt="track.title"
        loading="lazy"
        class="h-full w-full object-cover"
        @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
      />
      <div
        v-if="isCurrent && player.isPlaying"
        class="absolute inset-0 flex items-center justify-center bg-black/35"
      >
        <div class="flex items-end gap-0.5 h-3.5">
          <span class="w-0.5 bg-white rounded-full animate-pulse h-2.5"></span>
          <span class="w-0.5 bg-white rounded-full animate-bounce h-3.5"></span>
          <span class="w-0.5 bg-white rounded-full animate-pulse h-2"></span>
        </div>
      </div>
    </div>

    <div class="min-w-0 flex-1">
      <div class="flex items-center gap-1.5">
        <span
          class="truncate text-sm font-semibold"
          :class="isCurrent ? 'echo-accent-text' : 'echo-text'"
        >
          {{ track.title }}
        </span>
        <span
          v-if="track.source === 'local'"
          class="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold bg-emerald-500/15 text-emerald-600 dark:text-emerald-400"
        >
          LOCAL
        </span>
        <span
          v-if="track.isVip"
          class="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold leading-none"
          style="background-color: var(--vip-bg); color: var(--vip-text)"
        >
          VIP
        </span>
        <span
          v-if="track.hasSq || track.hasHq"
          class="shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold leading-none"
          style="background-color: var(--sq-bg); color: var(--sq-text)"
        >
          {{ track.hasSq ? 'SQ' : 'HQ' }}
        </span>
      </div>
      <div class="mt-0.5 truncate text-xs echo-subtext">
        <template v-for="(name, aIdx) in artistNames" :key="name + '-' + aIdx">
          <button
            type="button"
            class="hover:underline hover:text-[var(--accent)] active:opacity-70 transition"
            @click.stop="player.openArtist(name)"
          >
            {{ name }}
          </button>
          <span v-if="aIdx < artistNames.length - 1" class="mx-1 opacity-60">/</span>
        </template>
        <template v-if="!compact && track.album"> · {{ track.album }}</template>
      </div>
    </div>

    <div class="flex items-center gap-0.5 shrink-0" @click.stop>
      <button
        type="button"
        class="p-2 rounded-full transition-colors active:scale-90"
        :class="isFav ? 'text-rose-500' : 'echo-muted hover:opacity-80'"
        title="我最喜爱"
        @click="library.toggleFavorite(track)"
      >
        <Heart class="h-4 w-4" :fill="isFav ? 'currentColor' : 'none'" />
      </button>
      <button
        type="button"
        class="p-2 rounded-full echo-muted hover:opacity-80 active:scale-90"
        title="收藏到歌单"
        @click="library.pendingAddTrack = track"
      >
        <FolderPlus class="h-4 w-4" />
      </button>
      <button
        v-if="track.source !== 'local'"
        type="button"
        class="p-1.5 rounded-full echo-muted hover:opacity-80 active:scale-90"
        title="下载歌曲"
        @click="player.openDownload(track)"
      >
        <Download class="h-4 w-4" />
      </button>
      <button
        type="button"
        class="p-1.5 rounded-full echo-muted hover:opacity-80 active:scale-90"
        title="加入播放队列"
        @click="handleQueueAdd"
      >
        <ListPlus class="h-4 w-4" />
      </button>
    </div>
  </div>
</template>
