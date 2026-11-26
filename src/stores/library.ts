import { defineStore } from 'pinia';
import { computed, ref } from 'vue';
import {
  addTrackToNativeCloudPlaylist,
  createNativeCloudPlaylist,
  deleteTrackFromNativeCloudPlaylist,
  enrichCloudTracksMetadata,
  fetchNativeCloudPlaylistTracks,
  fetchNativeUserPlaylists,
} from '@/services/kugouConceptNative';
import { getPlaylistDetail } from '@/services/kugouApi';
import { useSettingsStore } from '@/stores/settings';
import { parseLocalAudioMetadata } from '@/utils/id3';
import type { Playlist, Track, UserProfile } from '@/types/music';

const LIB_STORAGE_KEY = 'echo_music_android_library_v2';
const EXT_REGEX = /\.(mp3|flac|ogg|wav|m4a|aac|ape|opus|mkv)$/i;

function sanitizeTrackTitle(track: Track): Track {
  if (track.source === 'local') return track;
  const cleanTitle = track.title.replace(EXT_REGEX, '').trim();
  if (cleanTitle === track.title) return track;
  return { ...track, title: cleanTitle };
}

export const useLibraryStore = defineStore('library', () => {
  const settings = useSettingsStore();

  const favorites = ref<Track[]>([]);
  const history = ref<Track[]>([]);
  const localTracks = ref<Track[]>([]);
  const userPlaylists = ref<Playlist[]>([]);
  const likedCloudListId = ref<number | null>(null);
  const syncingCloud = ref(false);
  const loadingFavorites = ref(false);

  // Pending track for "Add to Playlist" modal
  const pendingAddTrack = ref<Track | null>(null);

  // Hydrate persisted library and strip any legacy .mp3/.flac title extensions immediately
  try {
    const raw = localStorage.getItem(LIB_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (Array.isArray(parsed.favorites)) {
        favorites.value = parsed.favorites.map(sanitizeTrackTitle);
      }
      if (Array.isArray(parsed.history)) {
        history.value = parsed.history.map(sanitizeTrackTitle);
      }
      if (Array.isArray(parsed.userPlaylists)) {
        userPlaylists.value = parsed.userPlaylists.map((pl: Playlist) => ({
          ...pl,
          tracks: Array.isArray(pl.tracks) ? pl.tracks.map(sanitizeTrackTitle) : pl.tracks,
        }));
      }
      if (typeof parsed.likedCloudListId === 'number') {
        likedCloudListId.value = parsed.likedCloudListId;
      }
    }
  } catch {
    // ignore
  }

  function persist() {
    try {
      localStorage.setItem(
        LIB_STORAGE_KEY,
        JSON.stringify({
          favorites: favorites.value.filter((t) => t.source !== 'local').slice(0, 500),
          history: history.value.filter((t) => t.source !== 'local').slice(0, 100),
          userPlaylists: userPlaylists.value,
          likedCloudListId: likedCloudListId.value,
        }),
      );
    } catch {
      // ignore
    }
  }

  const favoriteSet = computed(
    () => new Set(favorites.value.map((t) => (t.hash || t.id).toLowerCase())),
  );

  function isFavorite(track?: Track | null): boolean {
    if (!track) return false;
    return favoriteSet.value.has((track.hash || track.id).toLowerCase());
  }

  async function toggleFavorite(track: Track) {
    const clean = sanitizeTrackTitle(track);
    const key = (clean.hash || clean.id).toLowerCase();
    const idx = favorites.value.findIndex((t) => (t.hash || t.id).toLowerCase() === key);
    const user = settings.userProfile;

    if (idx >= 0) {
      const removed = favorites.value[idx];
      favorites.value.splice(idx, 1);
      persist();

      if (user && likedCloudListId.value && removed.fileid) {
        deleteTrackFromNativeCloudPlaylist(likedCloudListId.value, removed.fileid, user).catch(
          () => {},
        );
      }
    } else {
      favorites.value.unshift({ ...clean, addedAt: Date.now() });
      persist();

      if (user && likedCloudListId.value && clean.source === 'kugou') {
        addTrackToNativeCloudPlaylist(likedCloudListId.value, clean, user)
          .then(() => {
            const likedPl = userPlaylists.value.find((p) => p.isLikedPlaylist);
            if (likedPl) {
              fetchNativeCloudPlaylistTracks(likedPl, user)
                .then((cloudFavs) => {
                  if (cloudFavs.length > 0) {
                    favorites.value = cloudFavs;
                    likedPl.tracks = cloudFavs;
                    likedPl.trackCount = cloudFavs.length;
                    persist();
                  }
                })
                .catch(() => {});
            }
          })
          .catch(() => {});
      }
    }
  }

  function recordHistory(track: Track) {
    const clean = sanitizeTrackTitle(track);
    const key = (clean.hash || clean.id).toLowerCase();
    history.value = [
      { ...clean, addedAt: Date.now() },
      ...history.value.filter((t) => (t.hash || t.id).toLowerCase() !== key),
    ].slice(0, 100);
    persist();
  }

  function clearHistory() {
    history.value = [];
    persist();
  }

  /**
   * Progressively enriches remaining >80 cloud tracks' covers & SQ/VIP badges in background
   */
  function enrichRemainingInBackground(
    tracks: Track[],
    user: UserProfile,
    onUpdated: (updated: Track[]) => void,
  ) {
    const remaining = tracks.filter((t) => !t.cover || t.cover === '/logo.png');
    if (remaining.length === 0) return;

    enrichCloudTracksMetadata(tracks, user, 0)
      .then((enriched) => {
        onUpdated(enriched);
        persist();
      })
      .catch(() => {});
  }

  async function syncAllFromCloud(userOverride?: UserProfile | null): Promise<{
    playlistCount: number;
    favoriteCount: number;
  }> {
    const user = userOverride ?? settings.userProfile;
    if (!user || !user.token || !user.userid) {
      return { playlistCount: 0, favoriteCount: 0 };
    }

    syncingCloud.value = true;
    loadingFavorites.value = true;

    try {
      const cloudLists = await fetchNativeUserPlaylists(user);

      const localOnlyLists = userPlaylists.value.filter(
        (p) =>
          !p.cloudListId &&
          !p.globalCollectionId &&
          !p.listCreateGid &&
          p.externalSource !== '酷狗云歌单' &&
          p.id !== 'default-chill',
      );

      const prevMap = new Map(userPlaylists.value.map((p) => [p.id, p]));
      for (const cl of cloudLists) {
        const prev = prevMap.get(cl.id);
        if (prev?.tracks && prev.tracks.length > 0 && prev.trackCount === cl.trackCount) {
          cl.tracks = prev.tracks.map(sanitizeTrackTitle);
          if (cl.cover === '/logo.png' && prev.cover !== '/logo.png') {
            cl.cover = prev.cover;
          }
        }
      }

      userPlaylists.value = [...cloudLists, ...localOnlyLists];

      const likedPl = cloudLists.find((p) => p.isLikedPlaylist);
      let favCount = favorites.value.length;

      if (likedPl) {
        if (likedPl.cloudListId) {
          likedCloudListId.value = likedPl.cloudListId;
        }
        const likedTracks = (await fetchNativeCloudPlaylistTracks(likedPl, user)).map(
          sanitizeTrackTitle,
        );
        favorites.value = likedTracks;
        likedPl.tracks = likedTracks;
        likedPl.trackCount = likedTracks.length;
        if (likedTracks[0]?.cover && likedPl.cover === '/logo.png') {
          likedPl.cover = likedTracks[0].cover;
        }
        favCount = likedTracks.length;

        // Enrich any songs beyond the initial 80 in background so all 300+ favorites get covers!
        enrichRemainingInBackground(likedTracks, user, (enriched) => {
          favorites.value = enriched;
          likedPl.tracks = enriched;
        });
      }

      persist();
      return {
        playlistCount: cloudLists.length,
        favoriteCount: favCount,
      };
    } finally {
      syncingCloud.value = false;
      loadingFavorites.value = false;
    }
  }

  async function loadPlaylistTracks(pl: Playlist, forceRefresh = false): Promise<Track[]> {
    if (!forceRefresh && pl.tracks && pl.tracks.length > 0) {
      return pl.tracks.map(sanitizeTrackTitle);
    }

    const user = settings.userProfile;
    let loaded: Track[] = [];

    if (user && (pl.cloudListId || pl.globalCollectionId || pl.listCreateGid)) {
      loaded = (await fetchNativeCloudPlaylistTracks(pl, user)).map(sanitizeTrackTitle);
    } else if (/^\d+$/.test(pl.id)) {
      const detail = await getPlaylistDetail(pl.id);
      loaded = (detail.tracks || []).map(sanitizeTrackTitle);
    }

    const target = userPlaylists.value.find((item) => item.id === pl.id);
    if (target) {
      target.tracks = loaded;
      target.trackCount = loaded.length || target.trackCount;
      if (loaded[0]?.cover && (!target.cover || target.cover === '/logo.png')) {
        target.cover = loaded[0].cover;
      }
      if (target.isLikedPlaylist && loaded.length > 0) {
        favorites.value = loaded;
      }
      persist();

      if (user && loaded.length > 80) {
        enrichRemainingInBackground(loaded, user, (enriched) => {
          target.tracks = enriched;
        });
      }
    }

    return loaded;
  }

  function resetCloudCollections() {
    likedCloudListId.value = null;
    userPlaylists.value = userPlaylists.value.filter(
      (p) =>
        !p.cloudListId &&
        !p.globalCollectionId &&
        !p.listCreateGid &&
        p.externalSource !== '酷狗云歌单',
    );
    favorites.value = favorites.value.filter((t) => t.source === 'local');
    persist();
  }

  async function createPlaylist(name: string, description = '自建歌单'): Promise<Playlist> {
    const cleanName = name.trim() || '新建歌单';
    const user = settings.userProfile;

    if (user?.token && user?.userid) {
      try {
        const ok = await createNativeCloudPlaylist(cleanName, user);
        if (ok) {
          await syncAllFromCloud(user);
          const created = userPlaylists.value.find((p) => p.name === cleanName);
          if (created) return created;
        }
      } catch {
        // fallback to local creation
      }
    }

    const pl: Playlist = {
      id: `pl-${Date.now()}`,
      name: cleanName,
      description,
      cover: '/logo.png',
      creator: '我创建的',
      trackCount: 0,
      tracks: [],
      isUserCreated: true,
      externalSource: '本地歌单',
    };
    userPlaylists.value.unshift(pl);
    persist();
    return pl;
  }

  function addImportedPlaylist(pl: Playlist) {
    const existingIdx = userPlaylists.value.findIndex((p) => p.id === pl.id);
    if (existingIdx >= 0) {
      userPlaylists.value[existingIdx] = pl;
    } else {
      userPlaylists.value.unshift(pl);
    }
    persist();
  }

  function deleteUserPlaylist(id: string) {
    userPlaylists.value = userPlaylists.value.filter((p) => p.id !== id);
    persist();
  }

  async function addTrackToPlaylist(playlistId: string, track: Track): Promise<boolean> {
    const pl = userPlaylists.value.find((p) => p.id === playlistId);
    if (!pl) return false;
    const clean = sanitizeTrackTitle(track);
    if (!pl.tracks) pl.tracks = [];

    const exists = pl.tracks.some(
      (t) => (t.hash || t.id).toLowerCase() === (clean.hash || clean.id).toLowerCase(),
    );
    if (!exists) {
      pl.tracks.unshift(clean);
      pl.trackCount = Math.max(pl.tracks.length, (pl.trackCount || 0) + 1);
      if ((!pl.cover || pl.cover === '/logo.png') && clean.cover) {
        pl.cover = clean.cover;
      }
      persist();
    }

    // Sync to KuGou cloud playlist if owned cloud list
    const user = settings.userProfile;
    if (user?.token && pl.cloudListId && pl.isOwnedCloud !== false && clean.source === 'kugou') {
      try {
        await addTrackToNativeCloudPlaylist(pl.cloudListId, clean, user);
        if (pl.isLikedPlaylist && !isFavorite(clean)) {
          favorites.value.unshift(clean);
          persist();
        }
      } catch {
        // local state kept
      }
    }
    return true;
  }

  async function scanLocalFiles(fileList: FileList | File[]): Promise<Track[]> {
    const files = Array.from(fileList).filter(
      (f) => f.type.startsWith('audio/') || /\.(mp3|flac|wav|ogg|m4a|aac|opus)$/i.test(f.name),
    );
    const added: Track[] = [];

    for (const file of files) {
      const meta = await parseLocalAudioMetadata(file);
      const blobUrl = URL.createObjectURL(file);
      const localId = `local-${file.name}-${file.size}`;

      const duration = await new Promise<number>((resolve) => {
        const probe = new Audio();
        const timer = setTimeout(() => resolve(0), 1500);
        probe.preload = 'metadata';
        probe.onloadedmetadata = () => {
          clearTimeout(timer);
          resolve(Number.isFinite(probe.duration) ? Math.round(probe.duration) : 0);
        };
        probe.onerror = () => {
          clearTimeout(timer);
          resolve(0);
        };
        probe.src = blobUrl;
      });

      const track: Track = {
        id: localId,
        hash: localId,
        title: meta.title,
        artist: meta.artist,
        album: meta.album,
        cover: meta.coverUrl || '/logo.png',
        duration,
        hasSq: /\.flac|\.wav/i.test(file.name),
        hasHq: true,
        source: 'local',
        localBlobUrl: blobUrl,
        addedAt: Date.now(),
      };

      const existingIdx = localTracks.value.findIndex((t) => t.id === localId);
      if (existingIdx >= 0) {
        localTracks.value[existingIdx] = track;
      } else {
        localTracks.value.unshift(track);
      }
      added.push(track);
    }

    return added;
  }

  return {
    favorites,
    history,
    localTracks,
    userPlaylists,
    likedCloudListId,
    syncingCloud,
    loadingFavorites,
    pendingAddTrack,
    isFavorite,
    toggleFavorite,
    recordHistory,
    clearHistory,
    syncAllFromCloud,
    loadPlaylistTracks,
    resetCloudCollections,
    createPlaylist,
    addImportedPlaylist,
    deleteUserPlaylist,
    addTrackToPlaylist,
    scanLocalFiles,
  };
});
