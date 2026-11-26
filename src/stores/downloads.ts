import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import { Capacitor } from '@capacitor/core';
import { Directory, Filesystem } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import {
  DOWNLOAD_FORMATS,
  downloadTrackWithFormat,
  triggerBrowserBlobDownload,
  type DownloadFormatChoice,
} from '@/services/downloader';
import type { SoundQuality, Track } from '@/types/music';

export type DownloadStatus = 'queued' | 'downloading' | 'completed' | 'failed';

export interface DownloadTask {
  id: string;
  track: Track;
  formatId: string;
  formatLabel: string;
  badge: string;
  quality: SoundQuality;
  preferMp3: boolean;
  defaultExt: 'mp3' | 'ogg' | 'flac';
  includeLyrics: boolean;
  status: DownloadStatus;
  progress: number;
  stage: string;
  receivedBytes: number;
  totalBytes: number;
  filename: string;
  savedPath: string;
  nativeUri?: string;
  error?: string;
  createdAt: number;
  completedAt?: number;
}

const STORAGE_KEY = 'echo_music_downloads_v1';
const IDB_NAME = 'echo_music_download_blobs_v1';
const IDB_STORE = 'audio_blobs';
const MAX_CONCURRENCY = 2;

declare global {
  interface Window {
    EchoAndroidBridge?: {
      openDownloadFolder?: (relativePath: string) => boolean;
    };
  }
}

function openBlobDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(IDB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(IDB_STORE)) {
        db.createObjectStore(IDB_STORE);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

async function saveBlobToIdb(id: string, blob: Blob): Promise<void> {
  try {
    const db = await openBlobDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).put(blob, id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore storage quota errors
  }
}

async function loadBlobFromIdb(id: string): Promise<Blob | null> {
  try {
    const db = await openBlobDb();
    const blob = await new Promise<Blob | null>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readonly');
      const req = tx.objectStore(IDB_STORE).get(id);
      req.onsuccess = () => resolve((req.result as Blob) || null);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return blob;
  } catch {
    return null;
  }
}

async function deleteBlobFromIdb(id: string): Promise<void> {
  try {
    const db = await openBlobDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(IDB_STORE, 'readwrite');
      tx.objectStore(IDB_STORE).delete(id);
      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
    db.close();
  } catch {
    // ignore
  }
}

export const useDownloadStore = defineStore('downloads', () => {
  const tasks = ref<DownloadTask[]>([]);
  const runtimeBlobUrls = new Map<string, string>();
  let runningCount = 0;

  // Hydrate saved download history (interrupted downloads become failed/retryable)
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed)) {
        tasks.value = parsed.map((t: DownloadTask) =>
          t.status === 'downloading' || t.status === 'queued'
            ? { ...t, status: 'failed', stage: '下载已中断，点击重试', error: '上次会话中断' }
            : t,
        );
      }
    }
  } catch {
    // ignore
  }

  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(tasks.value.slice(0, 200)));
    } catch {
      // ignore
    }
  }

  const activeTasks = computed(() =>
    tasks.value.filter((t) => t.status === 'downloading' || t.status === 'queued'),
  );
  const completedTasks = computed(() => tasks.value.filter((t) => t.status === 'completed'));
  const failedTasks = computed(() => tasks.value.filter((t) => t.status === 'failed'));

  function makeTaskId(track: Track, formatId: string): string {
    return `${track.hash || track.id}__${formatId}`;
  }

  function enqueue(
    track: Track,
    format: DownloadFormatChoice,
    includeLyrics = true,
  ): { task: DownloadTask; alreadyExists: boolean } {
    const id = makeTaskId(track, format.id);
    const existing = tasks.value.find((t) => t.id === id);

    if (existing) {
      if (existing.status === 'queued' || existing.status === 'downloading') {
        return { task: existing, alreadyExists: true };
      }
      if (existing.status === 'completed') {
        return { task: existing, alreadyExists: true };
      }
      // Failed task: reset and re-enqueue
      existing.status = 'queued';
      existing.progress = 0;
      existing.stage = '排队中...';
      existing.error = undefined;
      existing.includeLyrics = includeLyrics;
      persist();
      processQueue();
      return { task: existing, alreadyExists: false };
    }

    const task: DownloadTask = {
      id,
      track: { ...track },
      formatId: format.id,
      formatLabel: format.label,
      badge: format.badge,
      quality: format.quality,
      preferMp3: format.preferMp3,
      defaultExt: format.defaultExt,
      includeLyrics,
      status: 'queued',
      progress: 0,
      stage: '排队等待下载...',
      receivedBytes: 0,
      totalBytes: 0,
      filename: `${track.artist} - ${track.title}.${format.defaultExt}`,
      savedPath: Capacitor.isNativePlatform()
        ? `内部存储/Documents/EchoMusic/`
        : '浏览器下载目录',
      createdAt: Date.now(),
    };

    tasks.value.unshift(task);
    persist();
    processQueue();
    return { task, alreadyExists: false };
  }

  function processQueue() {
    while (runningCount < MAX_CONCURRENCY) {
      const next = tasks.value.find((t) => t.status === 'queued');
      if (!next) break;
      runningCount++;
      runTask(next).finally(() => {
        runningCount = Math.max(0, runningCount - 1);
        processQueue();
      });
    }
  }

  async function runTask(task: DownloadTask) {
    task.status = 'downloading';
    task.progress = 3;
    task.stage = '准备后台下载...';
    task.error = undefined;
    persist();

    const fmt: DownloadFormatChoice =
      DOWNLOAD_FORMATS.find((f) => f.id === task.formatId) || {
        id: task.formatId,
        label: task.formatLabel,
        sublabel: '',
        badge: task.badge,
        quality: task.quality,
        preferMp3: task.preferMp3,
        defaultExt: task.defaultExt,
      };

    try {
      const res = await downloadTrackWithFormat(task.track, fmt, {
        includeLyrics: task.includeLyrics,
        onProgress: (pct, stage, received, total) => {
          task.progress = pct;
          task.stage = stage;
          if (typeof received === 'number') task.receivedBytes = received;
          if (typeof total === 'number' && total > 0) task.totalBytes = total;
        },
      });

      task.filename = res.filename;
      task.savedPath = res.savedPath;
      task.nativeUri = res.nativeUri;
      task.totalBytes = res.totalBytes || task.totalBytes;
      task.receivedBytes = task.totalBytes;
      task.progress = 100;
      task.stage = '下载完成';
      task.status = 'completed';
      task.completedAt = Date.now();

      if (res.blob) {
        await saveBlobToIdb(task.id, res.blob);
        const prevUrl = runtimeBlobUrls.get(task.id);
        if (prevUrl) URL.revokeObjectURL(prevUrl);
        runtimeBlobUrls.set(task.id, URL.createObjectURL(res.blob));
      }

      persist();
    } catch (err) {
      task.status = 'failed';
      task.error = (err as Error)?.message || '下载失败';
      task.stage = task.error;
      persist();
    }
  }

  function retryTask(id: string) {
    const task = tasks.value.find((t) => t.id === id);
    if (!task) return;
    task.status = 'queued';
    task.progress = 0;
    task.stage = '重新排队中...';
    task.error = undefined;
    persist();
    processQueue();
  }

  async function removeTask(id: string) {
    const idx = tasks.value.findIndex((t) => t.id === id);
    if (idx < 0) return;
    const [removed] = tasks.value.splice(idx, 1);
    const blobUrl = runtimeBlobUrls.get(id);
    if (blobUrl) {
      URL.revokeObjectURL(blobUrl);
      runtimeBlobUrls.delete(id);
    }
    await deleteBlobFromIdb(id);

    if (Capacitor.isNativePlatform() && removed.filename) {
      await Filesystem.deleteFile({
        path: `EchoMusic/${removed.filename}`,
        directory: Directory.Documents,
      }).catch(() => {});
    }
    persist();
  }

  /**
   * Build a directly playable local Track from a completed download task.
   */
  async function resolvePlayableLocalTrack(task: DownloadTask): Promise<Track | null> {
    if (task.status !== 'completed') return null;

    if (Capacitor.isNativePlatform()) {
      let uri = task.nativeUri;
      if (!uri && task.filename) {
        try {
          const uriRes = await Filesystem.getUri({
            path: `EchoMusic/${task.filename}`,
            directory: Directory.Documents,
          });
          uri = uriRes.uri;
          task.nativeUri = uri;
          persist();
        } catch {
          // ignore
        }
      }
      if (uri) {
        return {
          ...task.track,
          id: `dl_${task.id}`,
          source: 'local',
          localBlobUrl: Capacitor.convertFileSrc(uri),
        };
      }
      return null;
    }

    // Web: load from runtime map or IndexedDB cache
    let url = runtimeBlobUrls.get(task.id);
    if (!url) {
      const blob = await loadBlobFromIdb(task.id);
      if (blob) {
        url = URL.createObjectURL(blob);
        runtimeBlobUrls.set(task.id, url);
      }
    }
    if (!url) return null;

    return {
      ...task.track,
      id: `dl_${task.id}`,
      source: 'local',
      localBlobUrl: url,
    };
  }

  /**
   * Open the downloaded file location on Android (via native Documents/file manager bridge or Share)
   * or re-export / copy filename on Web preview.
   */
  async function openFileLocation(task: DownloadTask): Promise<string> {
    if (Capacitor.isNativePlatform()) {
      // 1. Try native Android bridge to open Documents/EchoMusic folder directly in file manager
      try {
        const opened = window.EchoAndroidBridge?.openDownloadFolder?.('Documents/EchoMusic');
        if (opened) {
          return `已打开文件位置：${task.savedPath}`;
        }
      } catch {
        // fallback below
      }

      // 2. Fallback: open system share / file chooser with the downloaded file URI
      try {
        let uri = task.nativeUri;
        if (!uri && task.filename) {
          const uriRes = await Filesystem.getUri({
            path: `EchoMusic/${task.filename}`,
            directory: Directory.Documents,
          });
          uri = uriRes.uri;
        }
        if (uri) {
          await Share.share({
            title: task.filename,
            text: `已保存至 ${task.savedPath}`,
            url: uri,
            dialogTitle: '查看或分享音频文件',
          });
          return `文件路径：${task.savedPath}`;
        }
      } catch {
        // ignore
      }

      try {
        await navigator.clipboard.writeText(task.savedPath);
      } catch {
        // ignore
      }
      return `已保存至 ${task.savedPath}（路径已复制）`;
    }

    // Web preview: browser security prevents opening OS Explorer directly,
    // so we copy filename & re-trigger save if user wants to locate it in browser downloads.
    try {
      await navigator.clipboard.writeText(task.filename);
    } catch {
      // ignore
    }
    const blob = await loadBlobFromIdb(task.id);
    if (blob) {
      triggerBrowserBlobDownload(blob, task.filename);
      return `已保存到浏览器下载目录（按 Ctrl+J 可打开文件夹），文件名已复制：${task.filename}`;
    }
    return `文件位于浏览器下载目录（按 Ctrl+J 查看）：${task.filename}`;
  }

  return {
    tasks,
    activeTasks,
    completedTasks,
    failedTasks,
    enqueue,
    retryTask,
    removeTask,
    resolvePlayableLocalTrack,
    openFileLocation,
  };
});
