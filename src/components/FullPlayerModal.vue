<script setup lang="ts">
import { computed, nextTick, onBeforeUnmount, ref, watch } from 'vue';
import {
  ChevronDown,
  Download,
  Heart,
  MessageSquareText,
  AudioWaveform,
  Repeat,
  Repeat1,
  Shuffle,
  ListOrdered,
  SkipBack,
  SkipForward,
  Play,
  Pause,
  ListMusic,
  Share2,
  Loader2,
  Radio,
} from 'lucide-vue-next';
import { Share } from '@capacitor/share';
import { audioEngine } from '@/services/audioEngine';
import { usePlayerStore } from '@/stores/player';
import { useLibraryStore } from '@/stores/library';
import { useSettingsStore } from '@/stores/settings';
import type { LyricWord } from '@/types/music';

const player = usePlayerStore();
const library = useLibraryStore();
const settings = useSettingsStore();

const viewTab = ref<'cover' | 'lyric'>('cover');
const lyricContainerRef = ref<HTMLElement | null>(null);
const spectrumBars = ref<number[]>(new Array(44).fill(0.06));
let rafId: number | null = null;

const isFav = computed(() => library.isFavorite(player.currentTrack));

function formatTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '00:00';
  const m = Math.floor(sec / 60);
  const s = Math.floor(sec % 60);
  return `${String(m).padStart(2, '0')}:${String(s).padStart(2, '0')}`;
}

function getWordFillPercent(word: LyricWord): number {
  const curMs = player.currentTime * 1000;
  if (curMs <= word.startMs) return 0;
  if (curMs >= word.startMs + word.durationMs) return 100;
  return Math.round(((curMs - word.startMs) / word.durationMs) * 100);
}

watch(
  () => [player.activeLyricIndex, viewTab.value, player.showFullPlayer],
  async () => {
    if (!player.showFullPlayer || viewTab.value !== 'lyric') return;
    await nextTick();
    const container = lyricContainerRef.value;
    if (!container) return;
    const activeEl = container.querySelector('[data-active-lyric="true"]') as HTMLElement | null;
    if (activeEl) {
      const targetScroll =
        activeEl.offsetTop - container.clientHeight * 0.38 + activeEl.clientHeight / 2;
      container.scrollTo({
        top: Math.max(0, targetScroll),
        behavior: 'smooth',
      });
    }
  },
);

function tickSpectrum() {
  if (player.showFullPlayer) {
    spectrumBars.value = audioEngine.getSpectrumFrame(44);
  }
  rafId = requestAnimationFrame(tickSpectrum);
}

watch(
  () => player.showFullPlayer,
  (open) => {
    if (open && rafId === null) {
      rafId = requestAnimationFrame(tickSpectrum);
    } else if (!open && rafId !== null) {
      cancelAnimationFrame(rafId);
      rafId = null;
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  if (rafId !== null) cancelAnimationFrame(rafId);
});

async function handleShare() {
  if (!player.currentTrack) return;
  const text = `正在用 EchoMusic 听 ${player.currentTrack.artist} 的《${player.currentTrack.title}》`;
  try {
    await Share.share({
      title: player.currentTrack.title,
      text,
    });
  } catch {
    try {
      await navigator.clipboard.writeText(text);
      player.showToast('已复制歌曲分享文案到剪贴板');
    } catch {
      player.showToast(text);
    }
  }
}

const danmakuPool = computed(() => player.hotComments.slice(0, 6));
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition duration-300 cubic-bezier(0.22, 1, 0.36, 1)"
      enter-from-class="translate-y-full opacity-60"
      enter-to-class="translate-y-0 opacity-100"
      leave-active-class="transition duration-220 ease-in"
      leave-from-class="translate-y-0 opacity-100"
      leave-to-class="translate-y-full opacity-0"
    >
      <div
        v-if="player.showFullPlayer && player.currentTrack"
        class="fixed inset-0 z-50 flex flex-col overflow-hidden bg-[#121A26] text-white select-none"
        style="padding-top: var(--safe-top); padding-bottom: var(--safe-bottom)"
      >
        <!-- Atmospheric Blurred Cover Background -->
        <div class="pointer-events-none absolute inset-0 overflow-hidden">
          <img
            :src="player.currentTrack.cover || '/logo.png'"
            alt=""
            class="h-full w-full object-cover scale-150 blur-3xl opacity-40 transition-all duration-700"
          />
          <div class="absolute inset-0 bg-gradient-to-b from-[#0F1724]/70 via-[#111927]/80 to-[#0C121D]/95"></div>
        </div>

        <!-- Top Bar -->
        <div class="relative z-10 flex items-center justify-between px-4 py-3">
          <button
            type="button"
            class="h-9 w-9 rounded-full bg-white/10 flex items-center justify-center active:scale-90 transition"
            @click="player.showFullPlayer = false"
          >
            <ChevronDown class="h-5 w-5" />
          </button>

          <div class="flex items-center rounded-full bg-white/10 p-1 backdrop-blur-md">
            <button
              type="button"
              class="rounded-full px-4 py-1 text-xs font-semibold transition"
              :class="viewTab === 'cover' ? 'bg-white text-slate-900' : 'text-white/70'"
              @click="viewTab = 'cover'"
            >
              封面
            </button>
            <button
              type="button"
              class="rounded-full px-4 py-1 text-xs font-semibold transition"
              :class="viewTab === 'lyric' ? 'bg-white text-slate-900' : 'text-white/70'"
              @click="viewTab = 'lyric'"
            >
              歌词
            </button>
          </div>

          <button
            type="button"
            class="h-9 w-9 rounded-full bg-white/10 flex items-center justify-center active:scale-90 transition"
            title="分享"
            @click="handleShare"
          >
            <Share2 class="h-4 w-4" />
          </button>
        </div>

        <!-- Floating Hot Comment Danmaku -->
        <div
          v-if="settings.showDanmaku && danmakuPool.length > 0"
          class="relative z-10 h-11 overflow-hidden pointer-events-none opacity-85"
        >
          <div
            v-for="(cmt, i) in danmakuPool.slice(0, 3)"
            :key="cmt.id"
            class="danmaku-item absolute text-xs text-white/80 bg-white/8 backdrop-blur-xs px-3 py-0.5 rounded-full"
            :style="{
              top: `${i * 18}px`,
              animationDuration: `${14 + i * 3}s`,
              animationDelay: `${i * 2.5}s`,
            }"
          >
            💬 {{ cmt.content }}
          </div>
        </div>

        <!-- Center Content Area -->
        <div class="relative z-10 flex-1 min-h-0 flex flex-col justify-center px-6">
          <!-- COVER VIEW -->
          <div
            v-if="viewTab === 'cover'"
            class="flex flex-col items-center justify-center space-y-6"
          >
            <div
              class="relative w-64 sm:w-72 aspect-square rounded-3xl overflow-hidden shadow-2xl ring-1 ring-white/15 cursor-pointer transition-transform duration-500"
              :class="player.isPlaying ? 'scale-100' : 'scale-95 opacity-90'"
              @click="viewTab = 'lyric'"
            >
              <img
                :src="player.currentTrack.cover || '/logo.png'"
                :alt="player.currentTrack.title"
                class="h-full w-full object-cover"
                @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
              />
              <div
                v-if="player.isPersonalFm"
                class="absolute top-3 left-3 inline-flex items-center gap-1 rounded-full bg-black/55 backdrop-blur-md px-2.5 py-1 text-[11px] font-semibold text-emerald-300"
              >
                <Radio class="h-3.5 w-3.5" />
                私人 FM 漫游中
              </div>
            </div>

            <div class="w-full text-center space-y-1.5">
              <h2 class="text-xl font-extrabold tracking-tight truncate">
                {{ player.currentTrack.title }}
              </h2>
              <p class="text-sm text-white/70 truncate">
                <button
                  type="button"
                  class="hover:underline hover:text-white active:opacity-75 transition"
                  @click="
                    player.openArtist(
                      player.currentTrack.artist.split(/\s*(?:\/|、|&|,|，)\s*/)[0] ||
                        player.currentTrack.artist,
                    )
                  "
                >
                  {{ player.currentTrack.artist }}
                </button>
                <span v-if="player.currentTrack.album"> · {{ player.currentTrack.album }}</span>
              </p>

              <!-- Interactive Quality & Danmaku Pills -->
              <div class="pt-1 flex items-center justify-center gap-2 flex-wrap">
                <button
                  type="button"
                  class="rounded-md px-2 py-0.5 text-[11px] font-bold bg-sky-400/20 text-sky-200 border border-sky-300/30 active:scale-95 transition"
                  @click="player.openQualitySelector()"
                >
                  {{ player.activeQualityLabel }} · {{ player.activeQualityBadge }} ▾
                </button>
                <button
                  type="button"
                  class="rounded-md px-2 py-0.5 text-[11px] font-bold border transition"
                  :class="
                    settings.showDanmaku
                      ? 'bg-emerald-400/20 text-emerald-300 border-emerald-300/30'
                      : 'bg-white/10 text-white/50 border-white/10'
                  "
                  @click="settings.showDanmaku = !settings.showDanmaku"
                >
                  弹幕 {{ settings.showDanmaku ? 'ON' : 'OFF' }}
                </button>
              </div>

              <p
                v-if="player.activeLyricIndex >= 0 && player.lyrics[player.activeLyricIndex]"
                class="pt-2 text-sm text-white/90 font-medium line-clamp-1 cursor-pointer"
                @click="viewTab = 'lyric'"
              >
                {{ player.lyrics[player.activeLyricIndex].text }}
              </p>
            </div>
          </div>

          <!-- AMLL WORD-BY-WORD LYRICS VIEW -->
          <div
            v-else
            ref="lyricContainerRef"
            class="h-full overflow-y-auto no-scrollbar py-24 space-y-5"
          >
            <div
              v-for="(line, idx) in player.lyrics"
              :key="idx + '-' + line.timeMs"
              :data-active-lyric="idx === player.activeLyricIndex"
              class="amll-line cursor-pointer pr-4"
              :class="
                idx === player.activeLyricIndex
                  ? 'amll-line-active'
                  : Math.abs(idx - player.activeLyricIndex) === 1
                    ? 'amll-line-near'
                    : 'amll-line-inactive'
              "
              @click="player.seekTo(line.timeMs / 1000)"
            >
              <div
                v-if="idx === player.activeLyricIndex && line.words && line.words.length > 0"
                class="text-2xl font-extrabold leading-snug tracking-tight"
              >
                <span
                  v-for="(w, wIdx) in line.words"
                  :key="wIdx"
                  class="inline"
                  :style="{
                    backgroundImage: `linear-gradient(90deg, #ffffff ${getWordFillPercent(w)}%, rgba(255,255,255,0.42) ${getWordFillPercent(w)}%)`,
                    WebkitBackgroundClip: 'text',
                    backgroundClip: 'text',
                    color: 'transparent',
                  }"
                >
                  {{ w.text }}
                </span>
              </div>
              <div
                v-else
                class="font-bold leading-snug tracking-tight"
                :class="idx === player.activeLyricIndex ? 'text-2xl text-white' : 'text-lg text-white/85'"
              >
                {{ line.text }}
              </div>

              <p
                v-if="settings.showTranslation && line.translation"
                class="mt-1 text-sm text-white/65 font-medium"
              >
                {{ line.translation }}
              </p>
            </div>
          </div>
        </div>

        <!-- Bottom Bar -->
        <div class="relative z-10 px-6 pb-5 pt-2 space-y-3">
          <!-- Visualizer Bars -->
          <div class="flex items-end justify-between h-8 gap-1 px-1 opacity-75">
            <span
              v-for="(val, idx) in spectrumBars"
              :key="idx"
              class="flex-1 rounded-full bg-white/65 transition-all duration-75"
              :style="{ height: `${Math.max(8, Math.round(val * 100))}%` }"
            ></span>
          </div>

          <!-- Action Row: Favorite / Comments / Sound Quality Selector (matching desktop screenshot [HR] badge!) / Speed -->
          <div class="flex items-center justify-between px-1">
            <button
              type="button"
              class="p-2 rounded-full transition active:scale-90"
              :class="isFav ? 'text-rose-400' : 'text-white/75'"
              @click="library.toggleFavorite(player.currentTrack)"
            >
              <Heart class="h-5 w-5" :fill="isFav ? 'currentColor' : 'none'" />
            </button>

            <button
              type="button"
              class="relative p-2 rounded-full text-white/75 active:scale-90 transition"
              title="歌曲评论"
              @click="player.showCommentsSheet = true"
            >
              <MessageSquareText class="h-5 w-5" />
              <span
                v-if="player.commentTotal > 0"
                class="absolute -top-0.5 -right-2 rounded-full bg-white/15 px-1.5 text-[9px] font-bold"
              >
                {{ player.commentTotal > 99 ? '99+' : player.commentTotal }}
              </span>
            </button>

            <!-- Sound Quality Button (Waveform + [SD/HQ/SQ/HR] Superscript Badge matching screenshot!) -->
            <button
              type="button"
              class="relative p-2 rounded-full text-white/85 active:scale-90 transition"
              title="音质选择"
              @click="player.openQualitySelector()"
            >
              <AudioWaveform class="h-5 w-5" />
              <span
                class="absolute -top-0.5 -right-2.5 rounded px-1 py-0.2 text-[9px] font-extrabold leading-tight bg-amber-400/25 text-amber-200 border border-amber-300/30"
              >
                {{ player.activeQualityBadge }}
              </span>
            </button>

            <!-- Download Track Button (MP3 / OGG / FLAC / Hi-Res) -->
            <button
              type="button"
              class="p-2 rounded-full text-white/75 active:scale-90 transition"
              title="下载歌曲（可选格式）"
              @click="player.openDownload(player.currentTrack)"
            >
              <Download class="h-5 w-5" />
            </button>

            <button
              type="button"
              class="rounded-full bg-white/10 px-2.5 py-1 text-xs font-bold text-white/80 active:scale-95"
              @click="
                player.setRate(
                  player.playbackRate === 1
                    ? 1.25
                    : player.playbackRate === 1.25
                      ? 1.5
                      : player.playbackRate === 1.5
                        ? 0.85
                        : 1,
                )
              "
            >
              {{ player.playbackRate }}x
            </button>
          </div>

          <!-- Seek Slider -->
          <div class="space-y-1">
            <input
              type="range"
              min="0"
              :max="Math.max(player.duration, 1)"
              step="0.5"
              :value="player.currentTime"
              class="echo-slider w-full"
              :style="{
                background: `linear-gradient(to right, #ffffff ${
                  player.duration ? (player.currentTime / player.duration) * 100 : 0
                }%, rgba(255,255,255,0.2) 0%)`,
                height: '4px',
                borderRadius: '999px',
              }"
              @input="(e) => player.seekTo(Number((e.target as HTMLInputElement).value))"
            />
            <div class="flex justify-between text-[11px] font-mono text-white/55">
              <span>{{ formatTime(player.currentTime) }}</span>
              <span>{{ formatTime(player.duration) }}</span>
            </div>
          </div>

          <!-- Transport Controls -->
          <div class="flex items-center justify-between pt-1">
            <button
              type="button"
              class="p-2.5 rounded-full text-white/75 active:scale-90 transition"
              @click="player.cyclePlayMode()"
            >
              <Repeat1 v-if="player.playMode === 'single'" class="h-5 w-5 text-amber-300" />
              <Shuffle v-else-if="player.playMode === 'shuffle'" class="h-5 w-5 text-amber-300" />
              <ListOrdered v-else-if="player.playMode === 'sequence'" class="h-5 w-5" />
              <Repeat v-else class="h-5 w-5" />
            </button>

            <button
              type="button"
              class="p-3 rounded-full text-white active:scale-90 transition"
              @click="player.playPrev()"
            >
              <SkipBack class="h-6 w-6 fill-current" />
            </button>

            <button
              type="button"
              class="h-16 w-16 rounded-full bg-white text-slate-900 flex items-center justify-center shadow-xl active:scale-95 transition"
              @click="player.togglePlay()"
            >
              <Loader2 v-if="player.isLoading" class="h-7 w-7 animate-spin" />
              <Pause v-else-if="player.isPlaying" class="h-7 w-7 fill-current" />
              <Play v-else class="h-7 w-7 fill-current ml-1" />
            </button>

            <button
              type="button"
              class="p-3 rounded-full text-white active:scale-90 transition"
              @click="player.playNext()"
            >
              <SkipForward class="h-6 w-6 fill-current" />
            </button>

            <button
              type="button"
              class="p-2.5 rounded-full text-white/75 active:scale-90 transition"
              @click="player.showQueueSheet = true"
            >
              <ListMusic class="h-5 w-5" />
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
