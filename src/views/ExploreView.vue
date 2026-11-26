<script setup lang="ts">
import { onMounted, ref } from 'vue';
import { Search, X, Flame, Clock, Trash2, Loader2 } from 'lucide-vue-next';
import {
  getAlbumTracks,
  getPlaylistDetail,
  getRankings,
  getRankingTracks,
  searchAlbums,
  searchArtists,
  searchPlaylists,
  searchSongs,
} from '@/services/kugouApi';
import { usePlayerStore } from '@/stores/player';
import SongRowCard from '@/components/SongRowCard.vue';
import PlaylistDetailSheet from '@/components/PlaylistDetailSheet.vue';
import type { AlbumItem, ArtistItem, Playlist, RankingItem, Track } from '@/types/music';

const player = usePlayerStore();

const HOT_KEYWORDS = [
  '周杰伦',
  '林俊杰',
  '陈奕迅',
  '陶喆',
  '纯音乐',
  '邓紫棋',
  '郭顶',
  '国风',
  '孙燕姿',
  'CityPop',
];

const HISTORY_KEY = 'echo_search_history_v1';

const keyword = ref('');
const activeTab = ref<'song' | 'playlist' | 'album' | 'artist'>('song');
const isSearching = ref(false);
const hasSearched = ref(false);

const songResults = ref<Track[]>([]);
const playlistResults = ref<Playlist[]>([]);
const albumResults = ref<AlbumItem[]>([]);
const artistResults = ref<ArtistItem[]>([]);
const rankings = ref<RankingItem[]>([]);
const loadingRankings = ref(false);

const searchHistory = ref<string[]>([]);
try {
  const saved = localStorage.getItem(HISTORY_KEY);
  if (saved) searchHistory.value = JSON.parse(saved);
} catch {
  // ignore
}

// Detail sheet state
const sheetOpen = ref(false);
const sheetTitle = ref('');
const sheetSubtitle = ref('');
const sheetCover = ref('');
const sheetTracks = ref<Track[]>([]);
const sheetLoading = ref(false);

function recordKeyword(kw: string) {
  const clean = kw.trim();
  if (!clean) return;
  searchHistory.value = [clean, ...searchHistory.value.filter((k) => k !== clean)].slice(0, 12);
  localStorage.setItem(HISTORY_KEY, JSON.stringify(searchHistory.value));
}

function clearSearchHistory() {
  searchHistory.value = [];
  localStorage.removeItem(HISTORY_KEY);
}

async function runSearch(customKw?: string) {
  if (typeof customKw === 'string') keyword.value = customKw;
  const kw = keyword.value.trim();
  if (!kw) return;

  recordKeyword(kw);
  hasSearched.value = true;
  isSearching.value = true;

  try {
    if (activeTab.value === 'song') {
      songResults.value = await searchSongs(kw, 1, 35);
    } else if (activeTab.value === 'playlist') {
      playlistResults.value = await searchPlaylists(kw, 1);
    } else if (activeTab.value === 'album') {
      albumResults.value = await searchAlbums(kw, 1);
    } else if (activeTab.value === 'artist') {
      artistResults.value = await searchArtists(kw);
    }
  } catch {
    player.showToast('搜索请求失败，请检查网络连接');
  } finally {
    isSearching.value = false;
  }
}

function switchTab(tab: 'song' | 'playlist' | 'album' | 'artist') {
  activeTab.value = tab;
  if (keyword.value.trim()) {
    runSearch();
  }
}

function resetSearch() {
  keyword.value = '';
  hasSearched.value = false;
}

async function openRanking(r: RankingItem) {
  sheetTitle.value = r.name;
  sheetSubtitle.value = r.updateFrequency;
  sheetCover.value = r.cover;
  sheetTracks.value = [];
  sheetOpen.value = true;
  sheetLoading.value = true;
  try {
    const res = await getRankingTracks(r.rankId);
    sheetTracks.value = res.tracks;
  } finally {
    sheetLoading.value = false;
  }
}

async function openPlaylist(pl: Playlist) {
  sheetTitle.value = pl.name;
  sheetSubtitle.value = pl.description;
  sheetCover.value = pl.cover;
  sheetTracks.value = [];
  sheetOpen.value = true;
  sheetLoading.value = true;
  try {
    const res = await getPlaylistDetail(pl.id);
    sheetTracks.value = res.tracks || [];
  } finally {
    sheetLoading.value = false;
  }
}

async function openAlbum(al: AlbumItem) {
  sheetTitle.value = al.name;
  sheetSubtitle.value = `${al.singerName} ${al.publishTime ? '· ' + al.publishTime : ''}`;
  sheetCover.value = al.cover;
  sheetTracks.value = [];
  sheetOpen.value = true;
  sheetLoading.value = true;
  try {
    sheetTracks.value = await getAlbumTracks(al.albumId);
  } finally {
    sheetLoading.value = false;
  }
}

onMounted(async () => {
  loadingRankings.value = true;
  try {
    rankings.value = await getRankings();
  } finally {
    loadingRankings.value = false;
  }
});
</script>

<template>
  <div class="px-4 pt-3 pb-8 space-y-5">
    <!-- Search Input Bar -->
    <form class="flex items-center gap-2" @submit.prevent="runSearch()">
      <div class="relative flex-1">
        <Search class="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 echo-muted" />
        <input
          v-model="keyword"
          type="search"
          placeholder="搜索歌曲、歌单、专辑、歌手..."
          class="w-full rounded-2xl echo-card pl-10 pr-9 py-2.5 text-sm echo-text outline-none focus:ring-2 focus:ring-[var(--accent)]"
        />
        <button
          v-if="keyword"
          type="button"
          class="absolute right-2.5 top-1/2 -translate-y-1/2 p-1 echo-muted"
          @click="resetSearch"
        >
          <X class="h-4 w-4" />
        </button>
      </div>
      <button
        type="submit"
        class="rounded-2xl px-4 py-2.5 text-sm font-semibold text-white echo-accent-bg shrink-0 active:scale-95 transition"
      >
        搜索
      </button>
    </form>

    <!-- Discovery Hub when not searching -->
    <template v-if="!hasSearched">
      <!-- Search History -->
      <section v-if="searchHistory.length > 0" class="space-y-2.5">
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-1.5 text-xs font-semibold echo-subtext">
            <Clock class="h-3.5 w-3.5" />
            <span>最近搜索</span>
          </div>
          <button
            type="button"
            class="p-1 echo-muted"
            title="清空历史"
            @click="clearSearchHistory"
          >
            <Trash2 class="h-3.5 w-3.5" />
          </button>
        </div>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="item in searchHistory"
            :key="item"
            type="button"
            class="rounded-xl echo-card px-3 py-1.5 text-xs echo-text active:scale-95 transition"
            @click="runSearch(item)"
          >
            {{ item }}
          </button>
        </div>
      </section>

      <!-- Hot Search Pills -->
      <section class="space-y-2.5">
        <div class="flex items-center gap-1.5 text-xs font-semibold echo-subtext">
          <Flame class="h-3.5 w-3.5 echo-accent-text" />
          <span>热门探索</span>
        </div>
        <div class="flex flex-wrap gap-2">
          <button
            v-for="(kw, idx) in HOT_KEYWORDS"
            :key="kw"
            type="button"
            class="rounded-xl echo-card px-3 py-1.5 text-xs font-medium echo-text flex items-center gap-1.5 active:scale-95 transition"
            @click="runSearch(kw)"
          >
            <span
              class="text-[11px] font-bold"
              :class="idx < 3 ? 'echo-accent-text' : 'echo-muted'"
            >
              {{ idx + 1 }}
            </span>
            <span>{{ kw }}</span>
          </button>
        </div>
      </section>

      <!-- Full Rankings Matrix -->
      <section class="space-y-3">
        <h2 class="text-base font-bold echo-text">官方巅峰榜单</h2>
        <div v-if="loadingRankings" class="py-10 flex justify-center">
          <Loader2 class="h-6 w-6 animate-spin echo-accent-text" />
        </div>
        <div v-else class="space-y-2.5">
          <div
            v-for="r in rankings.slice(0, 10)"
            :key="r.rankId"
            class="echo-card rounded-2xl p-3 flex items-center gap-3.5 cursor-pointer active:scale-[0.985] transition"
            @click="openRanking(r)"
          >
            <img
              :src="r.cover"
              :alt="r.name"
              loading="lazy"
              class="h-16 w-16 rounded-xl object-cover shrink-0"
              @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
            />
            <div class="min-w-0 flex-1">
              <div class="flex items-center justify-between">
                <h3 class="text-sm font-bold echo-text truncate">{{ r.name }}</h3>
                <span class="text-[10px] echo-muted shrink-0">{{ r.updateFrequency }}</span>
              </div>
              <div v-if="r.topPreview?.length" class="mt-1.5 space-y-0.5">
                <p
                  v-for="(line, i) in r.topPreview"
                  :key="i"
                  class="text-xs echo-subtext truncate"
                >
                  <span class="font-semibold echo-text mr-1">{{ i + 1 }}.</span>{{ line }}
                </p>
              </div>
              <p v-else class="mt-1 text-xs echo-subtext line-clamp-1">
                点击查看完整榜单热门曲目
              </p>
            </div>
          </div>
        </div>
      </section>
    </template>

    <!-- Multi-dimensional Search Results -->
    <template v-else>
      <div class="flex items-center gap-2 border-b border-black/5 dark:border-white/5 pb-2">
        <button
          v-for="t in [
            { id: 'song', label: '单曲' },
            { id: 'playlist', label: '歌单' },
            { id: 'album', label: '专辑' },
            { id: 'artist', label: '歌手' },
          ]"
          :key="t.id"
          type="button"
          class="rounded-xl px-3.5 py-1.5 text-xs font-semibold transition"
          :class="
            activeTab === t.id
              ? 'echo-accent-bg text-white'
              : 'echo-card echo-subtext'
          "
          @click="switchTab(t.id as any)"
        >
          {{ t.label }}
        </button>
      </div>

      <div v-if="isSearching" class="py-16 flex flex-col items-center echo-subtext">
        <Loader2 class="h-7 w-7 animate-spin echo-accent-text" />
        <span class="mt-2 text-xs">正在检索「{{ keyword }}」...</span>
      </div>

      <!-- Songs Tab -->
      <div v-else-if="activeTab === 'song'" class="space-y-2">
        <SongRowCard
          v-for="(track, idx) in songResults"
          :key="track.id + '-' + idx"
          :track="track"
          :index="idx"
          @play="(t) => player.playTrack(t, songResults)"
        />
        <p v-if="songResults.length === 0" class="py-12 text-center text-sm echo-muted">
          未找到匹配的单曲
        </p>
      </div>

      <!-- Playlists Tab -->
      <div v-else-if="activeTab === 'playlist'" class="space-y-2.5">
        <div
          v-for="pl in playlistResults"
          :key="pl.id"
          class="echo-card rounded-2xl p-2.5 flex items-center gap-3 cursor-pointer active:scale-[0.99]"
          @click="openPlaylist(pl)"
        >
          <img
            :src="pl.cover"
            class="h-14 w-14 rounded-xl object-cover shrink-0"
            alt="cover"
            @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
          />
          <div class="min-w-0 flex-1">
            <h4 class="text-sm font-semibold echo-text truncate">{{ pl.name }}</h4>
            <p class="mt-0.5 text-xs echo-subtext truncate">
              {{ pl.trackCount }} 首 · {{ pl.creator }}
            </p>
          </div>
        </div>
      </div>

      <!-- Albums Tab -->
      <div v-else-if="activeTab === 'album'" class="grid grid-cols-2 gap-3">
        <div
          v-for="al in albumResults"
          :key="al.albumId"
          class="echo-card rounded-2xl p-2.5 cursor-pointer active:scale-[0.98]"
          @click="openAlbum(al)"
        >
          <img
            :src="al.cover"
            class="aspect-square w-full rounded-xl object-cover"
            alt="album"
            @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
          />
          <h4 class="mt-2 text-xs font-bold echo-text truncate">{{ al.name }}</h4>
          <p class="text-[11px] echo-subtext truncate">
            {{ al.singerName }} {{ al.publishTime ? '· ' + al.publishTime : '' }}
          </p>
        </div>
      </div>

      <!-- Artists Tab -->
      <div v-else-if="activeTab === 'artist'" class="space-y-2.5">
        <div
          v-for="ar in artistResults"
          :key="ar.name"
          class="echo-card rounded-2xl p-3 flex items-center gap-3 cursor-pointer"
          @click="player.openArtist(ar.name)"
        >
          <img
            :src="ar.avatar"
            class="h-12 w-12 rounded-full object-cover shrink-0"
            alt="artist"
          />
          <div class="flex-1 min-w-0">
            <h4 class="text-sm font-bold echo-text truncate">{{ ar.name }}</h4>
            <p class="text-xs echo-subtext">点击查看热门代表作</p>
          </div>
        </div>
      </div>
    </template>

    <PlaylistDetailSheet
      :open="sheetOpen"
      :title="sheetTitle"
      :subtitle="sheetSubtitle"
      :cover="sheetCover"
      :tracks="sheetTracks"
      :loading="sheetLoading"
      @close="sheetOpen = false"
    />
  </div>
</template>
