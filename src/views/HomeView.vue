<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  Search,
  Play,
  Pause,
  Heart,
  HeartOff,
  RefreshCw,
  FolderInput,
  SkipForward,
  ChevronRight,
  Loader2,
  Sun,
  Moon,
  HardDriveDownload,
  History,
  ArrowUpRight,
} from 'lucide-vue-next';
import { getDailyRecommendations } from '@/services/kugouApi';
import type { PersonalFmMode, PersonalFmPoolId } from '@/services/kugouConceptNative';
import { useDownloadStore } from '@/stores/downloads';
import { useLibraryStore } from '@/stores/library';
import { usePlayerStore } from '@/stores/player';
import { useSettingsStore } from '@/stores/settings';
import { loadSavedSortPref, sortTracks } from '@/utils/trackSort';
import { useSwipeGesture } from '@/composables/useSwipeGesture';
import PlaylistDetailSheet from '@/components/PlaylistDetailSheet.vue';
import ImportPlaylistModal from '@/components/ImportPlaylistModal.vue';
import type { Track } from '@/types/music';

const router = useRouter();
const library = useLibraryStore();
const player = usePlayerStore();
const settings = useSettingsStore();
const downloads = useDownloadStore();

const SONG_POOLS: { id: PersonalFmPoolId; label: string }[] = [
  { id: 0, label: '口味' },
  { id: 1, label: '风格' },
  { id: 2, label: '探索' },
];

const FM_MODES: { id: PersonalFmMode; label: string; title: string }[] = [
  { id: 'normal', label: '红心', title: '红心 Radio' },
  { id: 'small', label: '小众', title: '小众 Radio' },
  { id: 'peak', label: '速览', title: '速览 Radio' },
  { id: 'radio', label: '电台', title: '电台 Radio' },
];

const MONTHS_SHORT = ['JAN', 'FEB', 'MAR', 'APR', 'MAY', 'JUN', 'JUL', 'AUG', 'SEP', 'OCT', 'NOV', 'DEC'];
const WEEKDAYS_SHORT = ['SUN', 'MON', 'TUE', 'WED', 'THU', 'FRI', 'SAT'];

const showImportModal = ref(false);
const dailyTracksCache = ref<Track[]>([]);
const quickPlayingDaily = ref(false);
const quickPlayingFav = ref(false);
const fmTransition = ref<'track-next' | 'track-prev'>('track-next');
const fmHeartPopping = ref(false);

// Detail Sheet state
const sheetOpen = ref(false);
const sheetTitle = ref('');
const sheetSubtitle = ref('');
const sheetCover = ref('');
const sheetTracks = ref<Track[]>([]);
const sheetLoading = ref(false);

const activeFmTrack = computed(() => {
  if (player.isPersonalFm && player.currentTrack) return player.currentTrack;
  return player.fmTracks[0] || null;
});

const isFmPlaying = computed(
  () =>
    player.isPersonalFm &&
    player.isPlaying &&
    activeFmTrack.value &&
    player.currentTrack?.id === activeFmTrack.value.id,
);

const currentModeMeta = computed(
  () => FM_MODES.find((m) => m.id === player.fmMode) || FM_MODES[0],
);

const isFmTrackFav = computed(() => library.isFavorite(activeFmTrack.value));

const nowDate = computed(() => new Date());
const todayNumber = computed(() => String(nowDate.value.getDate()).padStart(2, '0'));
const todayMonthShort = computed(() => MONTHS_SHORT[nowDate.value.getMonth()]);
const todayEyebrow = computed(
  () => `${WEEKDAYS_SHORT[nowDate.value.getDay()]} · ${todayMonthShort.value} ${nowDate.value.getDate()}`,
);
const todayDateLabel = computed(() => `${nowDate.value.getMonth() + 1}月${nowDate.value.getDate()}日`);

const totalLocalCount = computed(
  () => library.localTracks.length + downloads.completedTasks.length,
);

const favCoverStack = computed(() =>
  library.favorites
    .filter((t) => !!t.cover)
    .slice(0, 3)
    .map((t) => t.cover),
);

const recentHistoryPreview = computed(() => library.history.slice(0, 4));

const greetingTitle = computed(() => {
  const hour = nowDate.value.getHours();
  if (hour < 6) return '夜深了';
  if (hour < 12) return '上午好';
  if (hour < 18) return '下午好';
  return '晚上好';
});

function isTrackPlaying(track: Track): boolean {
  if (!player.currentTrack) return false;
  return (player.currentTrack.hash || player.currentTrack.id) === (track.hash || track.id);
}

function handleFmNext() {
  fmTransition.value = 'track-next';
  if (player.isPersonalFm) {
    player.playNext();
  } else if (player.fmTracks.length > 1) {
    const idx = player.fmTracks.findIndex((t) => t.id === activeFmTrack.value?.id);
    const nextTrack = player.fmTracks[(idx + 1) % player.fmTracks.length];
    if (nextTrack) player.playFmTrack(nextTrack);
  } else {
    player.loadPersonalFm({ autoPlay: true, action: 'play' });
  }
}

function handleFmPrev() {
  fmTransition.value = 'track-prev';
  if (player.isPersonalFm) {
    player.playPrev();
  } else if (player.fmTracks.length > 1) {
    const idx = player.fmTracks.findIndex((t) => t.id === activeFmTrack.value?.id);
    const prevIdx = idx <= 0 ? player.fmTracks.length - 1 : idx - 1;
    const prevTrack = player.fmTracks[prevIdx];
    if (prevTrack) player.playFmTrack(prevTrack);
  }
}

const fmStageSwipe = useSwipeGesture({
  axis: 'x',
  threshold: 38,
  velocityThreshold: 0.22,
  maxOffset: 96,
  ignoreSelector: 'input, textarea, select, [data-fm-no-swipe]',
  onSwipeNegative: () => handleFmNext(),
  onSwipePositive: () => handleFmPrev(),
});

function handleFmPlayToggle() {
  if (fmStageSwipe.didSwipe.value) return;
  if (!activeFmTrack.value) {
    player.loadPersonalFm({ autoPlay: true });
    return;
  }
  if (player.isPersonalFm && player.currentTrack?.id === activeFmTrack.value.id) {
    player.togglePlay();
  } else {
    player.playFmTrack(activeFmTrack.value);
  }
}

function handleFmFavToggle() {
  if (!activeFmTrack.value) return;
  const nextLiked = !library.isFavorite(activeFmTrack.value);
  library.toggleFavorite(activeFmTrack.value);
  player.reportFmFavoriteFeedback(activeFmTrack.value, nextLiked);
  if (nextLiked) {
    fmHeartPopping.value = true;
    setTimeout(() => {
      fmHeartPopping.value = false;
    }, 480);
  }
  player.showToast(nextLiked ? '已加入我喜欢并优化 FM 推荐' : '已取消红心');
}

async function openMyFavorites() {
  sheetTitle.value = '我喜欢';
  sheetSubtitle.value = settings.userProfile
    ? `云端红心同步 · 共 ${library.favorites.length} 首`
    : '我的红心收藏歌曲';
  sheetCover.value = library.favorites[0]?.cover || '/logo.png';
  sheetTracks.value = library.favorites;
  sheetOpen.value = true;
  sheetLoading.value = false;

  if (settings.userProfile && library.favorites.length === 0) {
    sheetLoading.value = true;
    try {
      await library.syncAllFromCloud(settings.userProfile);
      sheetTracks.value = library.favorites;
      sheetSubtitle.value = `云端红心同步 · 共 ${library.favorites.length} 首`;
      if (library.favorites[0]?.cover) sheetCover.value = library.favorites[0].cover;
    } finally {
      sheetLoading.value = false;
    }
  }
}

async function openDailyRecommend() {
  sheetTitle.value = '每日推荐';
  sheetSubtitle.value = `${todayDateLabel.value} · 为你量身定制`;
  sheetCover.value = dailyTracksCache.value[0]?.cover || activeFmTrack.value?.cover || '/logo.png';
  sheetTracks.value = dailyTracksCache.value;
  sheetOpen.value = true;
  sheetLoading.value = dailyTracksCache.value.length === 0;
  try {
    const list = await getDailyRecommendations();
    dailyTracksCache.value = list;
    sheetTracks.value = list;
    if (list[0]?.cover) sheetCover.value = list[0].cover;
  } finally {
    sheetLoading.value = false;
  }
}

async function quickPlayDailyRecommend() {
  if (quickPlayingDaily.value) return;
  quickPlayingDaily.value = true;
  try {
    const list = dailyTracksCache.value.length > 0
      ? dailyTracksCache.value
      : await getDailyRecommendations();
    dailyTracksCache.value = list;
    if (list.length === 0) {
      player.showToast('暂无每日推荐曲目');
      return;
    }
    const pref = loadSavedSortPref('playlist:每日推荐');
    const ordered = sortTracks(list, pref.key, pref.order);
    player.playTrack(ordered[0], ordered);
  } catch {
    player.showToast('获取每日推荐失败，请稍后重试');
  } finally {
    quickPlayingDaily.value = false;
  }
}

async function quickPlayFavorites() {
  if (quickPlayingFav.value) return;
  quickPlayingFav.value = true;
  try {
    if (library.favorites.length === 0 && settings.userProfile) {
      await library.syncAllFromCloud(settings.userProfile);
    }
    if (library.favorites.length === 0) {
      player.showToast('我喜欢列表还没有歌曲');
      return;
    }
    const pref = loadSavedSortPref('playlist:我喜欢');
    const ordered = sortTracks(library.favorites, pref.key, pref.order);
    player.playTrack(ordered[0], ordered);
  } catch {
    player.showToast('同步我喜欢失败，请稍后重试');
  } finally {
    quickPlayingFav.value = false;
  }
}

function playRecentTrack(track: Track) {
  player.playTrack(track, library.history.slice(0, 50));
}

function openLibrarySection(tab: 'local' | 'history') {
  router.push({ path: '/library', query: { tab } });
}

function toggleQuickDark() {
  settings.themeMode = settings.themeMode === 'dark' ? 'light' : 'dark';
}

onMounted(() => {
  if (player.fmTracks.length === 0) {
    player.loadPersonalFm({ autoPlay: false });
  }
});
</script>

<template>
  <div class="px-5 pt-5 pb-8 space-y-6">
    <!-- Editorial Minimal Header -->
    <header class="flex items-end justify-between gap-3">
      <div class="min-w-0">
        <div class="text-[10px] font-medium tracking-[0.16em] echo-muted uppercase">
          {{ todayEyebrow }}
        </div>
        <div class="mt-0.5 flex items-baseline gap-2.5">
          <h1 class="text-[26px] font-semibold tracking-tight echo-text leading-none">
            {{ greetingTitle }}
          </h1>
          <span
            v-if="settings.userProfile?.vipTypeLabel"
            class="rounded-full px-2 py-0.5 text-[10px] font-medium echo-tonal echo-subtext leading-none shrink-0"
          >
            {{ settings.userProfile.vipTypeLabel }}
          </span>
        </div>
      </div>

      <div class="flex items-center gap-3 shrink-0 pb-0.5">
        <button
          type="button"
          class="p-1.5 echo-subtext hover:echo-text active:scale-90 transition"
          title="切换深浅色"
          @click="toggleQuickDark"
        >
          <Moon v-if="settings.themeMode !== 'dark'" class="h-[18px] w-[18px]" :stroke-width="1.65" />
          <Sun v-else class="h-[18px] w-[18px] text-amber-300" :stroke-width="1.65" />
        </button>

        <button
          type="button"
          class="h-8 w-8 rounded-full overflow-hidden ring-1 ring-black/10 dark:ring-white/15 active:scale-90 transition"
          title="账号与设置"
          @click="router.push('/settings')"
        >
          <img
            :src="settings.userProfile?.avatar || '/logo.png'"
            alt="avatar"
            class="h-full w-full object-cover"
            @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
          />
        </button>
      </div>
    </header>

    <!-- Inset Borderless Search Capsule -->
    <button
      type="button"
      class="w-full flex items-center gap-2.5 rounded-full echo-tonal px-4 py-2.5 text-left text-[13px] echo-muted active:scale-[0.99] transition"
      @click="router.push('/explore')"
    >
      <Search class="h-[15px] w-[15px] shrink-0 opacity-70" :stroke-width="1.8" />
      <span class="truncate">搜索音乐、歌手、歌单、歌词...</span>
    </button>

    <!-- Hero Centerpiece: Full-Bleed Minimalist Ambient Vinyl FM Stage -->
    <section
      class="relative rounded-[28px] overflow-hidden text-white bg-[#111216] shadow-[0_14px_38px_rgba(0,0,0,0.16)] dark:shadow-[0_16px_44px_rgba(0,0,0,0.5)] border border-black/10 dark:border-white/10"
    >
      <!-- Dynamic Artwork Ambient Blur -->
      <img
        v-if="activeFmTrack?.cover"
        :src="activeFmTrack.cover"
        alt=""
        aria-hidden="true"
        class="pointer-events-none absolute inset-0 h-full w-full object-cover scale-150 blur-3xl opacity-45 saturate-150 transition-all duration-700"
      />
      <div
        class="pointer-events-none absolute inset-0"
        style="
          background: linear-gradient(
            155deg,
            rgba(14, 15, 19, 0.72) 0%,
            rgba(18, 19, 24, 0.58) 48%,
            rgba(10, 11, 14, 0.88) 100%
          );
        "
      ></div>

      <div class="relative z-10 p-4 space-y-4">
        <!-- Stage Top Bar: FM Title + Pool Tabs + Full Radio Link -->
        <div class="flex items-center justify-between gap-2">
          <div class="flex items-center gap-2 min-w-0">
            <span
              class="h-1.5 w-1.5 rounded-full shrink-0"
              :class="isFmPlaying ? 'bg-emerald-400 animate-pulse' : 'bg-white/50'"
            ></span>
            <span class="text-[11px] font-semibold tracking-[0.08em] text-white/90 shrink-0">
              私人 FM
            </span>
            <span class="text-white/20 text-[10px]">|</span>
            <div class="flex items-center gap-2.5">
              <button
                v-for="pool in SONG_POOLS"
                :key="pool.id"
                type="button"
                class="text-[11px] transition"
                :class="
                  player.fmSongPoolId === pool.id
                    ? 'text-white font-semibold'
                    : 'text-white/45 hover:text-white/75'
                "
                @click="player.setFmSongPool(pool.id)"
              >
                {{ pool.label }}
              </button>
            </div>
          </div>

          <div class="flex items-center gap-1 shrink-0">
            <button
              type="button"
              :disabled="player.fmLoading"
              class="p-1.5 rounded-full text-white/55 hover:text-white active:rotate-180 transition"
              title="换一批"
              @click="player.loadPersonalFm({ autoPlay: player.isPersonalFm, action: 'play' })"
            >
              <RefreshCw class="h-3.5 w-3.5" :class="{ 'animate-spin': player.fmLoading }" :stroke-width="1.8" />
            </button>
            <button
              type="button"
              class="inline-flex items-center gap-0.5 rounded-full bg-white/10 hover:bg-white/16 px-2.5 py-1 text-[10px] font-medium text-white/85 transition"
              @click="router.push('/fm')"
            >
              <span>完整电台</span>
              <ArrowUpRight class="h-3 w-3" />
            </button>
          </div>
        </div>

        <!-- Stage Center: Vinyl-Peek Cover + Track Metadata + Monochrome Transport (Swipe Left/Right to Skip) -->
        <div
          v-if="player.fmLoading && !activeFmTrack"
          class="py-7 flex items-center justify-center gap-2 text-xs text-white/65"
        >
          <Loader2 class="h-4 w-4 animate-spin" />
          正在调频...
        </div>

        <div
          v-else
          data-swipe-ignore
          class="relative touch-pan-y select-none"
          v-bind="fmStageSwipe.handlers"
        >
          <div
            :style="{
              transform: fmStageSwipe.offset.value
                ? `translate3d(${fmStageSwipe.offset.value * 0.6}px, 0, 0)`
                : undefined,
              opacity: fmStageSwipe.offset.value
                ? Math.max(0.45, 1 - Math.abs(fmStageSwipe.offset.value) / 160)
                : 1,
              transition: fmStageSwipe.isDragging.value
                ? 'none'
                : 'transform 0.34s cubic-bezier(0.22, 1, 0.36, 1), opacity 0.25s ease',
            }"
          >
            <Transition :name="fmTransition" mode="out-in">
              <div
                :key="activeFmTrack?.id || 'fm-empty'"
                class="flex items-center gap-5"
              >
                <!-- Album Sleeve + Subtle Peeking Vinyl Disc -->
                <div
                  class="relative h-[86px] w-[104px] shrink-0 cursor-pointer group"
                  @click="handleFmPlayToggle"
                >
                  <!-- Vinyl Disc (slides out smoothly when playing) -->
                  <div
                    class="absolute top-1 right-0 h-[78px] w-[78px] rounded-full bg-[#09090b] border border-white/15 shadow-lg flex items-center justify-center transition-all duration-500"
                    :class="isFmPlaying ? 'translate-x-1.5 opacity-100' : '-translate-x-2.5 opacity-80'"
                    style="
                      transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1);
                      background-image: repeating-radial-gradient(
                        circle at center,
                        rgba(255, 255, 255, 0.045) 0px,
                        rgba(255, 255, 255, 0.045) 1px,
                        transparent 2px,
                        transparent 5px
                      );
                    "
                  >
                    <div
                      class="h-full w-full rounded-full flex items-center justify-center"
                      :class="isFmPlaying ? 'animate-vinyl' : ''"
                    >
                      <div class="h-6 w-6 rounded-full bg-white/15 border border-white/25 flex items-center justify-center">
                        <div class="h-1.5 w-1.5 rounded-full bg-black/70"></div>
                      </div>
                    </div>
                  </div>

                  <!-- Square Cover -->
                  <div
                    class="relative z-10 h-[86px] w-[86px] rounded-[16px] overflow-hidden shadow-2xl ring-1 ring-white/20 bg-black/40 transition-transform duration-300 group-active:scale-95"
                  >
                    <img
                      :src="activeFmTrack?.cover || '/logo.png'"
                      alt="FM cover"
                      class="h-full w-full object-cover"
                      @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
                    />
                  </div>
                </div>

                <!-- Track Info & Minimalist Controls -->
                <div class="min-w-0 flex-1 space-y-3">
                  <div class="min-w-0">
                    <div class="text-[10px] font-medium tracking-[0.06em] text-white/55">
                      {{ currentModeMeta.title }}
                    </div>
                    <h2 class="mt-0.5 text-[16px] font-semibold text-white tracking-tight truncate">
                      {{ activeFmTrack?.title || '点击开启随心漫游' }}
                    </h2>
                    <p class="mt-0.5 text-xs text-white/65 truncate">
                      <button
                        v-if="activeFmTrack?.artist"
                        type="button"
                        data-fm-no-swipe
                        class="hover:underline"
                        @click="player.openArtist(activeFmTrack.artist)"
                      >
                        {{ activeFmTrack.artist }}
                      </button>
                      <span v-else>个性化推荐电台</span>
                    </p>
                  </div>

                  <!-- Monochrome Transport Bar -->
                  <div class="flex items-center gap-2.5" data-fm-no-swipe>
                    <button
                      type="button"
                      class="h-9 w-9 rounded-full bg-white text-[#111114] flex items-center justify-center shadow-md active:scale-90 transition shrink-0"
                      :title="isFmPlaying ? '暂停' : '播放'"
                      @click="handleFmPlayToggle"
                    >
                      <Pause v-if="isFmPlaying" class="h-4 w-4 fill-current" />
                      <Play v-else class="h-4 w-4 fill-current ml-0.5" />
                    </button>

                    <button
                      type="button"
                      class="h-8 w-8 rounded-full bg-white/10 hover:bg-white/18 flex items-center justify-center text-white/85 active:scale-90 transition"
                      title="下一首"
                      @click="handleFmNext"
                    >
                      <SkipForward class="h-3.5 w-3.5" :stroke-width="1.9" />
                    </button>

                    <button
                      type="button"
                      class="relative h-8 w-8 rounded-full bg-white/10 hover:bg-white/18 flex items-center justify-center active:scale-90 transition"
                      :class="isFmTrackFav ? 'text-rose-400' : 'text-white/75'"
                      title="红心收藏"
                      @click="handleFmFavToggle"
                    >
                      <span v-if="fmHeartPopping" class="heart-burst-ring"></span>
                      <Heart
                        class="h-3.5 w-3.5"
                        :class="{ 'fill-current': isFmTrackFav, 'animate-heart-pop': fmHeartPopping }"
                        :stroke-width="1.9"
                      />
                    </button>

                    <button
                      type="button"
                      class="h-8 w-8 rounded-full bg-white/10 hover:bg-white/18 flex items-center justify-center text-white/65 active:scale-90 transition"
                      title="不喜欢 / 切歌"
                      @click="activeFmTrack && player.dislikeFmTrack(activeFmTrack)"
                    >
                      <HeartOff class="h-3.5 w-3.5" :stroke-width="1.9" />
                    </button>
                  </div>
                </div>
              </div>
            </Transition>
          </div>
        </div>

        <!-- Stage Footer: Mode Switcher + Subtle Upcoming Queue -->
        <div class="pt-3 border-t border-white/10 space-y-2.5">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-1.5">
              <button
                v-for="mode in FM_MODES"
                :key="mode.id"
                type="button"
                class="rounded-full px-2.5 py-0.5 text-[11px] font-medium transition"
                :class="
                  player.fmMode === mode.id
                    ? 'bg-white text-[#111114]'
                    : 'bg-white/8 text-white/65 hover:text-white'
                "
                @click="player.setFmMode(mode.id)"
              >
                {{ mode.label }}
              </button>
            </div>
            <span class="text-[10px] text-white/40 tracking-wider uppercase">UP NEXT</span>
          </div>

          <div
            v-if="player.fmTracks.length > 1"
            data-swipe-ignore
            class="flex items-center gap-2 overflow-x-auto no-scrollbar"
          >
            <button
              v-for="track in player.fmTracks.slice(0, 6)"
              :key="track.id"
              type="button"
              class="shrink-0 flex items-center gap-2 rounded-full pr-3 pl-1 py-1 max-w-[162px] transition active:scale-95"
              :class="
                activeFmTrack?.id === track.id
                  ? 'bg-white/18 ring-1 ring-white/30'
                  : 'bg-white/[0.07] hover:bg-white/[0.12]'
              "
              @click="player.playFmTrack(track)"
            >
              <img
                :src="track.cover || '/logo.png'"
                alt="cover"
                class="h-6 w-6 rounded-full object-cover shrink-0"
                @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
              />
              <span class="text-[11px] font-medium text-white/90 truncate">{{ track.title }}</span>
            </button>
          </div>
        </div>
      </div>
    </section>

    <!-- Swiss Gallery Pair: Daily Recommend & My Favorites -->
    <section class="grid grid-cols-2 gap-3">
      <!-- Daily Recommend (Typographic Calendar Card) -->
      <div
        role="button"
        tabindex="0"
        class="group echo-card echo-pressable rounded-[24px] p-4 h-[132px] flex flex-col justify-between text-left cursor-pointer hover:shadow-md"
        @click="openDailyRecommend"
        @keyup.enter="openDailyRecommend"
      >
        <div class="flex items-start justify-between">
          <div class="flex items-baseline gap-1 transition-transform duration-300 group-hover:translate-x-0.5">
            <span class="text-[36px] font-extralight tracking-tighter leading-none tabular-nums echo-text">
              {{ todayNumber }}
            </span>
            <span class="text-[10px] font-semibold tracking-[0.12em] echo-muted uppercase">
              {{ todayMonthShort }}
            </span>
          </div>

          <button
            type="button"
            class="h-8 w-8 rounded-full echo-ink-btn flex items-center justify-center shrink-0 active:scale-85 group-hover:scale-105 transition-transform duration-200"
            title="直接播放每日推荐第一首"
            @click.stop="quickPlayDailyRecommend"
          >
            <Loader2 v-if="quickPlayingDaily" class="h-3.5 w-3.5 animate-spin" />
            <Play v-else class="h-3.5 w-3.5 fill-current ml-0.5" />
          </button>
        </div>

        <div>
          <div class="text-[15px] font-semibold tracking-tight echo-text">每日推荐</div>
          <div class="mt-0.5 text-[11px] echo-muted truncate">为你量身定制</div>
        </div>
      </div>

      <!-- My Favorites (Artwork Collage Gallery Card) -->
      <div
        role="button"
        tabindex="0"
        class="group echo-card echo-pressable rounded-[24px] p-4 h-[132px] flex flex-col justify-between text-left cursor-pointer hover:shadow-md"
        @click="openMyFavorites"
        @keyup.enter="openMyFavorites"
      >
        <div class="flex items-start justify-between">
          <!-- Real Cover Stack (subtly fans out on hover) -->
          <div v-if="favCoverStack.length > 0" class="flex items-center -space-x-2.5 pt-0.5">
            <img
              v-for="(cover, idx) in favCoverStack"
              :key="idx"
              :src="cover"
              alt=""
              class="h-9 w-9 rounded-[10px] object-cover ring-2 ring-[var(--bg-card)] shadow-xs transition-transform duration-300"
              :class="
                idx === 0
                  ? 'group-hover:-rotate-6 group-hover:-translate-x-0.5'
                  : idx === 1
                    ? 'group-hover:-translate-y-0.5'
                    : 'group-hover:rotate-6 group-hover:translate-x-0.5'
              "
              @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
            />
          </div>
          <div v-else class="h-9 w-9 rounded-full echo-tonal flex items-center justify-center text-rose-500">
            <Heart class="h-[18px] w-[18px] fill-current" />
          </div>

          <button
            type="button"
            class="h-8 w-8 rounded-full echo-ink-btn flex items-center justify-center shrink-0 active:scale-85 group-hover:scale-105 transition-transform duration-200"
            title="直接播放我喜欢第一首"
            @click.stop="quickPlayFavorites"
          >
            <Loader2 v-if="quickPlayingFav" class="h-3.5 w-3.5 animate-spin" />
            <Play v-else class="h-3.5 w-3.5 fill-current ml-0.5" />
          </button>
        </div>

        <div>
          <div class="flex items-center gap-1.5">
            <span class="text-[15px] font-semibold tracking-tight echo-text">我喜欢</span>
            <Heart class="h-3.5 w-3.5 text-rose-500 fill-current shrink-0" />
          </div>
          <div class="mt-0.5 text-[11px] echo-muted tabular-nums truncate">
            {{ library.favorites.length > 0 ? `${library.favorites.length} 首红心` : '云端红心收藏' }}
          </div>
        </div>
      </div>
    </section>

    <!-- Architectural 3-Slot Utility Dock: Local Music | Play History | Playlist Import -->
    <section
      class="rounded-[22px] echo-tonal grid grid-cols-3 divide-x divide-black/[0.06] dark:divide-white/[0.07]"
    >
      <button
        type="button"
        class="relative py-3.5 px-2 flex flex-col items-center justify-center text-center active:opacity-65 transition"
        @click="openLibrarySection('local')"
      >
        <span
          v-if="downloads.activeTasks.length > 0"
          class="absolute top-2.5 right-3 h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse"
        ></span>
        <HardDriveDownload class="h-[18px] w-[18px] echo-text mb-1.5" :stroke-width="1.6" />
        <span class="text-[12px] font-semibold echo-text">本地音乐</span>
        <span class="mt-0.5 text-[10px] echo-muted tabular-nums">
          {{
            downloads.activeTasks.length > 0
              ? `下载中 ${downloads.activeTasks.length}`
              : `${totalLocalCount} 首`
          }}
        </span>
      </button>

      <button
        type="button"
        class="py-3.5 px-2 flex flex-col items-center justify-center text-center active:opacity-65 transition"
        @click="openLibrarySection('history')"
      >
        <History class="h-[18px] w-[18px] echo-text mb-1.5" :stroke-width="1.6" />
        <span class="text-[12px] font-semibold echo-text">播放历史</span>
        <span class="mt-0.5 text-[10px] echo-muted tabular-nums">{{ library.history.length }} 首</span>
      </button>

      <button
        type="button"
        class="py-3.5 px-2 flex flex-col items-center justify-center text-center active:opacity-65 transition"
        @click="showImportModal = true"
      >
        <FolderInput class="h-[18px] w-[18px] echo-text mb-1.5" :stroke-width="1.6" />
        <span class="text-[12px] font-semibold echo-text">歌单导入</span>
        <span class="mt-0.5 text-[10px] echo-muted">跨平台迁移</span>
      </button>
    </section>

    <!-- Borderless Editorial Recent Plays (Fills Lower Viewport Purposefully) -->
    <section v-if="recentHistoryPreview.length > 0" class="space-y-1.5">
      <div class="flex items-center justify-between pb-1">
        <h2 class="text-[13px] font-semibold tracking-[0.02em] echo-subtext">最近播放</h2>
        <button
          type="button"
          class="inline-flex items-center gap-0.5 text-[11px] font-medium echo-muted hover:echo-text transition"
          @click="openLibrarySection('history')"
        >
          <span>全部</span>
          <ChevronRight class="h-3.5 w-3.5" />
        </button>
      </div>

      <div class="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
        <button
          v-for="track in recentHistoryPreview"
          :key="track.id"
          type="button"
          class="w-full py-2.5 flex items-center gap-3 text-left active:opacity-70 transition"
          @click="playRecentTrack(track)"
        >
          <img
            :src="track.cover || '/logo.png'"
            :alt="track.title"
            loading="lazy"
            class="h-11 w-11 rounded-[10px] object-cover shrink-0 ring-1 ring-black/[0.05] dark:ring-white/[0.08]"
            @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
          />
          <div class="min-w-0 flex-1">
            <div
              class="text-[14px] font-medium tracking-tight truncate"
              :class="isTrackPlaying(track) ? 'echo-accent-text font-semibold' : 'echo-text'"
            >
              {{ track.title }}
            </div>
            <div class="mt-0.5 text-[12px] echo-muted truncate">{{ track.artist }}</div>
          </div>
          <div v-if="isTrackPlaying(track) && player.isPlaying" class="echo-eq shrink-0 pr-0.5">
            <span class="echo-eq-bar echo-accent-bg"></span>
            <span class="echo-eq-bar echo-accent-bg"></span>
            <span class="echo-eq-bar echo-accent-bg"></span>
          </div>
          <Play
            v-else
            class="h-3.5 w-3.5 shrink-0"
            :class="isTrackPlaying(track) ? 'echo-accent-text fill-current' : 'echo-muted opacity-50'"
          />
        </button>
      </div>
    </section>

    <!-- Detail Sheet -->
    <PlaylistDetailSheet
      :open="sheetOpen"
      :title="sheetTitle"
      :subtitle="sheetSubtitle"
      :cover="sheetCover"
      :tracks="sheetTracks"
      :loading="sheetLoading"
      @close="sheetOpen = false"
    />

    <!-- Playlist Import Modal -->
    <ImportPlaylistModal :open="showImportModal" @close="showImportModal = false" />
  </div>
</template>
