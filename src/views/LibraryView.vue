<script setup lang="ts">
import { computed, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import {
  HardDriveDownload,
  History,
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

const route = useRoute();
const router = useRouter();
const library = useLibraryStore();
const player = usePlayerStore();
const settings = useSettingsStore();
const downloads = useDownloadStore();

const initialTabFromQuery = route.query.tab === 'local' || route.query.tab === 'history'
  ? route.query.tab
  : null;

const activeSection = ref<'history' | 'local'>(
  initialTabFromQuery || (downloads.activeTasks.length > 0 ? 'local' : 'history'),
);

watch(
  () => route.query.tab,
  (tab) => {
    if (tab === 'local' || tab === 'history') {
      activeSection.value = tab;
    }
  },
);
const initialLibSort = loadSavedSortPref(`library:${activeSection.value}`);
const listSortKey = ref<TrackSortKey>(initialLibSort.key);
const listSortOrder = ref<TrackSortOrder>(initialLibSort.order);
const playlistFilter = ref<'created' | 'collected'>('created');

watch(activeSection, (sec) => {
  const saved = loadSavedSortPref(`library:${sec}`);
  listSortKey.value = saved.key;
  listSortOrder.value = saved.order;
});

watch([listSortKey, listSortOrder], ([k, o]) => {
  saveSortPref(`library:${activeSection.value}`, k, o);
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
  sortTracks(library.history.slice(0, 50), listSortKey.value, listSortOrder.value),
);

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
    activeSection.value = 'local';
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
  <div class="px-5 pt-5 pb-8 space-y-6">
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

    <!-- Minimal Monochrome Segmented Switcher (本地音乐 | 播放历史) -->
    <div class="grid grid-cols-2 gap-3">
      <button
        type="button"
        class="relative rounded-[20px] p-4 text-left transition active:scale-[0.98]"
        :class="activeSection === 'local' ? 'echo-ink-btn shadow-md' : 'echo-card echo-text'"
        @click="activeSection = 'local'"
      >
        <span
          v-if="downloads.activeTasks.length > 0"
          class="absolute top-3.5 right-3.5 rounded-full px-1.5 py-0.5 text-[10px] font-semibold bg-emerald-500 text-white animate-pulse"
        >
          {{ downloads.activeTasks.length }}
        </span>
        <HardDriveDownload class="h-[18px] w-[18px] mb-3" :stroke-width="1.7" />
        <div class="text-[14px] font-semibold tracking-tight">本地音乐</div>
        <div class="mt-0.5 text-[11px] tabular-nums opacity-65">
          {{
            downloads.activeTasks.length > 0
              ? `下载中 ${downloads.activeTasks.length} 首`
              : `${totalLocalCount} 首`
          }}
        </div>
      </button>

      <button
        type="button"
        class="rounded-[20px] p-4 text-left transition active:scale-[0.98]"
        :class="activeSection === 'history' ? 'echo-ink-btn shadow-md' : 'echo-card echo-text'"
        @click="activeSection = 'history'"
      >
        <History class="h-[18px] w-[18px] mb-3" :stroke-width="1.7" />
        <div class="text-[14px] font-semibold tracking-tight">播放历史</div>
        <div class="mt-0.5 text-[11px] tabular-nums opacity-65">{{ library.history.length }} 首</div>
      </button>
    </div>

    <!-- Borderless Active Library Section List -->
    <section class="space-y-3">
      <div class="flex items-center justify-between gap-2 pb-1 border-b echo-hairline">
        <h3 class="text-[13px] font-semibold tracking-[0.02em] echo-subtext">
          {{ activeSection === 'local' ? '本地音频与下载' : '最近播放足迹' }}
        </h3>

        <div class="flex items-center gap-2">
          <!-- Custom Frosted Glass Sort Popover -->
          <TrackSortControl
            v-model:sort-key="listSortKey"
            v-model:sort-order="listSortOrder"
            align="right"
          />

          <button
            v-if="activeSection === 'local'"
            type="button"
            class="inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-medium echo-ink-btn active:scale-95 transition"
            @click="triggerLocalScan"
          >
            <Plus class="h-3 w-3" />
            <span>{{ scanningLocal ? '解析中...' : '扫描' }}</span>
          </button>

          <button
            v-if="activeSection === 'history' && library.history.length > 0"
            type="button"
            class="inline-flex items-center gap-1 px-2 py-1 text-[11px] echo-muted hover:echo-text"
            @click="library.clearHistory()"
          >
            <Trash2 class="h-3 w-3" />
            清空
          </button>
        </div>
      </div>

      <!-- Local Tracks & Background Downloads -->
      <template v-if="activeSection === 'local'">
        <!-- Background Downloads List -->
        <div v-if="sortedDownloadTasks.length > 0" class="space-y-2">
          <div class="flex items-center justify-between px-1">
            <span class="text-[11px] font-bold echo-subtext">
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
                  <span class="text-sm font-bold echo-text truncate">
                    {{ task.track.title }}
                  </span>
                  <span
                    class="rounded px-1.5 py-0.5 text-[10px] font-extrabold shrink-0 border border-indigo-400/35 dark:border-sky-400/35 text-indigo-500 dark:text-sky-400 bg-indigo-500/5"
                  >
                    {{ task.badge }}
                  </span>
                </div>
                <p class="mt-0.5 text-[11px] echo-subtext truncate">
                  {{ task.track.artist }}
                  <span v-if="task.totalBytes > 0"> · {{ formatBytes(task.totalBytes) }}</span>
                </p>
              </div>

              <!-- Actions by status -->
              <div class="flex items-center gap-1 shrink-0" @click.stop>
                <template v-if="task.status === 'completed'">
                  <button
                    type="button"
                    class="h-8 w-8 rounded-full echo-accent-soft echo-accent-text flex items-center justify-center active:scale-90 transition"
                    title="直接播放"
                    @click="playDownloadedTask(task)"
                  >
                    <Play class="h-3.5 w-3.5 fill-current" />
                  </button>
                  <button
                    type="button"
                    class="h-8 w-8 rounded-full echo-surface echo-subtext flex items-center justify-center active:scale-90 transition"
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
                  class="h-8 w-8 rounded-full echo-surface echo-muted flex items-center justify-center active:scale-90 transition"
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
          <div class="px-1 text-[11px] font-bold echo-subtext">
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
          class="py-8 flex flex-col items-center text-center space-y-2"
        >
          <Music2 class="h-8 w-8 echo-muted" />
          <p class="text-xs echo-subtext max-w-xs">
            后台下载的歌曲会自动显示在这里并支持离线播放与打开文件位置；也可以导入手机本地 MP3 / FLAC / WAV / M4A 音频。
          </p>
          <button
            type="button"
            class="mt-1 rounded-full px-4 py-2 text-xs font-semibold echo-accent-soft echo-accent-text"
            @click="triggerLocalScan"
          >
            选择手机本地音频文件
          </button>
        </div>
      </template>

      <!-- History List -->
      <template v-else>
        <div v-if="sortedHistoryTracks.length === 0" class="py-8 text-center text-xs echo-muted">
          还没有播放记录，去首页挑一首好歌吧 ~
        </div>
        <div v-else class="space-y-2 max-h-[360px] overflow-y-auto no-scrollbar">
          <SongRowCard
            v-for="t in sortedHistoryTracks"
            :key="t.id"
            :track="t"
            compact
            @play="(tr) => player.playTrack(tr, sortedHistoryTracks)"
          />
        </div>
      </template>
    </section>

    <!-- Self-Created & Collected Cloud Playlists (matching desktop sidebar: 自建歌单 | 收藏歌单) -->
    <section class="space-y-3">
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-2 text-sm font-bold">
          <button
            type="button"
            class="transition"
            :class="playlistFilter === 'created' ? 'echo-accent-text' : 'echo-muted'"
            @click="playlistFilter = 'created'"
          >
            自建歌单
          </button>
          <span class="echo-muted text-xs">|</span>
          <button
            type="button"
            class="transition"
            :class="playlistFilter === 'collected' ? 'echo-accent-text' : 'echo-muted'"
            @click="playlistFilter = 'collected'"
          >
            收藏歌单
          </button>
        </div>

        <div class="flex items-center gap-2">
          <button
            type="button"
            class="inline-flex items-center gap-1 rounded-xl echo-card px-2.5 py-1.5 text-xs font-medium echo-text"
            @click="showNewPlaylistPrompt = !showNewPlaylistPrompt"
          >
            <Plus class="h-3.5 w-3.5" />
            新建
          </button>
          <button
            type="button"
            class="inline-flex items-center gap-1 rounded-xl echo-accent-soft px-2.5 py-1.5 text-xs font-semibold echo-accent-text"
            @click="showImportModal = true"
          >
            <FolderInput class="h-3.5 w-3.5" />
            外部导入
          </button>
        </div>
      </div>

      <div v-if="showNewPlaylistPrompt" class="flex items-center gap-2">
        <input
          v-model="newPlaylistName"
          type="text"
          placeholder="输入新歌单名称..."
          class="flex-1 rounded-xl echo-card px-3 py-2 text-xs echo-text outline-none"
          @keyup.enter="handleCreatePlaylist"
        />
        <button
          type="button"
          class="rounded-xl px-3.5 py-2 text-xs font-semibold text-white echo-accent-bg"
          @click="handleCreatePlaylist"
        >
          创建
        </button>
      </div>

      <div v-if="filteredPlaylists.length === 0" class="py-8 text-center text-xs echo-muted echo-surface rounded-2xl">
        {{
          playlistFilter === 'collected'
            ? '暂无收藏的云端歌单'
            : '暂无自建歌单，登录后可自动同步云端歌单'
        }}
      </div>

      <div v-else class="space-y-2.5">
        <div
          v-for="pl in filteredPlaylists"
          :key="pl.id"
          class="echo-card rounded-2xl p-3 flex items-center gap-3 cursor-pointer active:scale-[0.99] transition"
          @click="openPlaylist(pl)"
        >
          <img
            :src="pl.cover || '/logo.png'"
            class="h-13 w-13 rounded-xl object-cover shrink-0"
            alt="cover"
            @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
          />
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5">
              <h4 class="text-sm font-semibold echo-text truncate">{{ pl.name }}</h4>
              <span
                v-if="pl.externalSource"
                class="rounded px-1.5 py-0.5 text-[10px] echo-accent-soft echo-accent-text font-medium shrink-0"
              >
                {{ pl.externalSource }}
              </span>
            </div>
            <p class="mt-0.5 text-xs echo-subtext truncate">
              {{ pl.tracks?.length || pl.trackCount || 0 }} 首 · {{ pl.description }}
            </p>
          </div>
          <button
            v-if="(pl.trackCount || pl.tracks?.length || 0) > 0"
            type="button"
            class="h-8 w-8 rounded-full echo-accent-soft echo-accent-text flex items-center justify-center shrink-0 active:scale-90 transition"
            title="播放歌单"
            @click.stop="quickPlayPlaylist(pl)"
          >
            <Play class="h-3.5 w-3.5 fill-current" />
          </button>
        </div>
      </div>
    </section>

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
