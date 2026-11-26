<script setup lang="ts">
import { computed, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import {
  Search,
  Play,
  Pause,
  BarChart3,
  Heart,
  HeartOff,
  RefreshCw,
  FolderInput,
  SkipForward,
  ChevronRight,
  Loader2,
  Sun,
  Moon,
  Radio,
} from 'lucide-vue-next';
import {
  getDailyRecommendations,
  getPlaylistDetail,
  getRankings,
  getRankingTracks,
  getRecommendedPlaylists,
} from '@/services/kugouApi';
import type { PersonalFmMode, PersonalFmPoolId } from '@/services/kugouConceptNative';
import { useLibraryStore } from '@/stores/library';
import { usePlayerStore } from '@/stores/player';
import { useSettingsStore } from '@/stores/settings';
import PlaylistDetailSheet from '@/components/PlaylistDetailSheet.vue';
import ImportPlaylistModal from '@/components/ImportPlaylistModal.vue';
import type { Playlist, RankingItem, Track } from '@/types/music';

const router = useRouter();
const library = useLibraryStore();
const player = usePlayerStore();
const settings = useSettingsStore();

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

const recommendedPlaylists = ref<Playlist[]>([]);
const rankings = ref<RankingItem[]>([]);
const showImportModal = ref(false);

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

function handleFmPlayToggle() {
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
  player.showToast(nextLiked ? '❤️ 已加入我喜欢并优化 FM 推荐' : '已取消红心');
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

const todayNumber = computed(() => new Date().getDate());

const greetingText = computed(() => {
  const hour = new Date().getHours();
  const nick = settings.userProfile?.nickname || 'Echo 听友';
  if (hour < 6) return `Hi, ${nick} 夜深了`;
  if (hour < 12) return `Hi, ${nick} 上午好`;
  if (hour < 18) return `Hi, ${nick} 下午好`;
  return `Hi, ${nick} 晚上好`;
});

async function openDailyRecommend() {
  sheetTitle.value = '每日推荐 · 为你量身定制';
  sheetSubtitle.value = `${new Date().getMonth() + 1}月${todayNumber.value}日 · 根据概念审美甄选今日好歌`;
  sheetCover.value = activeFmTrack.value?.cover || '/logo.png';
  sheetTracks.value = [];
  sheetOpen.value = true;
  sheetLoading.value = true;
  try {
    const list = await getDailyRecommendations();
    sheetTracks.value = list;
    if (list[0]?.cover) sheetCover.value = list[0].cover;
  } finally {
    sheetLoading.value = false;
  }
}

async function openTopRanking() {
  let target = rankings.value[0];
  if (!target) {
    try {
      rankings.value = await getRankings();
      target = rankings.value[0];
    } catch {
      // ignore
    }
  }
  const rankId = target?.rankId || 8888;
  sheetTitle.value = target?.name || '酷狗 TOP500';
  sheetSubtitle.value = target?.updateFrequency || '实时热门趋势';
  sheetCover.value = target?.cover || '/logo.png';
  sheetTracks.value = [];
  sheetOpen.value = true;
  sheetLoading.value = true;
  try {
    const detail = await getRankingTracks(rankId);
    sheetTracks.value = detail.tracks;
    if (detail.info.cover) sheetCover.value = detail.info.cover;
  } finally {
    sheetLoading.value = false;
  }
}

async function openPlaylist(pl: Playlist) {
  sheetTitle.value = pl.name;
  sheetSubtitle.value = pl.description || `由 ${pl.creator} 整理`;
  sheetCover.value = pl.cover;
  sheetTracks.value = [];
  sheetOpen.value = true;
  sheetLoading.value = true;
  try {
    const detail = await getPlaylistDetail(pl.id);
    sheetTracks.value = detail.tracks || [];
  } finally {
    sheetLoading.value = false;
  }
}

function toggleQuickDark() {
  settings.themeMode = settings.themeMode === 'dark' ? 'light' : 'dark';
}

function formatCount(n?: number): string {
  if (!n) return '';
  if (n >= 10000) return `${(n / 10000).toFixed(1)}万`;
  return String(n);
}

onMounted(async () => {
  if (player.fmTracks.length === 0) {
    player.loadPersonalFm({ autoPlay: false });
  }
  getRecommendedPlaylists()
    .then((res) => {
      recommendedPlaylists.value = res;
    })
    .catch(() => {});
  getRankings()
    .then((res) => {
      rankings.value = res;
    })
    .catch(() => {});
});
</script>

<template>
  <div class="px-4 pt-3 pb-8 space-y-6">
    <!-- Top Bar: Avatar + Search Bar + Theme Quick Switch -->
    <div class="flex items-center gap-2.5">
      <button
        type="button"
        class="flex items-center gap-2 rounded-full echo-card pl-1.5 pr-3 py-1 shrink-0"
        @click="router.push('/settings')"
      >
        <img
          :src="settings.userProfile?.avatar || '/logo.png'"
          alt="avatar"
          class="h-7 w-7 rounded-full object-cover"
        />
        <span
          class="text-[11px] font-bold px-1.5 py-0.5 rounded"
          style="background-color: var(--vip-bg); color: var(--vip-text)"
        >
          {{ settings.userProfile?.vipTypeLabel || '概念版' }}
        </span>
      </button>

      <button
        type="button"
        class="flex-1 flex items-center gap-2 rounded-full echo-card px-3.5 py-2 text-left text-xs echo-muted"
        @click="router.push('/explore')"
      >
        <Search class="h-3.5 w-3.5 shrink-0" />
        <span class="truncate">搜索音乐、歌手、歌单、歌词...</span>
      </button>

      <button
        type="button"
        class="h-9 w-9 rounded-full echo-card flex items-center justify-center echo-subtext shrink-0 active:scale-90 transition"
        title="切换深浅色"
        @click="toggleQuickDark"
      >
        <Moon v-if="settings.themeMode !== 'dark'" class="h-4 w-4" />
        <Sun v-else class="h-4 w-4 text-amber-400" />
      </button>
    </div>

    <!-- EchoMusic Signature Greeting -->
    <div>
      <h1 class="text-2xl font-extrabold tracking-tight echo-text">
        {{ greetingText }}
      </h1>
      <p class="mt-0.5 text-xs echo-subtext">由此开启好心情 ~</p>
    </div>

    <!-- 2x2 Concept Quick Bento Cards -->
    <div class="grid grid-cols-2 gap-3">
      <!-- Daily Recommend -->
      <div
        class="echo-card rounded-2xl p-3.5 flex items-center justify-between cursor-pointer active:scale-[0.98] transition"
        @click="openDailyRecommend"
      >
        <div class="flex items-center gap-2.5 min-w-0">
          <div
            class="h-11 w-11 rounded-xl flex flex-col items-center justify-center text-white font-extrabold shrink-0 shadow-xs"
            style="background-color: var(--accent)"
          >
            <span class="text-[9px] font-medium opacity-85 leading-none">DAY</span>
            <span class="text-base leading-tight">{{ todayNumber }}</span>
          </div>
          <div class="min-w-0">
            <div class="text-sm font-bold echo-text truncate">每日推荐</div>
            <div class="text-[11px] echo-subtext truncate">为你量身定制</div>
          </div>
        </div>
        <div class="h-7 w-7 rounded-lg echo-accent-soft flex items-center justify-center echo-accent-text shrink-0">
          <Play class="h-3.5 w-3.5 fill-current" />
        </div>
      </div>

      <!-- Rankings -->
      <div
        class="echo-card rounded-2xl p-3.5 flex items-center justify-between cursor-pointer active:scale-[0.98] transition"
        @click="openTopRanking"
      >
        <div class="flex items-center gap-2.5 min-w-0">
          <div
            class="h-11 w-11 rounded-xl flex items-center justify-center text-white text-xs font-black shrink-0 bg-sky-500 shadow-xs"
          >
            TOP
          </div>
          <div class="min-w-0">
            <div class="text-sm font-bold echo-text truncate">排行榜</div>
            <div class="text-[11px] echo-subtext truncate">实时热门趋势</div>
          </div>
        </div>
        <BarChart3 class="h-4 w-4 echo-muted shrink-0" />
      </div>

      <!-- My Favorites ("我喜欢") -->
      <div
        class="echo-card rounded-2xl p-3.5 flex items-center justify-between cursor-pointer active:scale-[0.98] transition"
        @click="openMyFavorites"
      >
        <div class="flex items-center gap-2.5 min-w-0">
          <div
            class="h-11 w-11 rounded-xl flex items-center justify-center text-white shrink-0 bg-rose-500 shadow-xs"
          >
            <Heart class="h-5 w-5 fill-current" />
          </div>
          <div class="min-w-0">
            <div class="text-sm font-bold echo-text truncate">我喜欢</div>
            <div class="text-[11px] echo-subtext truncate">
              {{ library.favorites.length > 0 ? `${library.favorites.length} 首红心` : '云端红心收藏' }}
            </div>
          </div>
        </div>
        <div class="h-7 w-7 rounded-lg bg-rose-500/12 flex items-center justify-center text-rose-500 shrink-0">
          <Play class="h-3.5 w-3.5 fill-current" />
        </div>
      </div>

      <!-- Playlist Import ("歌单导入") -->
      <div
        class="echo-card rounded-2xl p-3.5 flex items-center justify-between cursor-pointer active:scale-[0.98] transition"
        @click="showImportModal = true"
      >
        <div class="flex items-center gap-2.5 min-w-0">
          <div
            class="h-11 w-11 rounded-xl flex items-center justify-center text-white shrink-0 bg-violet-500 shadow-xs"
          >
            <FolderInput class="h-5 w-5" />
          </div>
          <div class="min-w-0">
            <div class="text-sm font-bold echo-text truncate">歌单导入</div>
            <div class="text-[11px] echo-subtext truncate">跨平台迁移</div>
          </div>
        </div>
        <ChevronRight class="h-4 w-4 echo-muted shrink-0" />
      </div>
    </div>

    <!-- Inline Native Personal FM ("私人 FM" moved into former Style Recommendations slot) -->
    <section class="space-y-3">
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-2">
          <Radio class="h-4 w-4 echo-accent-text" />
          <h2 class="text-base font-bold echo-text">私人 FM</h2>
          <button
            type="button"
            :disabled="player.fmLoading"
            class="p-1.5 rounded-full echo-muted active:rotate-180 transition-transform"
            title="换一批"
            @click="player.loadPersonalFm({ autoPlay: player.isPersonalFm, action: 'play' })"
          >
            <RefreshCw class="h-3.5 w-3.5" :class="{ 'animate-spin': player.fmLoading }" />
          </button>
        </div>
        <button
          type="button"
          class="inline-flex items-center gap-0.5 text-xs font-medium echo-subtext active:opacity-70"
          @click="router.push('/fm')"
        >
          完整电台
          <ChevronRight class="h-3.5 w-3.5" />
        </button>
      </div>

      <div class="rounded-3xl echo-surface p-3.5 space-y-3">
        <!-- Pool & Mode Switchers -->
        <div class="flex items-center justify-between gap-2 flex-wrap">
          <div class="inline-flex items-center rounded-xl echo-card p-0.5 gap-0.5">
            <button
              v-for="pool in SONG_POOLS"
              :key="pool.id"
              type="button"
              class="px-2.5 py-1 rounded-lg text-xs font-semibold transition"
              :class="
                player.fmSongPoolId === pool.id
                  ? 'echo-accent-soft echo-accent-text'
                  : 'echo-subtext'
              "
              @click="player.setFmSongPool(pool.id)"
            >
              {{ pool.label }}
            </button>
          </div>

          <div class="flex items-center gap-1">
            <button
              v-for="mode in FM_MODES"
              :key="mode.id"
              type="button"
              class="rounded-lg px-2 py-1 text-[11px] font-semibold transition"
              :class="
                player.fmMode === mode.id
                  ? 'echo-accent-bg text-white shadow-xs'
                  : 'echo-card echo-subtext'
              "
              @click="player.setFmMode(mode.id)"
            >
              {{ mode.label }}
            </button>
          </div>
        </div>

        <!-- Active FM Radio Card -->
        <div
          class="rounded-2xl p-3.5 text-white relative overflow-hidden"
          style="
            background: linear-gradient(135deg, #2b241d 0%, #3d3124 55%, #1d1915 100%);
          "
        >
          <div v-if="player.fmLoading && !activeFmTrack" class="py-6 flex items-center justify-center gap-2 text-xs text-white/75">
            <Loader2 class="h-4 w-4 animate-spin" />
            正在调频私人电台...
          </div>

          <div v-else class="flex items-center gap-3.5">
            <!-- Spinning Vinyl-like Cover -->
            <div
              class="relative h-18 w-18 rounded-2xl overflow-hidden shrink-0 shadow-lg cursor-pointer"
              @click="handleFmPlayToggle"
            >
              <img
                :src="activeFmTrack?.cover || '/logo.png'"
                alt="FM cover"
                class="h-full w-full object-cover"
                @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
              />
              <div class="absolute inset-0 bg-black/20 flex items-center justify-center">
                <Pause v-if="isFmPlaying" class="h-6 w-6 text-white fill-current drop-shadow" />
                <Play v-else class="h-6 w-6 text-white fill-current ml-0.5 drop-shadow" />
              </div>
            </div>

            <!-- Track Info + Controls -->
            <div class="min-w-0 flex-1 space-y-2">
              <div class="min-w-0">
                <div class="flex items-center gap-1.5">
                  <span class="rounded px-1.5 py-0.5 text-[10px] font-bold bg-white/15 text-amber-200 shrink-0">
                    {{ currentModeMeta.title }}
                  </span>
                  <h3 class="text-sm font-bold text-white truncate">
                    {{ activeFmTrack?.title || '点击开启随心漫游' }}
                  </h3>
                </div>
                <p class="mt-0.5 text-xs text-white/70 truncate">
                  <button
                    v-if="activeFmTrack?.artist"
                    type="button"
                    class="hover:underline"
                    @click="player.openArtist(activeFmTrack.artist)"
                  >
                    {{ activeFmTrack.artist }}
                  </button>
                  <span v-else>酷狗概念版原生个性化推荐</span>
                </p>
              </div>

              <!-- Quick Action Row -->
              <div class="flex items-center gap-2">
                <button
                  type="button"
                  class="h-8 w-8 rounded-full bg-white/12 flex items-center justify-center text-white/80 hover:bg-white/20 active:scale-90 transition"
                  title="不喜欢 / 切歌"
                  @click="activeFmTrack && player.dislikeFmTrack(activeFmTrack)"
                >
                  <HeartOff class="h-3.5 w-3.5" />
                </button>
                <button
                  type="button"
                  class="h-8 w-8 rounded-full bg-white/12 flex items-center justify-center hover:bg-white/20 active:scale-90 transition"
                  :class="isFmTrackFav ? 'text-rose-400' : 'text-white/80'"
                  title="红心收藏"
                  @click="handleFmFavToggle"
                >
                  <Heart class="h-3.5 w-3.5" :class="{ 'fill-current': isFmTrackFav }" />
                </button>
                <button
                  type="button"
                  class="h-8 px-3 rounded-full flex items-center gap-1 text-xs font-bold text-white shadow-sm active:scale-95 transition"
                  style="background-color: var(--accent)"
                  @click="handleFmPlayToggle"
                >
                  <Pause v-if="isFmPlaying" class="h-3.5 w-3.5 fill-current" />
                  <Play v-else class="h-3.5 w-3.5 fill-current" />
                  <span>{{ isFmPlaying ? '暂停' : '播放' }}</span>
                </button>
                <button
                  type="button"
                  class="h-8 w-8 rounded-full bg-white/12 flex items-center justify-center text-white/85 hover:bg-white/20 active:scale-90 transition"
                  title="下一首"
                  @click="player.playNext()"
                >
                  <SkipForward class="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          </div>
        </div>

        <!-- Upcoming FM Queue Preview -->
        <div
          v-if="player.fmTracks.length > 1"
          class="flex items-center gap-2.5 overflow-x-auto no-scrollbar pt-0.5"
        >
          <button
            v-for="track in player.fmTracks.slice(0, 6)"
            :key="track.id"
            type="button"
            class="shrink-0 flex items-center gap-2 rounded-xl echo-card pr-3 pl-1.5 py-1.5 max-w-[175px] active:scale-95 transition"
            :class="
              activeFmTrack?.id === track.id ? 'ring-1 ring-[var(--accent)]' : ''
            "
            @click="player.playFmTrack(track)"
          >
            <img
              :src="track.cover || '/logo.png'"
              alt="cover"
              class="h-8 w-8 rounded-lg object-cover shrink-0"
              @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
            />
            <div class="min-w-0 text-left">
              <div class="text-[11px] font-bold echo-text truncate">{{ track.title }}</div>
              <div class="text-[10px] echo-subtext truncate">{{ track.artist }}</div>
            </div>
          </button>
        </div>
      </div>
    </section>

    <!-- Recommended Playlists ("精选歌单") -->
    <section v-if="recommendedPlaylists.length > 0" class="space-y-3">
      <div class="flex items-center justify-between">
        <h2 class="text-base font-bold echo-text">精选概念歌单</h2>
        <button
          type="button"
          class="text-xs echo-subtext"
          @click="router.push('/explore')"
        >
          更多 &gt;
        </button>
      </div>

      <div class="grid grid-cols-3 gap-3">
        <div
          v-for="pl in recommendedPlaylists.slice(0, 6)"
          :key="pl.id"
          class="cursor-pointer group active:scale-[0.98] transition"
          @click="openPlaylist(pl)"
        >
          <div class="relative aspect-square w-full overflow-hidden rounded-2xl echo-card">
            <img
              :src="pl.cover"
              :alt="pl.name"
              loading="lazy"
              class="h-full w-full object-cover group-hover:scale-105 transition-transform duration-300"
              @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
            />
            <span
              v-if="pl.playCount"
              class="absolute top-1.5 right-1.5 rounded-full bg-black/45 backdrop-blur-xs px-2 py-0.5 text-[10px] text-white font-medium"
            >
              {{ formatCount(pl.playCount) }}
            </span>
          </div>
          <p class="mt-1.5 text-xs font-medium echo-text line-clamp-2 leading-snug">
            {{ pl.name }}
          </p>
        </div>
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
