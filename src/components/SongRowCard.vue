<script setup lang="ts">
import { computed, ref } from 'vue';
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
const heartPopping = ref(false);

function handleToggleFav() {
  const willLike = !isFav.value;
  library.toggleFavorite(props.track);
  if (willLike) {
    heartPopping.value = true;
    setTimeout(() => {
      heartPopping.value = false;
    }, 480);
  }
}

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
    class="group flex items-center gap-3 px-2 py-2.5 rounded-2xl transition-colors active:scale-[0.99] cursor-pointer"
    :class="isCurrent ? 'echo-accent-soft' : 'hover:bg-black/[0.025] dark:hover:bg-white/[0.03]'"
    @click="emit('play', track)"
  >
    <div
      v-if="typeof index === 'number'"
      class="w-5 text-center text-[11px] font-medium tabular-nums echo-muted shrink-0"
    >
      <span v-if="isCurrent" class="echo-accent-text font-bold">♪</span>
      <span v-else>{{ index + 1 }}</span>
    </div>

    <div
      class="relative h-11 w-11 shrink-0 overflow-hidden rounded-[10px] bg-black/5 dark:bg-white/5 ring-1 ring-black/[0.05] dark:ring-white/[0.08]"
    >
      <img
        :src="track.cover || '/logo.png'"
        :alt="track.title"
        loading="lazy"
        class="h-full w-full object-cover"
        @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
      />
      <div
        v-if="isCurrent && player.isPlaying"
        class="absolute inset-0 flex items-center justify-center bg-black/38 backdrop-blur-[1px]"
      >
        <div class="echo-eq">
          <span class="echo-eq-bar bg-white"></span>
          <span class="echo-eq-bar bg-white"></span>
          <span class="echo-eq-bar bg-white"></span>
        </div>
      </div>
    </div>

    <div class="min-w-0 flex-1">
      <div class="flex items-center gap-1.5">
        <span
          class="truncate text-[14px] font-medium tracking-tight"
          :class="isCurrent ? 'echo-accent-text font-semibold' : 'echo-text'"
        >
          {{ track.title }}
        </span>
        <span
          v-if="track.source === 'local'"
          class="shrink-0 rounded px-1 py-0.5 text-[9px] font-semibold bg-emerald-500/12 text-emerald-600 dark:text-emerald-400 leading-none"
        >
          LOCAL
        </span>
        <span
          v-if="track.isVip"
          class="shrink-0 rounded px-1 py-0.5 text-[9px] font-semibold leading-none border echo-hairline echo-subtext"
        >
          VIP
        </span>
        <span
          v-if="track.hasSq || track.hasHq"
          class="shrink-0 rounded px-1 py-0.5 text-[9px] font-semibold leading-none echo-tonal echo-subtext"
        >
          {{ track.hasSq ? 'SQ' : 'HQ' }}
        </span>
      </div>
      <div class="mt-0.5 truncate text-[12px] echo-muted">
        <template v-for="(name, aIdx) in artistNames" :key="name + '-' + aIdx">
          <button
            type="button"
            class="hover:underline hover:echo-text active:opacity-70 transition"
            @click.stop="player.openArtist(name)"
          >
            {{ name }}
          </button>
          <span v-if="aIdx < artistNames.length - 1" class="mx-1 opacity-50">/</span>
        </template>
        <template v-if="!compact && track.album"> · {{ track.album }}</template>
      </div>
    </div>

    <div class="flex items-center gap-0.5 shrink-0" @click.stop>
      <button
        type="button"
        class="relative p-1.5 rounded-full transition-colors active:scale-90"
        :class="isFav ? 'text-rose-500' : 'echo-muted hover:echo-text'"
        title="我最喜爱"
        @click="handleToggleFav"
      >
        <span v-if="heartPopping" class="heart-burst-ring"></span>
        <Heart
          class="h-[15px] w-[15px]"
          :class="{ 'animate-heart-pop': heartPopping }"
          :stroke-width="1.7"
          :fill="isFav ? 'currentColor' : 'none'"
        />
      </button>
      <button
        type="button"
        class="p-1.5 rounded-full echo-muted hover:echo-text active:scale-90"
        title="收藏到歌单"
        @click="library.pendingAddTrack = track"
      >
        <FolderPlus class="h-[15px] w-[15px]" :stroke-width="1.7" />
      </button>
      <button
        v-if="track.source !== 'local'"
        type="button"
        class="p-1.5 rounded-full echo-muted hover:echo-text active:scale-90"
        title="下载歌曲"
        @click="player.openDownload(track)"
      >
        <Download class="h-[15px] w-[15px]" :stroke-width="1.7" />
      </button>
      <button
        type="button"
        class="p-1.5 rounded-full echo-muted hover:echo-text active:scale-90"
        title="加入播放队列"
        @click="handleQueueAdd"
      >
        <ListPlus class="h-[15px] w-[15px]" :stroke-width="1.7" />
      </button>
    </div>
  </div>
</template>
