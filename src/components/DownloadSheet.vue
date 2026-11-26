<script setup lang="ts">
import { ref, watch } from 'vue';
import { Download, X, FileText, CheckCircle2 } from 'lucide-vue-next';
import { DOWNLOAD_FORMATS, type DownloadFormatChoice } from '@/services/downloader';
import { fetchTrackQualityOptions } from '@/services/kugouConceptNative';
import { useDownloadStore } from '@/stores/downloads';
import { usePlayerStore } from '@/stores/player';
import { useSettingsStore } from '@/stores/settings';
import type { QualityOption } from '@/types/music';

const player = usePlayerStore();
const settings = useSettingsStore();
const downloads = useDownloadStore();

const includeLyrics = ref(true);
const trackQualities = ref<QualityOption[]>([]);
const loadingSizes = ref(false);

watch(
  () => player.pendingDownloadTrack,
  async (track) => {
    trackQualities.value = [];
    if (!track || track.source === 'local') return;

    loadingSizes.value = true;
    try {
      const res = await fetchTrackQualityOptions(track, settings.userProfile);
      if (player.pendingDownloadTrack?.id === track.id) {
        trackQualities.value = res.options;
      }
    } catch {
      // ignore
    } finally {
      loadingSizes.value = false;
    }
  },
);

function getFormatMeta(fmt: DownloadFormatChoice) {
  const matched = trackQualities.value.find((q) => q.quality === fmt.quality);
  return {
    sizeText: matched?.sizeText || '',
    disabledReason: matched?.disabledReason || '',
  };
}

function getExistingTaskStatus(fmt: DownloadFormatChoice) {
  const track = player.pendingDownloadTrack;
  if (!track) return null;
  const id = `${track.hash || track.id}__${fmt.id}`;
  return downloads.tasks.find((t) => t.id === id)?.status || null;
}

function startBackgroundDownload(fmt: DownloadFormatChoice) {
  const track = player.pendingDownloadTrack;
  if (!track) return;

  const meta = getFormatMeta(fmt);
  if (meta.disabledReason) {
    player.showToast(`${fmt.label}不可用：${meta.disabledReason}`);
    return;
  }

  const { task, alreadyExists } = downloads.enqueue(track, fmt, includeLyrics.value);
  player.pendingDownloadTrack = null;

  if (alreadyExists && task.status === 'completed') {
    player.showToast('该格式已下载，可在「我的 → 本地音乐」直接播放', 3000);
  } else if (alreadyExists) {
    player.showToast('已在后台下载队列中，可在「我的 → 本地音乐」查看进度', 3000);
  } else {
    player.showToast(`⬇️ 已加入后台下载（${fmt.badge}），可在「本地音乐」查看进度`, 3200);
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition duration-200 ease-out"
      enter-from-class="opacity-0 translate-y-6"
      enter-to-class="opacity-100 translate-y-0"
      leave-active-class="transition duration-150 ease-in"
      leave-from-class="opacity-100 translate-y-0"
      leave-to-class="opacity-0 translate-y-6"
    >
      <div
        v-if="player.pendingDownloadTrack"
        class="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
        @click.self="player.pendingDownloadTrack = null"
      >
        <div
          class="w-full sm:max-w-sm rounded-t-3xl sm:rounded-3xl echo-bg p-5 shadow-2xl border border-black/5 dark:border-white/10 space-y-3.5"
          style="padding-bottom: calc(1.25rem + var(--safe-bottom))"
        >
          <!-- Header -->
          <div class="flex items-start justify-between gap-2">
            <div class="flex items-center gap-2.5 min-w-0">
              <img
                :src="player.pendingDownloadTrack.cover || '/logo.png'"
                alt="cover"
                class="h-11 w-11 rounded-xl object-cover shrink-0 shadow-xs"
              />
              <div class="min-w-0">
                <h3 class="text-sm font-bold echo-text truncate">
                  后台下载：{{ player.pendingDownloadTrack.title }}
                </h3>
                <p class="text-xs echo-subtext truncate">
                  {{ player.pendingDownloadTrack.artist }} · 进度可在「本地音乐」查看
                </p>
              </div>
            </div>
            <button
              type="button"
              class="h-7 w-7 rounded-full echo-card flex items-center justify-center echo-muted shrink-0"
              @click="player.pendingDownloadTrack = null"
            >
              <X class="h-3.5 w-3.5" />
            </button>
          </div>

          <!-- 5 Selectable Download Formats (MP3 320k / MP3 128k / OGG / FLAC SQ / FLAC HR) -->
          <div class="space-y-1.5">
            <button
              v-for="fmt in DOWNLOAD_FORMATS"
              :key="fmt.id"
              type="button"
              class="w-full flex items-center justify-between rounded-2xl echo-card px-3.5 py-2.5 text-left transition active:scale-[0.99]"
              :class="
                getFormatMeta(fmt).disabledReason
                  ? 'opacity-45 cursor-not-allowed'
                  : 'hover:opacity-95 cursor-pointer'
              "
              @click="startBackgroundDownload(fmt)"
            >
              <div class="min-w-0 pr-3">
                <div class="flex items-center gap-2">
                  <span class="text-sm font-bold echo-text">{{ fmt.label }}</span>
                  <span
                    v-if="getFormatMeta(fmt).sizeText && !getFormatMeta(fmt).disabledReason"
                    class="text-[11px] font-mono echo-accent-text font-semibold"
                  >
                    {{ getFormatMeta(fmt).sizeText }}
                  </span>
                </div>
                <p class="mt-0.5 text-[11px] echo-subtext truncate">
                  {{ getFormatMeta(fmt).disabledReason || fmt.sublabel }}
                </p>
              </div>

              <div class="flex items-center gap-2 shrink-0">
                <span
                  class="rounded-md px-1.5 py-0.5 text-[10px] font-extrabold border border-indigo-400/35 dark:border-sky-400/35 text-indigo-500 dark:text-sky-400 bg-indigo-500/5"
                >
                  {{ fmt.badge }}
                </span>
                <CheckCircle2
                  v-if="getExistingTaskStatus(fmt) === 'completed'"
                  class="h-4 w-4 text-emerald-500"
                />
                <Download v-else class="h-4 w-4 echo-accent-text" />
              </div>
            </button>
          </div>

          <!-- Include LRC Lyrics Toggle -->
          <label
            class="flex items-center justify-between rounded-2xl echo-surface px-3.5 py-2.5 cursor-pointer"
          >
            <span class="inline-flex items-center gap-1.5 text-xs font-semibold echo-text">
              <FileText class="h-3.5 w-3.5 echo-accent-text" />
              同时导出 .lrc 同步歌词文件
            </span>
            <input
              v-model="includeLyrics"
              type="checkbox"
              class="accent-[var(--accent)] h-4 w-4"
            />
          </label>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
