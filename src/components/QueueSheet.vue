<script setup lang="ts">
import { X, Trash2 } from 'lucide-vue-next';
import { usePlayerStore } from '@/stores/player';

const player = usePlayerStore();

const modeLabels = {
  loop: '列表循环',
  single: '单曲循环',
  shuffle: '随机漫游',
  sequence: '顺序播放',
};
</script>

<template>
  <Teleport to="body">
    <div
      v-if="player.showQueueSheet"
      class="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs"
      @click.self="player.showQueueSheet = false"
    >
      <div
        class="w-full sm:max-w-md h-[68vh] rounded-t-3xl sm:rounded-3xl echo-bg flex flex-col overflow-hidden shadow-2xl"
        style="padding-bottom: var(--safe-bottom)"
      >
        <div class="flex items-center justify-between px-5 py-3.5 border-b border-black/5 dark:border-white/5">
          <div>
            <h3 class="text-sm font-bold echo-text">当前播放队列 ({{ player.queue.length }})</h3>
            <button
              type="button"
              class="text-[11px] echo-accent-text font-medium mt-0.5"
              @click="player.cyclePlayMode()"
            >
              点击切换：{{ modeLabels[player.playMode] }}
            </button>
          </div>
          <div class="flex items-center gap-2">
            <button
              v-if="player.queue.length > 0"
              type="button"
              class="rounded-xl echo-card px-2.5 py-1 text-xs echo-muted"
              @click="player.queue = []"
            >
              清空
            </button>
            <button
              type="button"
              class="h-8 w-8 rounded-full echo-card flex items-center justify-center echo-subtext"
              @click="player.showQueueSheet = false"
            >
              <X class="h-4 w-4" />
            </button>
          </div>
        </div>

        <div class="flex-1 overflow-y-auto px-4 py-2.5 space-y-1.5">
          <div
            v-for="t in player.queue"
            :key="t.id"
            class="flex items-center justify-between gap-2 rounded-xl px-3 py-2 cursor-pointer transition"
            :class="
              player.currentTrack?.id === t.id
                ? 'echo-accent-soft echo-accent-text'
                : 'echo-card echo-text'
            "
            @click="player.playTrack(t)"
          >
            <div class="min-w-0 flex-1">
              <span class="text-xs font-semibold truncate block">{{ t.title }}</span>
              <span class="text-[11px] echo-subtext truncate block">{{ t.artist }}</span>
            </div>
            <button
              type="button"
              class="p-1.5 echo-muted hover:text-rose-500 shrink-0"
              @click.stop="player.removeFromQueue(t.id)"
            >
              <Trash2 class="h-3.5 w-3.5" />
            </button>
          </div>

          <div v-if="player.queue.length === 0" class="py-16 text-center text-xs echo-muted">
            队列空空如也，去挑选喜欢的歌曲吧 ~
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
