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
    class="mx-3 mb-2 rounded-2xl echo-glass shadow-lg overflow-hidden cursor-pointer transition-all active:scale-[0.99]"
    @click="player.showFullPlayer = true"
  >
    <!-- Top Hairline Progress -->
    <div class="h-0.5 w-full bg-black/5 dark:bg-white/10">
      <div
        class="h-full transition-all duration-200"
        :style="{ width: `${progressPct}%`, backgroundColor: 'var(--accent)' }"
      ></div>
    </div>

    <div class="flex items-center gap-3 px-3 py-2">
      <img
        :src="player.currentTrack.cover || '/logo.png'"
        :alt="player.currentTrack.title"
        class="h-10 w-10 rounded-xl object-cover shrink-0 shadow-xs"
        @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
      />

      <div class="min-w-0 flex-1">
        <div class="flex items-center gap-1.5 min-w-0">
          <span class="truncate text-xs font-bold echo-text">
            {{ player.currentTrack.title }}
          </span>
          <button
            v-if="primaryArtist"
            type="button"
            class="truncate max-w-[42%] text-[11px] echo-subtext hover:text-[var(--accent)] hover:underline shrink transition"
            title="查看歌手主页"
            @click.stop="player.openArtist(primaryArtist)"
          >
            - {{ player.currentTrack.artist }}
          </button>
          <button
            type="button"
            class="rounded px-1 py-0.2 text-[9px] font-extrabold echo-accent-soft echo-accent-text shrink-0"
            title="切换音质"
            @click.stop="player.openQualitySelector()"
          >
            {{ player.activeQualityBadge }}
          </button>
          <span
            v-if="player.isPersonalFm"
            class="rounded px-1 py-0.2 text-[9px] font-bold echo-card echo-subtext shrink-0"
          >
            FM
          </span>
        </div>
        <p class="truncate text-[11px] echo-muted">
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
          class="p-1.5 rounded-full transition"
          :class="isFav ? 'text-rose-500' : 'echo-subtext'"
          title="我最喜爱"
          @click="player.currentTrack && library.toggleFavorite(player.currentTrack)"
        >
          <Heart class="h-4 w-4" :fill="isFav ? 'currentColor' : 'none'" />
        </button>

        <button
          type="button"
          class="p-1.5 rounded-full echo-subtext active:scale-90 transition"
          title="上一首"
          @click="player.playPrev()"
        >
          <SkipBack class="h-4 w-4" />
        </button>

        <button
          type="button"
          class="h-8 w-8 rounded-full echo-accent-bg text-white flex items-center justify-center shadow-xs active:scale-90 transition mx-0.5"
          title="播放/暂停"
          @click="player.togglePlay()"
        >
          <Loader2 v-if="player.isLoading" class="h-4 w-4 animate-spin" />
          <Pause v-else-if="player.isPlaying" class="h-4 w-4 fill-current" />
          <Play v-else class="h-4 w-4 fill-current ml-0.5" />
        </button>

        <button
          type="button"
          class="p-1.5 rounded-full echo-subtext active:scale-90 transition"
          title="下一首"
          @click="player.playNext()"
        >
          <SkipForward class="h-4 w-4" />
        </button>

        <button
          type="button"
          class="p-1.5 rounded-full echo-subtext active:scale-90 transition"
          title="播放队列"
          @click="player.showQueueSheet = true"
        >
          <ListMusic class="h-4 w-4" />
        </button>
      </div>
    </div>
  </div>
</template>
