import type { Track } from '@/types/music';
import type { DownloadTask } from '@/stores/downloads';

export type TrackSortKey = 'default' | 'title' | 'artist' | 'duration' | 'recent';
export type TrackSortOrder = 'asc' | 'desc';

export interface TrackSortOption {
  key: TrackSortKey;
  label: string;
}

export const TRACK_SORT_OPTIONS: TrackSortOption[] = [
  { key: 'default', label: '默认' },
  { key: 'title', label: '歌名' },
  { key: 'artist', label: '歌手' },
  { key: 'duration', label: '时长' },
  { key: 'recent', label: '时间' },
];

const SORT_STORAGE_KEY = 'androgou_track_sort_prefs_v1';

export interface SavedSortPref {
  key: TrackSortKey;
  order: TrackSortOrder;
}

export function loadSavedSortPref(scope: string): SavedSortPref {
  try {
    const raw = localStorage.getItem(SORT_STORAGE_KEY);
    if (raw) {
      const map = JSON.parse(raw) as Record<string, SavedSortPref>;
      const pref = map[scope] || map['__global__'];
      if (pref && pref.key && (pref.order === 'asc' || pref.order === 'desc')) {
        return pref;
      }
    }
  } catch {
    // ignore
  }
  return { key: 'default', order: 'asc' };
}

export function saveSortPref(scope: string, key: TrackSortKey, order: TrackSortOrder) {
  try {
    const raw = localStorage.getItem(SORT_STORAGE_KEY);
    const map: Record<string, SavedSortPref> = raw ? JSON.parse(raw) : {};
    map[scope] = { key, order };
    localStorage.setItem(SORT_STORAGE_KEY, JSON.stringify(map));
  } catch {
    // ignore
  }
}

const zhCollator = new Intl.Collator('zh-CN', { numeric: true, sensitivity: 'base' });

export function sortTracks(
  tracks: Track[],
  sortKey: TrackSortKey,
  order: TrackSortOrder = 'asc',
): Track[] {
  if (tracks.length <= 1) return tracks;
  const dir = order === 'asc' ? 1 : -1;

  if (sortKey === 'default') {
    return order === 'desc' ? [...tracks].reverse() : tracks;
  }

  const copy = [...tracks];
  switch (sortKey) {
    case 'title':
      return copy.sort((a, b) => zhCollator.compare(a.title || '', b.title || '') * dir);
    case 'artist':
      return copy.sort(
        (a, b) =>
          (zhCollator.compare(a.artist || '', b.artist || '') ||
            zhCollator.compare(a.title || '', b.title || '')) * dir,
      );
    case 'duration':
      return copy.sort((a, b) => ((a.duration || 0) - (b.duration || 0)) * dir);
    case 'recent':
      return copy.sort((a, b) => ((a.addedAt || 0) - (b.addedAt || 0)) * dir);
    default:
      return copy;
  }
}

export function sortDownloadTasks(
  tasks: DownloadTask[],
  sortKey: TrackSortKey,
  order: TrackSortOrder = 'asc',
): DownloadTask[] {
  if (tasks.length <= 1) return tasks;
  const dir = order === 'asc' ? 1 : -1;

  if (sortKey === 'default') {
    return order === 'desc' ? [...tasks].reverse() : tasks;
  }

  const copy = [...tasks];
  switch (sortKey) {
    case 'title':
      return copy.sort(
        (a, b) => zhCollator.compare(a.track.title || '', b.track.title || '') * dir,
      );
    case 'artist':
      return copy.sort(
        (a, b) =>
          (zhCollator.compare(a.track.artist || '', b.track.artist || '') ||
            zhCollator.compare(a.track.title || '', b.track.title || '')) * dir,
      );
    case 'duration':
      return copy.sort((a, b) => ((a.track.duration || 0) - (b.track.duration || 0)) * dir);
    case 'recent':
      return copy.sort(
        (a, b) =>
          ((a.completedAt || a.createdAt || 0) - (b.completedAt || b.createdAt || 0)) * dir,
      );
    default:
      return copy;
  }
}
