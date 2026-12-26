<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  HardDriveDownload,
  History,
  ListMusic,
  Plus,
  FolderInput,
  FolderOpen,
  Trash2,
  Play,
  Music2,
  ChevronRight,
  RefreshCw,
  Loader2,
  RotateCcw,
  CheckCircle2,
  AlertCircle,
} from 'lucide-vue-next';
import { useDownloadStore, type DownloadTask } from '@/stores/downloads';
import { useLibraryStore } from '@/stores/library';
import { usePlayerStore } from '@/stores/player';
import { useSettingsStore } from '@/stores/settings';
import { useSwipeGesture } from '@/composables/useSwipeGesture';
import {
  loadSavedSortPref,
  saveSortPref,
  sortDownloadTasks,
  sortTracks,
  type TrackSortKey,
  type TrackSortOrder,
} from '@/utils/trackSort';
import SongRowCard from '@/components/SongRowCard.vue';
import TrackSortControl from '@/components/TrackSortControl.vue';
import PlaylistDetailSheet from '@/components/PlaylistDetailSheet.vue';
import ImportPlaylistModal from '@/components/ImportPlaylistModal.vue';
import type { Playlist, Track } from '@/types/music';

type LibraryTabId = 'playlists' | 'local' | 'history';

const LIBRARY_TABS: { id: LibraryTabId; label: string }[] = [
  { id: 'playlists', label: '歌单' },
  { id: 'local', label: '本地' },
  { id: 'history', label: '历史' },
];

const route = useRoute();
const router = useRouter();
const library = useLibraryStore();
const player = usePlayerStore();
const settings = useSettingsStore();
const downloads = useDownloadStore();

function resolveQueryTab(raw: unknown): LibraryTabId | null {
  if (raw === 'local' || raw === 'history' || raw === 'playlists') return raw;
  return null;
}

const activeSection = ref<LibraryTabId>(resolveQueryTab(route.query.tab) || 'playlists');
const sectionTransition = ref<'page-slide-left' | 'page-slide-right'>('page-slide-left');

const activeSectionIndex = computed(() =>
  Math.max(0, LIBRARY_TABS.findIndex((t) => t.id === activeSection.value)),
);

function switchSection(next: LibraryTabId) {
  if (next === activeSection.value) return;
  const oldIdx = activeSectionIndex.value;
  const nextIdx = LIBRARY_TABS.findIndex((t) => t.id === next);
  sectionTransition.value = nextIdx >= oldIdx ? 'page-slide-left' : 'page-slide-right';
  activeSection.value = next;
}

watch(
  () => route.query.tab,
  (tab) => {
    const resolved = resolveQueryTab(tab);
    if (resolved) {
      switchSection(resolved);
    }
  },
);

const currentSortScope = computed(() =>
  activeSection.value === 'local' ? 'library:local' : 'library:history',
);
const initialLibSort = loadSavedSortPref(currentSortScope.value);
const listSortKey = ref<TrackSortKey>(initialLibSort.key);
const listSortOrder = ref<TrackSortOrder>(initialLibSort.order);
const playlistFilter = ref<'created' | 'collected'>('created');

watch(activeSection, (sec) => {
  if (sec === 'local' || sec === 'history') {
    const saved = loadSavedSortPref(`library:${sec}`);
    listSortKey.value = saved.key;
    listSortOrder.value = saved.order;
  }
});

watch([listSortKey, listSortOrder], ([k, o]) => {
  if (activeSection.value === 'local' || activeSection.value === 'history') {
    saveSortPref(`library:${activeSection.value}`, k, o);
  }
});

const fileInputRef = ref<HTMLInputElement | null>(null);
const scanningLocal = ref(false);

const showImportModal = ref(false);
const showNewPlaylistPrompt = ref(false);
const newPlaylistName = ref('');

// Playlist detail sheet with async cloud track loading!
const sheetOpen = ref(false);
const sheetTitle = ref('');
const sheetSubtitle = ref('');
const sheetCover = ref('');
const sheetTracks = ref<Track[]>([]);
const sheetLoading = ref(false);

const filteredPlaylists = computed(() => {
  return library.userPlaylists.filter((pl) => {
    if (playlistFilter.value === 'collected') {
      return pl.isOwnedCloud === false;
    }
    return pl.isOwnedCloud !== false;
  });
});

const totalLocalCount = computed(
  () => library.localTracks.length + downloads.completedTasks.length,
);

const sortedDownloadTasks = computed(() =>
  sortDownloadTasks(downloads.tasks, listSortKey.value, listSortOrder.value),
);

const sortedLocalTracks = computed(() =>
  sortTracks(library.localTracks, listSortKey.value, listSortOrder.value),
);

const sortedHistoryTracks = computed(() =>
  sortTracks(library.history.slice(0, 80), listSortKey.value, listSortOrder.value),
);

// Swipe left/right across 歌单 <-> 本地 <-> 历史, seamlessly bridging to 首页 / 设置 at edges
const libSwipe = useSwipeGesture({
  axis: 'x',
  threshold: 42,
  velocityThreshold: 0.22,
  maxOffset: 115,
  ignoreSelector: 'input, textarea, select, [data-lib-no-swipe]',
  disabled: () => sheetOpen.value || showImportModal.value,
  canSwipeNegative: () => true,
  canSwipePositive: () => true,
  onSwipeNegative: () => {
    const nextIdx = activeSectionIndex.value + 1;
    if (nextIdx < LIBRARY_TABS.length) {
      switchSection(LIBRARY_TABS[nextIdx].id);
    } else {
      router.push('/settings');
    }
  },
  onSwipePositive: () => {
    const prevIdx = activeSectionIndex.value - 1;
    if (prevIdx >= 0) {
      switchSection(LIBRARY_TABS[prevIdx].id);
    } else {
      router.push('/');
    }
  },
});

function formatBytes(bytes: number): string {
  if (!bytes || bytes <= 0) return '';
  return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
}

function triggerLocalScan() {
  fileInputRef.value?.click();
}

async function onFilesSelected(e: Event) {
  const input = e.target as HTMLInputElement;
  if (!input.files || input.files.length === 0) return;
  scanningLocal.value = true;
  try {
    const added = await library.scanLocalFiles(input.files);
    switchSection('local');
    player.showToast(`🎵 已扫描导入 ${added.length} 首本地音频`);
  } finally {
    scanningLocal.value = false;
    input.value = '';
  }
}

async function playDownloadedTask(task: DownloadTask) {
  if (task.status !== 'completed') return;
  const playable = await downloads.resolvePlayableLocalTrack(task);
  if (!playable) {
    player.showToast('本地音频缓存不可用，请点击重试重新下载');
    return;
  }

  // Build queue of all playable completed downloads + scanned local tracks
  const resolvedQueue: Track[] = [];
  for (const t of downloads.completedTasks) {
    const item = t.id === task.id ? playable : await downloads.resolvePlayableLocalTrack(t);
    if (item) resolvedQueue.push(item);
  }
  const fullQueue = [...resolvedQueue, ...library.localTracks];
  player.playTrack(playable, fullQueue.length > 0 ? fullQueue : [playable]);
}

async function handleOpenLocation(task: DownloadTask) {
  const msg = await downloads.openFileLocation(task);
  player.showToast(msg, 3500);
}

async function handleManualSync() {
  if (!settings.userProfile) {
    router.push('/settings');
    player.showToast('请先扫码登录酷狗概念版账号');
    return;
  }
  try {
    const res = await library.syncAllFromCloud();
    player.showToast(
      `☁️ 已同步 ${res.playlistCount} 个云端歌单与 ${res.favoriteCount} 首我最喜爱歌曲`,
    );
  } catch {
    player.showToast('云端歌单同步失败，请稍后重试');
  }
}

async function openPlaylist(pl: Playlist) {
  sheetTitle.value = pl.name;
  sheetSubtitle.value = pl.description;
  sheetCover.value = pl.cover || '/logo.png';
  sheetTracks.value = pl.tracks && pl.tracks.length > 0 ? pl.tracks : [];
  sheetOpen.value = true;
  sheetLoading.value = sheetTracks.value.length === 0;

  try {
    const tracks = await library.loadPlaylistTracks(pl);
    sheetTracks.value = tracks;
    if (tracks[0]?.cover && sheetCover.value === '/logo.png') {
      sheetCover.value = tracks[0].cover;
    }
  } catch {
    player.showToast('获取歌单曲目失败，请点击右上角同步重试');
  } finally {
    sheetLoading.value = false;
  }
}

async function quickPlayPlaylist(pl: Playlist) {
  if (pl.tracks && pl.tracks.length > 0) {
    player.playTrack(pl.tracks[0], pl.tracks);
    return;
  }
  player.showToast(`正在加载「${pl.name}」曲目...`);
  try {
    const tracks = await library.loadPlaylistTracks(pl);
    if (tracks.length > 0) {
      player.playTrack(tracks[0], tracks);
    } else {
      player.showToast('该歌单暂无可播放曲目');
    }
  } catch {
    player.showToast('加载歌单失败');
  }
}

async function handleCreatePlaylist() {
  if (!newPlaylistName.value.trim()) return;
  const pl = await library.createPlaylist(newPlaylistName.value);
  newPlaylistName.value = '';
  showNewPlaylistPrompt.value = false;
  player.showToast(
    pl.cloudListId ? `☁️ 已在云端新建歌单「${pl.name}」` : `已创建本地歌单「${pl.name}」`,
  );
}
</script>

<template>
  <div class="px-5 pt-5 pb-8 space-y-5">
    <!-- Editorial Minimal Header -->
    <header class="flex items-end justify-between gap-3">
      <div>
        <div class="text-[10px] font-medium tracking-[0.16em] echo-muted uppercase">LIBRARY</div>
        <h1 class="mt-0.5 text-[26px] font-semibold tracking-tight echo-text leading-none">
          音乐库
        </h1>
      </div>

      <button
        v-if="settings.userProfile"
        type="button"
        :disabled="library.syncingCloud"
        class="inline-flex items-center gap-1.5 rounded-full echo-tonal px-3.5 py-1.5 text-[12px] font-medium echo-text shrink-0 active:scale-95 transition"
        title="立即从云端刷新"
        @click="handleManualSync"
      >
        <RefreshCw class="h-3.5 w-3.5" :class="{ 'animate-spin': library.syncingCloud }" :stroke-width="1.7" />
        <span>{{ library.syncingCloud ? '同步中' : '同步云端' }}</span>
      </button>
      <button
        v-else
        type="button"
        class="inline-flex items-center gap-1 rounded-full echo-tonal px-3.5 py-1.5 text-[12px] font-medium echo-subtext shrink-0 active:scale-95 transition"
        @click="router.push('/settings')"
      >
        <span>登录同步</span>
        <ChevronRight class="h-3.5 w-3.5" />
      </button>
    </header>

    <!-- Hidden File Picker for Local Audio Scanning -->
    <input
      ref="fileInputRef"
      type="file"
      accept="audio/*,.mp3,.flac,.wav,.m4a,.ogg,.aac,.opus"
      multiple
      class="hidden"
      @change="onFilesSelected"
    />

    <!-- Unified 3-Way Sliding Segmented Control: 歌单 | 本地 | 历史 -->
    <div class="relative grid grid-cols-3 rounded-2xl echo-tonal p-1">
      <div
        class="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/3)] rounded-[13px] bg-[var(--bg-card)] shadow-[0_1px_4px_rgba(0,0,0,0.08)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.45)] transition-transform duration-300"
        :style="{
          transform: `translate3d(${activeSectionIndex * 100}%, 0, 0)`,
          transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
        }"
      ></div>

      <button
        type="button"
        class="relative z-10 flex items-center justify-center gap-1.5 py-2 text-[12px] font-medium transition-colors duration-200"
        :class="activeSection === 'playlists' ? 'echo-text font-semibold' : 'echo-muted'"
        @click="switchSection('playlists')"
      >
        <ListMusic class="h-3.5 w-3.5" :stroke-width="1.8" />
        <span>歌单</span>
        <span class="text-[10px] tabular-nums opacity-60">{{ library.userPlaylists.length }}</span>
      </button>

      <button
        type="button"
        class="relative z-10 flex items-center justify-center gap-1.5 py-2 text-[12px] font-medium transition-colors duration-200"
        :class="activeSection === 'local' ? 'echo-text font-semibold' : 'echo-muted'"
        @click="switchSection('local')"
      >
        <HardDriveDownload class="h-3.5 w-3.5" :stroke-width="1.8" />
        <span>本地</span>
        <span
          v-if="downloads.activeTasks.length > 0"
          class="h-1.5 w-1.5 rounded-full bg-emerald-500 animate-pulse"
        ></span>
        <span v-else class="text-[10px] tabular-nums opacity-60">{{ totalLocalCount }}</span>
      </button>

      <button
        type="button"
        class="relative z-10 flex items-center justify-center gap-1.5 py-2 text-[12px] font-medium transition-colors duration-200"
        :class="activeSection === 'history' ? 'echo-text font-semibold' : 'echo-muted'"
        @click="switchSection('history')"
      >
        <History class="h-3.5 w-3.5" :stroke-width="1.8" />
        <span>历史</span>
        <span class="text-[10px] tabular-nums opacity-60">{{ library.history.length }}</span>
      </button>
    </div>

    <!-- Swipeable Active Library Pane (Zero Nested Scrollbars!) -->
    <div
      data-swipe-ignore
      class="min-h-[55vh] touch-pan-y select-none"
      v-bind="libSwipe.handlers"
    >
      <div
        :style="{
          transform: libSwipe.offset.value
            ? `translate3d(${libSwipe.offset.value * 0.42}px, 0, 0)`
            : undefined,
          transition: libSwipe.isDragging.value
            ? 'none'
            : 'transform 0.3s cubic-bezier(0.22, 1, 0.36, 1)',
        }"
      >
        <Transition :name="sectionTransition" mode="out-in">
          <!-- TAB 1: Self-Created, Imported & Collected Playlists (Immediate Top-Level Access!) -->
          <section v-if="activeSection === 'playlists'" key="playlists" class="space-y-3.5">
            <div class="flex items-center justify-between gap-2 pb-2 border-b echo-hairline">
              <div class="flex items-center gap-3 text-[13px]">
                <button
                  type="button"
                  class="transition-colors"
                  :class="playlistFilter === 'created' ? 'echo-text font-semibold' : 'echo-muted hover:echo-subtext'"
                  @click="playlistFilter = 'created'"
                >
                  自建与导入
                </button>
                <button
                  type="button"
                  class="transition-colors"
                  :class="playlistFilter === 'collected' ? 'echo-text font-semibold' : 'echo-muted hover:echo-subtext'"
                  @click="playlistFilter = 'collected'"
                >
                  收藏歌单
                </button>
              </div>

              <div class="flex items-center gap-1.5">
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-full echo-tonal px-3 py-1 text-[11px] font-medium echo-text active:scale-95 transition"
                  @click="showNewPlaylistPrompt = !showNewPlaylistPrompt"
                >
                  <Plus class="h-3 w-3" />
                  <span>新建</span>
                </button>
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-full echo-ink-btn px-3 py-1 text-[11px] font-medium active:scale-95 transition"
                  @click="showImportModal = true"
                >
                  <FolderInput class="h-3 w-3" />
                  <span>导入</span>
                </button>
              </div>
            </div>

            <div v-if="showNewPlaylistPrompt" class="flex items-center gap-2">
              <input
                v-model="newPlaylistName"
                type="text"
                placeholder="输入新歌单名称..."
                class="flex-1 rounded-2xl echo-card px-3.5 py-2 text-xs echo-text outline-none focus:ring-1 focus:ring-[var(--ink)]"
                @keyup.enter="handleCreatePlaylist"
              />
              <button
                type="button"
                class="rounded-2xl px-4 py-2 text-xs font-semibold echo-ink-btn active:scale-95 transition"
                @click="handleCreatePlaylist"
              >
                创建
              </button>
            </div>

            <div v-if="filteredPlaylists.length === 0" class="py-14 text-center space-y-2.5">
              <ListMusic class="h-7 w-7 mx-auto echo-muted opacity-40" />
              <p class="text-xs echo-muted">
                {{
                  playlistFilter === 'collected'
                    ? '暂无收藏的云端歌单'
                    : '暂无歌单，可登录同步或导入网易云 / QQ 音乐歌单'
                }}
              </p>
              <button
                v-if="playlistFilter === 'created'"
                type="button"
                class="mt-1 inline-flex items-center gap-1.5 rounded-full echo-tonal px-4 py-1.5 text-xs font-medium echo-text active:scale-95 transition"
                @click="showImportModal = true"
              >
                <FolderInput class="h-3.5 w-3.5" />
                导入外部歌单
              </button>
            </div>

            <div v-else class="divide-y divide-black/[0.05] dark:divide-white/[0.06]">
              <div
                v-for="pl in filteredPlaylists"
                :key="pl.id"
                class="py-3 flex items-center gap-3.5 cursor-pointer active:opacity-75 transition"
                @click="openPlaylist(pl)"
              >
                <img
                  :src="pl.cover || '/logo.png'"
                  class="h-13 w-13 rounded-[14px] object-cover shrink-0 ring-1 ring-black/[0.06] dark:ring-white/[0.08]"
                  alt="cover"
                  @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
                />
                <div class="min-w-0 flex-1">
                  <div class="flex items-center gap-1.5">
                    <h4 class="text-[14px] font-semibold tracking-tight echo-text truncate">
                      {{ pl.name }}
                    </h4>
                    <span
                      v-if="pl.externalSource"
                      class="rounded px-1.5 py-0.5 text-[9px] echo-tonal echo-subtext font-medium shrink-0"
                    >
                      {{ pl.externalSource.replace(/歌单导入$/, '') }}
                    </span>
                  </div>
                  <p class="mt-0.5 text-[12px] echo-muted truncate">
                    {{ pl.tracks?.length || pl.trackCount || 0 }} 首
                    <template v-if="pl.description"> · {{ pl.description }}</template>
                  </p>
                </div>
                <button
                  v-if="(pl.trackCount || pl.tracks?.length || 0) > 0"
                  type="button"
                  class="h-8 w-8 rounded-full echo-tonal echo-text flex items-center justify-center shrink-0 active:scale-90 transition"
                  title="播放歌单"
                  @click.stop="quickPlayPlaylist(pl)"
                >
                  <Play class="h-3.5 w-3.5 fill-current ml-0.5" />
                </button>
              </div>
            </div>
          </section>

          <!-- TAB 2: Local Tracks & Background Downloads -->
          <section v-else-if="activeSection === 'local'" key="local" class="space-y-3">
            <div class="flex items-center justify-between gap-2 pb-2 border-b echo-hairline">
              <h3 class="text-[13px] font-semibold tracking-[0.02em] echo-subtext">
                本地音频与下载
              </h3>
              <div class="flex items-center gap-2">
                <TrackSortControl
                  v-model:sort-key="listSortKey"
                  v-model:sort-order="listSortOrder"
                  align="right"
                />
                <button
                  type="button"
                  class="inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-medium echo-ink-btn active:scale-95 transition"
                  @click="triggerLocalScan"
                >
                  <Plus class="h-3 w-3" />
                  <span>{{ scanningLocal ? '解析中...' : '扫描' }}</span>
                </button>
              </div>
            </div>

            <!-- Background Downloads List -->
            <div v-if="sortedDownloadTasks.length > 0" class="space-y-2">
              <div class="flex items-center justify-between px-1">
                <span class="text-[11px] font-semibold echo-subtext">
                  后台下载（进行中 {{ downloads.activeTasks.length }} · 已完成 {{ downloads.completedTasks.length }}）
                </span>
              </div>

              <div
                v-for="task in sortedDownloadTasks"
                :key="task.id"
                class="echo-card rounded-2xl p-3 space-y-2 transition"
                :class="task.status === 'completed' ? 'cursor-pointer active:scale-[0.99]' : ''"
                @click="task.status === 'completed' && playDownloadedTask(task)"
              >
                <div class="flex items-center gap-3">
                  <img
                    :src="task.track.cover || '/logo.png'"
                    alt="cover"
                    class="h-11 w-11 rounded-xl object-cover shrink-0"
                    @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
                  />

                  <div class="min-w-0 flex-1">
                    <div class="flex items-center gap-1.5">
                      <span class="text-sm font-semibold echo-text truncate">
                        {{ task.track.title }}
                      </span>
                      <span
                        class="rounded px-1.5 py-0.5 text-[10px] font-semibold shrink-0 echo-tonal echo-subtext"
                      >
                        {{ task.badge }}
                      </span>
                    </div>
                    <p class="mt-0.5 text-[11px] echo-muted truncate">
                      {{ task.track.artist }}
                      <span v-if="task.totalBytes > 0"> · {{ formatBytes(task.totalBytes) }}</span>
                    </p>
                  </div>

                  <!-- Actions by status -->
                  <div class="flex items-center gap-1 shrink-0" @click.stop>
                    <template v-if="task.status === 'completed'">
                      <button
                        type="button"
                        class="h-8 w-8 rounded-full echo-ink-btn flex items-center justify-center active:scale-90 transition"
                        title="直接播放"
                        @click="playDownloadedTask(task)"
                      >
                        <Play class="h-3.5 w-3.5 fill-current ml-0.5" />
                      </button>
                      <button
                        type="button"
                        class="h-8 w-8 rounded-full echo-tonal echo-subtext flex items-center justify-center active:scale-90 transition"
                        title="打开文件位置"
                        @click="handleOpenLocation(task)"
                      >
                        <FolderOpen class="h-3.5 w-3.5" />
                      </button>
                    </template>

                    <template v-else-if="task.status === 'failed'">
                      <button
                        type="button"
                        class="h-8 w-8 rounded-full bg-amber-500/15 text-amber-600 dark:text-amber-400 flex items-center justify-center active:scale-90 transition"
                        title="重试下载"
                        @click="downloads.retryTask(task.id)"
                      >
                        <RotateCcw class="h-3.5 w-3.5" />
                      </button>
                    </template>

                    <template v-else>
                      <span class="text-xs font-mono font-bold echo-accent-text pr-1">
                        {{ task.progress }}%
                      </span>
                    </template>

                    <button
                      type="button"
                      class="h-8 w-8 rounded-full echo-tonal echo-muted flex items-center justify-center active:scale-90 transition"
                      title="删除记录与缓存"
                      @click="downloads.removeTask(task.id)"
                    >
                      <Trash2 class="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                <!-- Live Progress Bar (while queued / downloading) -->
                <div v-if="task.status === 'downloading' || task.status === 'queued'" class="space-y-1">
                  <div class="flex items-center justify-between text-[11px] echo-subtext">
                    <span class="flex items-center gap-1 truncate">
                      <Loader2 class="h-3 w-3 animate-spin echo-accent-text shrink-0" />
                      {{ task.stage }}
                    </span>
                    <span class="font-mono shrink-0">{{ task.progress }}%</span>
                  </div>
                  <div class="h-1.5 w-full rounded-full bg-black/10 dark:bg-white/10 overflow-hidden">
                    <div
                      class="h-full rounded-full transition-all duration-200"
                      :style="{ width: `${task.progress}%`, backgroundColor: 'var(--accent)' }"
                    ></div>
                  </div>
                </div>

                <!-- Completed Path Row -->
                <div
                  v-else-if="task.status === 'completed'"
                  class="flex items-center justify-between gap-2 text-[11px] echo-muted pt-0.5"
                >
                  <span class="inline-flex items-center gap-1 truncate">
                    <CheckCircle2 class="h-3 w-3 text-emerald-500 shrink-0" />
                    <span class="truncate">{{ task.savedPath }}</span>
                  </span>
                  <button
                    type="button"
                    class="shrink-0 font-semibold echo-accent-text hover:underline"
                    @click.stop="handleOpenLocation(task)"
                  >
                    打开位置
                  </button>
                </div>

                <!-- Error Row -->
                <div
                  v-else-if="task.status === 'failed'"
                  class="flex items-center gap-1 text-[11px] text-rose-500"
                >
                  <AlertCircle class="h-3 w-3 shrink-0" />
                  <span class="truncate">{{ task.error || '下载失败，请点击右侧重试' }}</span>
                </div>
              </div>
            </div>

            <!-- Scanned Local Audio Tracks -->
            <div v-if="sortedLocalTracks.length > 0" class="space-y-2 pt-1">
              <div class="px-1 text-[11px] font-semibold echo-subtext">
                手动导入的本地音频（{{ sortedLocalTracks.length }} 首）
              </div>
              <SongRowCard
                v-for="t in sortedLocalTracks"
                :key="t.id"
                :track="t"
                compact
                @play="(tr) => player.playTrack(tr, sortedLocalTracks)"
              />
            </div>

            <!-- Empty State when neither downloads nor local files exist -->
            <div
              v-if="downloads.tasks.length === 0 && library.localTracks.length === 0"
              class="py-14 flex flex-col items-center text-center space-y-2.5"
            >
              <Music2 class="h-7 w-7 echo-muted opacity-40" />
              <p class="text-xs echo-muted max-w-xs leading-relaxed">
                下载的歌曲会自动保存在这里支持离线播放；也可以手动导入手机本地 MP3 / FLAC / WAV / M4A 音频。
              </p>
              <button
                type="button"
                class="mt-1 rounded-full px-4 py-1.5 text-xs font-medium echo-tonal echo-text active:scale-95 transition"
                @click="triggerLocalScan"
              >
                选择本地音频文件
              </button>
            </div>
          </section>

          <!-- TAB 3: Full Unconstrained Play History -->
          <section v-else key="history" class="space-y-3">
            <div class="flex items-center justify-between gap-2 pb-2 border-b echo-hairline">
              <h3 class="text-[13px] font-semibold tracking-[0.02em] echo-subtext">
                最近播放足迹
              </h3>
              <div class="flex items-center gap-2">
                <TrackSortControl
                  v-model:sort-key="listSortKey"
                  v-model:sort-order="listSortOrder"
                  align="right"
                />
                <button
                  v-if="library.history.length > 0"
                  type="button"
                  class="inline-flex items-center gap-1 px-2 py-1 text-[11px] echo-muted hover:echo-text"
                  @click="library.clearHistory()"
                >
                  <Trash2 class="h-3 w-3" />
                  清空
                </button>
              </div>
            </div>

            <div v-if="sortedHistoryTracks.length === 0" class="py-14 text-center text-xs echo-muted">
              还没有播放记录，去首页挑一首好歌吧 ~
            </div>
            <div v-else class="space-y-1">
              <SongRowCard
                v-for="t in sortedHistoryTracks"
                :key="t.id"
                :track="t"
                compact
                @play="(tr) => player.playTrack(tr, sortedHistoryTracks)"
              />
            </div>
          </section>
        </Transition>
      </div>
    </div>

    <PlaylistDetailSheet
      :open="sheetOpen"
      :title="sheetTitle"
      :subtitle="sheetSubtitle"
      :cover="sheetCover"
      :tracks="sheetTracks"
      :loading="sheetLoading"
      @close="sheetOpen = false"
    />

    <ImportPlaylistModal :open="showImportModal" @close="showImportModal = false" />
  </div>
</template>
