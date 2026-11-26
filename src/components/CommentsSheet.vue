<script setup lang="ts">
import { X, ThumbsUp, MessageSquareText } from 'lucide-vue-next';
import { usePlayerStore } from '@/stores/player';

const player = usePlayerStore();
</script>

<template>
  <Teleport to="body">
    <div
      v-if="player.showCommentsSheet"
      class="fixed inset-0 z-[60] flex items-end sm:items-center justify-center bg-black/55 backdrop-blur-xs"
      @click.self="player.showCommentsSheet = false"
    >
      <div
        class="w-full sm:max-w-md h-[76vh] rounded-t-3xl sm:rounded-3xl echo-bg flex flex-col overflow-hidden shadow-2xl"
        style="padding-bottom: var(--safe-bottom)"
      >
        <!-- Header -->
        <div class="flex items-center justify-between px-5 py-3.5 border-b border-black/5 dark:border-white/5">
          <div class="flex items-center gap-2">
            <MessageSquareText class="h-4 w-4 echo-accent-text" />
            <h3 class="text-sm font-bold echo-text">
              歌曲评论 ({{ player.commentTotal }})
            </h3>
          </div>
          <button
            type="button"
            class="h-8 w-8 rounded-full echo-card flex items-center justify-center echo-subtext"
            @click="player.showCommentsSheet = false"
          >
            <X class="h-4 w-4" />
          </button>
        </div>

        <div class="flex-1 overflow-y-auto px-4 py-3 space-y-5">
          <!-- Hot Comments -->
          <section v-if="player.hotComments.length > 0" class="space-y-3">
            <h4 class="text-xs font-bold echo-accent-text">🔥 精彩热评</h4>
            <div
              v-for="c in player.hotComments"
              :key="c.id"
              class="echo-card rounded-2xl p-3 space-y-2"
            >
              <div class="flex items-center justify-between">
                <div class="flex items-center gap-2 min-w-0">
                  <img
                    :src="c.userAvatar || '/logo.png'"
                    class="h-7 w-7 rounded-full object-cover shrink-0"
                    alt="user"
                    @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
                  />
                  <div class="min-w-0">
                    <div class="text-xs font-semibold echo-text truncate">{{ c.userName }}</div>
                    <div class="text-[10px] echo-muted">{{ c.time }}</div>
                  </div>
                </div>
                <span class="inline-flex items-center gap-1 text-[11px] echo-subtext shrink-0">
                  <ThumbsUp class="h-3 w-3" />
                  {{ c.likeCount }}
                </span>
              </div>
              <p class="text-xs echo-text leading-relaxed whitespace-pre-line">{{ c.content }}</p>
              <div
                v-if="c.replyContent"
                class="rounded-xl echo-surface px-2.5 py-1.5 text-[11px] echo-subtext"
              >
                <span class="font-semibold">@{{ c.replyUser }}：</span>{{ c.replyContent }}
              </div>
            </div>
          </section>

          <!-- Latest Comments -->
          <section v-if="player.latestComments.length > 0" class="space-y-3">
            <h4 class="text-xs font-bold echo-subtext">最新评论</h4>
            <div
              v-for="c in player.latestComments"
              :key="c.id"
              class="echo-card rounded-2xl p-3 space-y-1.5"
            >
              <div class="flex items-center justify-between">
                <div class="flex items-center gap-2 min-w-0">
                  <img
                    :src="c.userAvatar || '/logo.png'"
                    class="h-6 w-6 rounded-full object-cover shrink-0"
                    alt="user"
                    @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
                  />
                  <span class="text-xs font-semibold echo-text truncate">{{ c.userName }}</span>
                </div>
                <span class="text-[10px] echo-muted">{{ c.time }}</span>
              </div>
              <p class="text-xs echo-text leading-relaxed">{{ c.content }}</p>
            </div>
          </section>

          <div
            v-if="player.hotComments.length === 0 && player.latestComments.length === 0"
            class="py-16 text-center text-xs echo-muted"
          >
            暂无评论或当前播放为本地音频 ~
          </div>
        </div>
      </div>
    </div>
  </Teleport>
</template>
