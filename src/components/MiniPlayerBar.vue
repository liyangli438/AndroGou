<script setup lang="ts">
import { computed } from 'vue';
import { Play, Pause, SkipBack, SkipForward, ListMusic, Loader2, Heart } from 'lucide-vue-next';
import { usePlayerStore } from '@/stores/player';
import { useLibraryStore } from '@/stores/library';

const player = usePlayerStore();
const library = useLibraryStore();

const progressPct = computed(() => {
  if (!player.duration || player.duration <= 0) return 0;
  return Math.min(100, (player.currentTime / player.duration) * 100);
});

const isFav = computed(() => library.isFavorite(player.currentTrack));

const primaryArtist = computed(() => {
  const raw = player.currentTrack?.artist || '';
  return raw.split(/\s*(?:\/|、|&|,|，)\s*/)[0]?.trim() || raw;
});
</script>

<template>
  <div
    v-if="player.currentTrack"
    class="mx-4 mb-2 rounded-[20px] echo-glass overflow-hidden cursor-pointer transition-all active:scale-[0.99]"
    @click="player.showFullPlayer = true"
  >
    <!-- Ultra-thin Progress Hairline -->
    <div class="h-[1.5px] w-full bg-black/[0.05] dark:bg-white/[0.07]">
      <div
        class="h-full transition-all duration-200"
        :style="{ width: `${progressPct}%`, backgroundColor: 'var(--accent)' }"
      ></div>
    </div>

    <div class="flex items-center gap-3 px-3 py-2">
      <img
        :src="player.currentTrack.cover || '/logo.png'"
        :alt="player.currentTrack.title"
        class="h-10 w-10 rounded-[10px] object-cover shrink-0 ring-1 ring-black/[0.06] dark:ring-white/[0.08]"
        @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
      />

      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="truncate text-[13px] font-semibold echo-text tracking-tight">
            {{ player.currentTrack.title }}
          </span>
          <button
            v-if="primaryArtist"
            type="button"
            class="truncate max-w-[38%] text-[11px] echo-muted hover:echo-text shrink transition"
            title="查看歌手主页"
            @click.stop="player.openArtist(primaryArtist)"
          >
            {{ player.currentTrack.artist }}
          </button>
          <button
            type="button"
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

      <div class="flex items-center gap-0.5 shrink-0" @click.stop>
        <button
          type="button"
          class="p-1.5 rounded-full transition active:scale-90"
          :class="isFav ? 'text-rose-500' : 'echo-subtext'"
          title="我最喜爱"
          @click="player.currentTrack && library.toggleFavorite(player.currentTrack)"
        >
          <Heart class="h-[15px] w-[15px]" :stroke-width="1.8" :fill="isFav ? 'currentColor' : 'none'" />
        </button>

        <button
          type="button"
          class="p-1.5 rounded-full echo-subtext active:scale-90 transition"
          title="上一首"
          @click="player.playPrev()"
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
          @click="player.playNext()"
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
