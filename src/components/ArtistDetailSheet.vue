<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import {
  Cake,
  ChevronLeft,
  Heart,
  Loader2,
  Play,
  Search,
  Share2,
} from 'lucide-vue-next';
import { Share } from '@capacitor/share';
import {
  fetchNativeArtistAlbums,
  fetchNativeArtistDetailByName,
  fetchNativeArtistSongs,
  type ArtistDetailInfo,
} from '@/services/kugouConceptNative';
import { getAlbumTracks, searchAlbums, searchSongs } from '@/services/kugouApi';
import { usePlayerStore } from '@/stores/player';
import { useSettingsStore } from '@/stores/settings';
import { registerBackHandler } from '@/utils/backHandler';
import SongRowCard from '@/components/SongRowCard.vue';
import MiniPlayerBar from '@/components/MiniPlayerBar.vue';
import PlaylistDetailSheet from '@/components/PlaylistDetailSheet.vue';
import type { AlbumItem, Track } from '@/types/music';

const player = usePlayerStore();
const settings = useSettingsStore();

const loading = ref(false);
const profile = ref<ArtistDetailInfo | null>(null);
const songs = ref<Track[]>([]);
const albums = ref<AlbumItem[]>([]);
const activeTab = ref<'song' | 'album'>('song');
const sortMode = ref<'hot' | 'new'>('hot');
const filterKeyword = ref('');
const bioExpanded = ref(false);
const followedArtists = ref<string[]>([]);

// Album detail nested sheet
const albumSheetOpen = ref(false);
const albumSheetTitle = ref('');
const albumSheetSub = ref('');
const albumSheetCover = ref('');
const albumSheetTracks = ref<Track[]>([]);
const albumSheetLoading = ref(false);

const FOLLOW_KEY = 'echo_followed_artists_v1';
try {
  const saved = localStorage.getItem(FOLLOW_KEY);
  if (saved) followedArtists.value = JSON.parse(saved);
} catch {
  // ignore
}

const isFollowed = computed(() =>
  Boolean(profile.value?.name && followedArtists.value.includes(profile.value.name)),
);

const filteredSongs = computed(() => {
  const kw = filterKeyword.value.trim().toLowerCase();
  if (!kw) return songs.value;
  return songs.value.filter(
    (s) =>
      s.title.toLowerCase().includes(kw) ||
      s.album.toLowerCase().includes(kw) ||
      s.artist.toLowerCase().includes(kw),
  );
});

function formatFans(n?: number): string {
  if (!n || n <= 0) return '';
  if (n >= 10000) return `${(n / 10000).toFixed(1)}万`;
  return String(n);
}

function toggleFollow() {
  const name = profile.value?.name || player.activeArtistName;
  if (!name) return;
  if (followedArtists.value.includes(name)) {
    followedArtists.value = followedArtists.value.filter((n) => n !== name);
    player.showToast(`已取消关注 ${name}`);
  } else {
    followedArtists.value.unshift(name);
    player.showToast(`❤️ 已关注歌手 ${name}`);
  }
  try {
    localStorage.setItem(FOLLOW_KEY, JSON.stringify(followedArtists.value));
  } catch {
    // ignore
  }
}

async function handleShareArtist() {
  const name = profile.value?.name || player.activeArtistName;
  const text = `在 EchoMusic 发现宝藏歌手：${name}`;
  try {
    await Share.share({ title: name, text });
  } catch {
    try {
      await navigator.clipboard.writeText(text);
      player.showToast('已复制歌手分享文案');
    } catch {
      player.showToast(text);
    }
  }
}

async function loadArtistData(artistName: string) {
  if (!artistName) return;
  loading.value = true;
  bioExpanded.value = false;
  filterKeyword.value = '';
  songs.value = [];
  albums.value = [];

  try {
    const info = await fetchNativeArtistDetailByName(artistName, settings.userProfile);
    if (player.activeArtistName !== artistName) return;
    profile.value = info;

    if (info?.authorId) {
      const [songList, albumList] = await Promise.all([
        fetchNativeArtistSongs(info.authorId, sortMode.value, 1, settings.userProfile).catch(
          () => [],
        ),
        fetchNativeArtistAlbums(info.authorId, 'new', 1, settings.userProfile).catch(() => []),
      ]);
      if (player.activeArtistName !== artistName) return;
      songs.value = songList.length > 0 ? songList : await searchSongs(artistName, 1, 30);
      albums.value = albumList.length > 0 ? albumList : await searchAlbums(artistName, 1);
    } else {
      const [songList, albumList] = await Promise.all([
        searchSongs(artistName, 1, 30),
        searchAlbums(artistName, 1),
      ]);
      if (player.activeArtistName !== artistName) return;
      songs.value = songList;
      albums.value = albumList;
      if (profile.value && songs.value[0]?.cover && profile.value.avatar === '/logo.png') {
        profile.value.avatar = songs.value[0].cover;
      }
    }
  } finally {
    if (player.activeArtistName === artistName) {
      loading.value = false;
    }
  }
}

async function switchSort(nextSort: 'hot' | 'new') {
  if (sortMode.value === nextSort) return;
  sortMode.value = nextSort;
  if (profile.value?.authorId) {
    loading.value = true;
    try {
      const list = await fetchNativeArtistSongs(
        profile.value.authorId,
        nextSort,
        1,
        settings.userProfile,
      );
      if (list.length > 0) songs.value = list;
    } finally {
      loading.value = false;
    }
  }
}

async function openAlbum(al: AlbumItem) {
  albumSheetTitle.value = al.name;
  albumSheetSub.value = `${al.singerName || profile.value?.name || ''} ${
    al.publishTime ? '· ' + al.publishTime : ''
  }`;
  albumSheetCover.value = al.cover;
  albumSheetTracks.value = [];
  albumSheetOpen.value = true;
  albumSheetLoading.value = true;
  try {
    albumSheetTracks.value = await getAlbumTracks(al.albumId);
  } finally {
    albumSheetLoading.value = false;
  }
}

let unregisterBack: (() => void) | null = null;

watch(
  () => player.activeArtistName,
  (name) => {
    if (name) {
      activeTab.value = 'song';
      sortMode.value = 'hot';
      loadArtistData(name);
      if (!unregisterBack) {
        unregisterBack = registerBackHandler(() => {
          player.closeArtist();
          return true;
        });
      }
    } else if (unregisterBack) {
      unregisterBack();
      unregisterBack = null;
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  unregisterBack?.();
  unregisterBack = null;
});

// Interactive left-edge swipe-right gesture to close artist sheet
const swipeOffsetX = ref(0);
const isSwiping = ref(false);
let touchStartX = 0;
let touchStartY = 0;
let touchStartTime = 0;
let swipeTracking = false;

function onTouchStart(e: TouchEvent) {
  if (albumSheetOpen.value || e.touches.length !== 1) return;
  const touch = e.touches[0];
  if (touch.clientX <= 72) {
    touchStartX = touch.clientX;
    touchStartY = touch.clientY;
    touchStartTime = Date.now();
    swipeTracking = true;
    isSwiping.value = false;
    swipeOffsetX.value = 0;
  } else {
    swipeTracking = false;
  }
}

function onTouchMove(e: TouchEvent) {
  if (!swipeTracking || e.touches.length !== 1) return;
  const touch = e.touches[0];
  const dx = touch.clientX - touchStartX;
  const dy = touch.clientY - touchStartY;

  if (!isSwiping.value) {
    if (Math.abs(dy) > 14 && Math.abs(dy) > Math.abs(dx)) {
      swipeTracking = false;
      return;
    }
    if (dx > 14 && dx > Math.abs(dy) * 1.4) {
      isSwiping.value = true;
    }
  }

  if (isSwiping.value) {
    swipeOffsetX.value = Math.max(0, dx);
  }
}

function onTouchEnd() {
  if (!swipeTracking) return;
  const elapsed = Math.max(Date.now() - touchStartTime, 1);
  const velocity = swipeOffsetX.value / elapsed;
  const shouldClose = isSwiping.value && (swipeOffsetX.value >= 90 || (swipeOffsetX.value >= 48 && velocity > 0.35));

  swipeTracking = false;
  isSwiping.value = false;
  swipeOffsetX.value = 0;

  if (shouldClose) {
    player.closeArtist();
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition duration-250 ease-out"
      enter-from-class="translate-x-full opacity-0"
      enter-to-class="translate-x-0 opacity-100"
      leave-active-class="transition duration-200 ease-in"
      leave-from-class="translate-x-0 opacity-100"
      leave-to-class="translate-x-full opacity-0"
    >
      <div
        v-if="player.activeArtistName"
        class="fixed inset-0 z-[48] flex justify-center echo-bg"
      >
        <div
          class="relative flex flex-col h-full w-full max-w-[480px] echo-bg sm:border-x sm:border-black/5 dark:sm:border-white/5"
          :class="isSwiping ? '' : 'transition-transform duration-200 ease-out'"
          :style="{
            paddingTop: 'var(--safe-top)',
            transform: swipeOffsetX > 0 ? `translateX(${swipeOffsetX}px)` : undefined,
          }"
          @touchstart.passive="onTouchStart"
          @touchmove.passive="onTouchMove"
          @touchend.passive="onTouchEnd"
          @touchcancel.passive="onTouchEnd"
        >
          <!-- Top Bar -->
          <div class="flex items-center justify-between px-4 py-3 border-b border-black/5 dark:border-white/5 shrink-0">
            <button
              type="button"
              class="inline-flex items-center gap-1 rounded-full echo-card px-3 py-1.5 text-xs font-semibold echo-text active:scale-95 transition"
              @click="player.closeArtist()"
            >
              <ChevronLeft class="h-4 w-4" />
              返回
            </button>
            <span
              class="rounded-md px-2 py-0.5 text-[10px] font-extrabold tracking-wider"
              style="background-color: var(--vip-bg); color: var(--vip-text)"
            >
              ARTIST
            </span>
          </div>

          <!-- Scrollable Artist Content -->
          <div class="flex-1 overflow-y-auto px-4 py-4 space-y-4">
            <!-- Hero Header matching Desktop Screenshot ("孙燕姿 / 900 歌曲 · 55 专辑 · 745 MV / 粉丝 · 生日 / 简介") -->
            <div class="flex items-start gap-4">
              <img
                :src="profile?.avatar || '/logo.png'"
                :alt="profile?.name || player.activeArtistName"
                class="h-24 w-24 rounded-2xl object-cover shadow-md shrink-0 bg-black/5"
                @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
              />
              <div class="min-w-0 flex-1 space-y-1">
                <h1 class="text-xl font-extrabold echo-text truncate">
                  {{ profile?.name || player.activeArtistName }}
                </h1>

                <div
                  v-if="profile && (profile.songCount || profile.albumCount || profile.mvCount)"
                  class="text-xs font-bold echo-accent-text"
                >
                  {{ profile.songCount || songs.length }} 歌曲 · {{ profile.albumCount || albums.length }} 专辑
                  <template v-if="profile.mvCount"> · {{ profile.mvCount }} MV</template>
                </div>

                <div
                  v-if="profile && (profile.fansCount || profile.birthday)"
                  class="flex items-center gap-2.5 text-xs echo-subtext flex-wrap"
                >
                  <span v-if="profile.fansCount" class="font-semibold echo-text">
                    {{ formatFans(profile.fansCount) }} <span class="font-normal echo-subtext">粉丝</span>
                  </span>
                  <span v-if="profile.birthday" class="inline-flex items-center gap-1 echo-muted">
                    <Cake class="h-3 w-3" />
                    {{ profile.birthday }}
                  </span>
                </div>

                <p
                  v-if="profile?.intro"
                  class="text-[11px] echo-subtext leading-relaxed cursor-pointer"
                  :class="bioExpanded ? '' : 'line-clamp-2'"
                  @click="bioExpanded = !bioExpanded"
                >
                  {{ profile.intro }}
                </p>
              </div>
            </div>

            <!-- Action Buttons Row ("播放 / 关注 / 分享") -->
            <div class="flex items-center gap-2">
              <button
                type="button"
                :disabled="songs.length === 0"
                class="inline-flex items-center gap-1.5 rounded-xl px-4 py-2 text-xs font-bold text-white echo-accent-bg shadow-xs active:scale-95 transition disabled:opacity-40"
                @click="songs[0] && player.playTrack(songs[0], songs)"
              >
                <Play class="h-3.5 w-3.5 fill-current" />
                播放全部
              </button>

              <button
                type="button"
                class="inline-flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition active:scale-95"
                :class="
                  isFollowed
                    ? 'bg-rose-500/15 text-rose-500'
                    : 'echo-card echo-text'
                "
                @click="toggleFollow"
              >
                <Heart class="h-3.5 w-3.5" :fill="isFollowed ? 'currentColor' : 'none'" />
                {{ isFollowed ? '已关注' : '关注' }}
              </button>

              <button
                type="button"
                class="inline-flex items-center gap-1.5 rounded-xl echo-card px-3.5 py-2 text-xs font-semibold echo-subtext active:scale-95 transition"
                @click="handleShareArtist"
              >
                <Share2 class="h-3.5 w-3.5" />
                分享
              </button>
            </div>

            <!-- Tabs + Sort + Filter Bar -->
            <div class="flex items-center justify-between gap-2 border-b border-black/5 dark:border-white/5 pb-2">
              <div class="flex items-center gap-4">
                <button
                  type="button"
                  class="text-sm font-bold pb-1 border-b-2 transition"
                  :class="
                    activeTab === 'song'
                      ? 'echo-text border-[var(--accent)]'
                      : 'echo-muted border-transparent'
                  "
                  @click="activeTab = 'song'"
                >
                  歌曲
                  <span class="ml-1 text-[11px] font-semibold echo-muted">
                    {{ profile?.songCount || songs.length }}
                  </span>
                </button>
                <button
                  type="button"
                  class="text-sm font-bold pb-1 border-b-2 transition"
                  :class="
                    activeTab === 'album'
                      ? 'echo-text border-[var(--accent)]'
                      : 'echo-muted border-transparent'
                  "
                  @click="activeTab = 'album'"
                >
                  专辑
                  <span class="ml-1 text-[11px] font-semibold echo-muted">
                    {{ profile?.albumCount || albums.length }}
                  </span>
                </button>
              </div>

              <!-- Hot / Latest Sort Switcher (when on Song tab) -->
              <div v-if="activeTab === 'song'" class="flex items-center rounded-xl echo-surface p-0.5 text-[11px]">
                <button
                  type="button"
                  class="rounded-lg px-2.5 py-1 font-semibold transition"
                  :class="sortMode === 'hot' ? 'echo-card echo-accent-text' : 'echo-subtext'"
                  @click="switchSort('hot')"
                >
                  最热
                </button>
                <button
                  type="button"
                  class="rounded-lg px-2.5 py-1 font-semibold transition"
                  :class="sortMode === 'new' ? 'echo-card echo-accent-text' : 'echo-subtext'"
                  @click="switchSort('new')"
                >
                  最新
                </button>
              </div>
            </div>

            <!-- Inline Song Filter Box (matching desktop "搜索歌曲...") -->
            <div v-if="activeTab === 'song' && songs.length > 0" class="relative">
              <Search class="absolute left-3 top-1/2 -translate-y-1/2 h-3.5 w-3.5 echo-muted" />
              <input
                v-model="filterKeyword"
                type="search"
                placeholder="搜索该歌手歌曲..."
                class="w-full rounded-xl echo-card pl-8 pr-3 py-2 text-xs echo-text outline-none"
              />
            </div>

            <!-- Loading Indicator -->
            <div v-if="loading" class="py-14 flex flex-col items-center echo-subtext">
              <Loader2 class="h-6 w-6 animate-spin echo-accent-text" />
              <span class="mt-2 text-xs">正在加载歌手主页...</span>
            </div>

            <!-- Songs List -->
            <div v-else-if="activeTab === 'song'" class="space-y-2 pb-4">
              <SongRowCard
                v-for="(t, idx) in filteredSongs"
                :key="t.id + '-' + idx"
                :track="t"
                :index="idx"
                @play="(tr) => player.playTrack(tr, filteredSongs)"
              />
              <p v-if="filteredSongs.length === 0" class="py-10 text-center text-xs echo-muted">
                未找到匹配的歌曲
              </p>
            </div>

            <!-- Albums Grid -->
            <div v-else class="grid grid-cols-2 gap-3 pb-4">
              <div
                v-for="al in albums"
                :key="al.albumId"
                class="echo-card rounded-2xl p-2.5 cursor-pointer active:scale-[0.98] transition"
                @click="openAlbum(al)"
              >
                <img
                  :src="al.cover"
                  :alt="al.name"
                  loading="lazy"
                  class="aspect-square w-full rounded-xl object-cover"
                  @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
                />
                <h4 class="mt-2 text-xs font-bold echo-text truncate">{{ al.name }}</h4>
                <p class="text-[11px] echo-muted truncate">{{ al.publishTime || '正式专辑' }}</p>
              </div>
              <p
                v-if="albums.length === 0"
                class="col-span-2 py-10 text-center text-xs echo-muted"
              >
                暂无专辑数据
              </p>
            </div>
          </div>

          <!-- Persistent MiniPlayerBar -->
          <div
            v-if="player.currentTrack"
            class="shrink-0 pt-1.5 border-t border-black/5 dark:border-white/5 echo-bg"
            style="padding-bottom: calc(0.25rem + var(--safe-bottom))"
          >
            <MiniPlayerBar />
          </div>
        </div>
      </div>
    </Transition>

    <PlaylistDetailSheet
      :open="albumSheetOpen"
      :title="albumSheetTitle"
      :subtitle="albumSheetSub"
      :cover="albumSheetCover"
      :tracks="albumSheetTracks"
      :loading="albumSheetLoading"
      @close="albumSheetOpen = false"
    />
  </Teleport>
</template>
