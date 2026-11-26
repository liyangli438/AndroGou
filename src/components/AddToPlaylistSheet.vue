<script setup lang="ts">
import { computed, ref } from 'vue';
import { FolderPlus, Plus, X } from 'lucide-vue-next';
import { useLibraryStore } from '@/stores/library';
import { usePlayerStore } from '@/stores/player';

const library = useLibraryStore();
const player = usePlayerStore();

const newName = ref('');
const creating = ref(false);

const ownedPlaylists = computed(() =>
  library.userPlaylists.filter((pl) => pl.isOwnedCloud !== false),
);

async function pickPlaylist(playlistId: string, playlistName: string) {
  const track = library.pendingAddTrack;
  if (!track) return;
  await library.addTrackToPlaylist(playlistId, track);
  library.pendingAddTrack = null;
  player.showToast(`已收藏至「${playlistName}」`);
}

async function createAndAdd() {
  const name = newName.value.trim();
  const track = library.pendingAddTrack;
  if (!name || !track) return;
  creating.value = true;
  try {
    const pl = await library.createPlaylist(name);
    await library.addTrackToPlaylist(pl.id, track);
    newName.value = '';
    library.pendingAddTrack = null;
    player.showToast(`已新建「${pl.name}」并收藏该歌曲`);
  } finally {
    creating.value = false;
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="library.pendingAddTrack"
      class="fixed inset-0 z-[75] flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs"
      @click.self="library.pendingAddTrack = null"
    >
      <div
        class="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl echo-bg p-5 shadow-2xl space-y-4"
        style="padding-bottom: calc(1.25rem + var(--safe-bottom))"
      >
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2 min-w-0">
            <FolderPlus class="h-4 w-4 echo-accent-text shrink-0" />
            <h3 class="text-sm font-bold echo-text truncate">
              收藏「{{ library.pendingAddTrack.title }}」到歌单
            </h3>
          </div>
          <button
            type="button"
            class="h-7 w-7 rounded-full echo-card flex items-center justify-center echo-muted shrink-0"
            @click="library.pendingAddTrack = null"
          >
            <X class="h-3.5 w-3.5" />
          </button>
        </div>

        <!-- Quick Create New Playlist -->
        <div class="flex items-center gap-2">
          <input
            v-model="newName"
            type="text"
            placeholder="新建歌单并直接加入..."
            class="flex-1 rounded-xl echo-card px-3 py-2 text-xs echo-text outline-none"
            @keyup.enter="createAndAdd"
          />
          <button
            type="button"
            :disabled="creating || !newName.trim()"
            class="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold text-white echo-accent-bg disabled:opacity-45 shrink-0"
            @click="createAndAdd"
          >
            <Plus class="h-3.5 w-3.5" />
            新建
          </button>
        </div>

        <!-- Existing Owned Playlists -->
        <div class="max-h-64 overflow-y-auto space-y-2 no-scrollbar">
          <button
            v-for="pl in ownedPlaylists"
            :key="pl.id"
            type="button"
            class="w-full flex items-center gap-3 rounded-2xl echo-card p-2.5 text-left active:scale-[0.99] transition"
            @click="pickPlaylist(pl.id, pl.name)"
          >
            <img
              :src="pl.cover || '/logo.png'"
              alt="cover"
              class="h-10 w-10 rounded-xl object-cover shrink-0"
              @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
            />
            <div class="min-w-0 flex-1">
              <div class="text-xs font-bold echo-text truncate">{{ pl.name }}</div>
              <div class="text-[11px] echo-subtext">
                {{ pl.tracks?.length || pl.trackCount || 0 }} 首
              </div>
            </div>
          </button>

          <p v-if="ownedPlaylists.length === 0" class="py-6 text-center text-xs echo-muted">
            暂无自建歌单，可在上方输入框直接新建
          </p>
        </div>
      </div>
    </div>
  </Teleport>
</template>
