<script setup lang="ts">
import { onActivated, onMounted, ref } from 'vue';
import { useRouter } from 'vue-router';
import { ArrowLeft, Search, X, Clock, Trash2, Loader2 } from 'lucide-vue-next';
import {
  getAlbumTracks,
  getPlaylistDetail,
  searchAlbums,
  searchArtists,
  searchPlaylists,
  searchSongs,
} from '@/services/kugouApi';
import { usePlayerStore } from '@/stores/player';
import SongRowCard from '@/components/SongRowCard.vue';
import PlaylistDetailSheet from '@/components/PlaylistDetailSheet.vue';
import type { AlbumItem, ArtistItem, Playlist, Track } from '@/types/music';

const router = useRouter();
const player = usePlayerStore();

const HISTORY_KEY = 'echo_search_history_v1';

const inputRef = ref<HTMLInputElement | null>(null);
const keyword = ref('');
const activeTab = ref<'song' | 'playlist' | 'album' | 'artist'>('song');
const isSearching = ref(false);
const hasSearched = ref(false);

const songResults = ref<Track[]>([]);
const playlistResults = ref<Playlist[]>([]);
const albumResults = ref<AlbumItem[]>([]);
const artistResults = ref<ArtistItem[]>([]);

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
  inputRef.value?.focus();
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

onMounted(() => {
  if (!hasSearched.value) inputRef.value?.focus();
});

onActivated(() => {
  if (!hasSearched.value) inputRef.value?.focus();
});
</script>

<template>
  <div class="px-5 pt-5 pb-8 space-y-6">
    <!-- Minimal Editorial Search Header -->
    <form class="flex items-center gap-2.5" @submit.prevent="runSearch()">
      <button
        type="button"
        class="p-2 echo-subtext hover:echo-text shrink-0 active:scale-90 transition"
        title="返回"
        @click="router.push('/')"
      >
        <ArrowLeft class="h-[18px] w-[18px]" :stroke-width="1.8" />
      </button>

      <div class="relative flex-1">
        <Search class="absolute left-3.5 top-1/2 -translate-y-1/2 h-4 w-4 echo-muted" :stroke-width="1.7" />
        <input
          ref="inputRef"
          v-model="keyword"
          type="search"
          placeholder="搜索音乐、歌手、歌单、歌词..."
          class="w-full rounded-full echo-tonal pl-10 pr-9 py-2.5 text-[13px] echo-text outline-none focus:ring-1 focus:ring-black/20 dark:focus:ring-white/25 transition"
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
        class="rounded-full px-4 py-2.5 text-[12px] font-medium echo-ink-btn shrink-0 active:scale-95 transition"
      >
        搜索
      </button>
    </form>

    <!-- Pure Search Idle State: Recent Searches Only -->
    <template v-if="!hasSearched">
      <section v-if="searchHistory.length > 0" class="space-y-3">
        <div class="flex items-center justify-between px-0.5">
          <div class="flex items-center gap-1.5 text-xs font-semibold echo-subtext">
            <Clock class="h-3.5 w-3.5" />
            <span>最近搜索</span>
          </div>
          <button
            type="button"
            class="p-1 echo-muted hover:opacity-80"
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
            class="rounded-full echo-card px-3.5 py-1.5 text-xs font-medium echo-text active:scale-95 transition"
            @click="runSearch(item)"
          >
            {{ item }}
          </button>
        </div>
      </section>

      <div v-else class="py-20 text-center space-y-2">
        <Search class="h-7 w-7 mx-auto echo-muted opacity-40" />
        <p class="text-xs echo-muted">输入歌曲、歌手、专辑或歌单名称</p>
      </div>
    </template>

    <!-- Multi-dimensional Search Results -->
    <template v-else>
      <div class="flex items-center gap-5 border-b echo-hairline pb-2.5">
        <button
          v-for="t in [
            { id: 'song', label: '单曲' },
            { id: 'playlist', label: '歌单' },
            { id: 'album', label: '专辑' },
            { id: 'artist', label: '歌手' },
          ]"
          :key="t.id"
          type="button"
          class="relative text-[13px] transition pb-0.5"
          :class="
            activeTab === t.id
              ? 'echo-text font-semibold'
              : 'echo-muted hover:echo-subtext'
          "
          @click="switchTab(t.id as any)"
        >
          {{ t.label }}
          <span
            v-if="activeTab === t.id"
            class="absolute -bottom-[11px] left-0 right-0 h-[2px] rounded-full bg-[var(--ink)]"
          ></span>
        </button>
      </div>

      <div v-if="isSearching" class="py-16 flex flex-col items-center echo-subtext">
        <Loader2 class="h-6 w-6 animate-spin echo-accent-text" />
        <span class="mt-2.5 text-xs">正在搜索「{{ keyword }}」...</span>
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
        <p v-if="songResults.length === 0" class="py-12 text-center text-xs echo-muted">
          未找到匹配的单曲
        </p>
      </div>

      <!-- Playlists Tab -->
      <div v-else-if="activeTab === 'playlist'" class="space-y-2.5">
        <div
          v-for="pl in playlistResults"
          :key="pl.id"
          class="echo-card rounded-2xl p-2.5 flex items-center gap-3 cursor-pointer active:scale-[0.99] transition"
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
          class="echo-card rounded-2xl p-2.5 cursor-pointer active:scale-[0.98] transition"
          @click="openAlbum(al)"
        >
          <img
            :src="al.cover"
            class="aspect-square w-full rounded-xl object-cover"
            alt="album"
            @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
          />
          <h4 class="mt-2 text-xs font-semibold echo-text truncate">{{ al.name }}</h4>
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
          class="echo-card rounded-2xl p-3 flex items-center gap-3 cursor-pointer active:scale-[0.99] transition"
          @click="player.openArtist(ar.name)"
        >
          <img
            :src="ar.avatar"
            class="h-12 w-12 rounded-full object-cover shrink-0"
            alt="artist"
          />
          <div class="flex-1 min-w-0">
            <h4 class="text-sm font-semibold echo-text truncate">{{ ar.name }}</h4>
            <p class="text-xs echo-subtext">查看歌手主页</p>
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
