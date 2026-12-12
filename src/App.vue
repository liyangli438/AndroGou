<script setup lang="ts">
import { onBeforeUnmount, onMounted } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { App as CapApp } from '@capacitor/app';
import { Disc3, Library, Settings2 } from 'lucide-vue-next';
import { usePlayerStore } from '@/stores/player';
import { useSettingsStore } from '@/stores/settings';
import { useLibraryStore } from '@/stores/library';
import { dispatchBackStack } from '@/utils/backHandler';
import MiniPlayerBar from '@/components/MiniPlayerBar.vue';
import FullPlayerModal from '@/components/FullPlayerModal.vue';
import SoundQualitySheet from '@/components/SoundQualitySheet.vue';
import AddToPlaylistSheet from '@/components/AddToPlaylistSheet.vue';
import ArtistDetailSheet from '@/components/ArtistDetailSheet.vue';
import DownloadSheet from '@/components/DownloadSheet.vue';
import CommentsSheet from '@/components/CommentsSheet.vue';
import QueueSheet from '@/components/QueueSheet.vue';

const route = useRoute();
const router = useRouter();
const player = usePlayerStore();
const settings = useSettingsStore();
const library = useLibraryStore();

const tabs = [
  { path: '/', label: '首页', icon: Disc3 },
  { path: '/library', label: '音乐库', icon: Library },
  { path: '/settings', label: '设置', icon: Settings2 },
];

let lastRootBackAt = 0;

function handleBackPress(allowMinimize = false): boolean {
  if (player.pendingDownloadTrack) {
    player.pendingDownloadTrack = null;
    return true;
  }
  if (library.pendingAddTrack) {
    library.pendingAddTrack = null;
    return true;
  }
  if (player.showQualitySheet) {
    player.showQualitySheet = false;
    return true;
  }
  if (player.showCommentsSheet) {
    player.showCommentsSheet = false;
    return true;
  }
  if (player.showQueueSheet) {
    player.showQueueSheet = false;
    return true;
  }
  if (player.showFullPlayer) {
    player.showFullPlayer = false;
    return true;
  }
  // Dismiss topmost registered overlay/sheet (PlaylistDetailSheet, ImportPlaylistModal, ArtistDetailSheet, etc.)
  if (dispatchBackStack()) {
    return true;
  }
  if (player.activeArtistName) {
    player.closeArtist();
    return true;
  }
  if (route.path !== '/') {
    router.push('/');
    return true;
  }
  if (allowMinimize) {
    const now = Date.now();
    if (now - lastRootBackAt < 2000) {
      lastRootBackAt = 0;
      CapApp.minimizeApp();
    } else {
      lastRootBackAt = now;
      player.showToast('再返回一次回到桌面', 1800);
    }
    return true;
  }
  return false;
}

function onKeyDown(e: KeyboardEvent) {
  if (e.key !== 'Escape') return;
  const tag = (e.target as HTMLElement | null)?.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
  handleBackPress(false);
}

onMounted(() => {
  settings.applyDomTheme();

  // Automatically sync cloud favorites & playlists on launch if user is logged in!
  if (settings.userProfile?.token && settings.userProfile?.userid) {
    library.syncAllFromCloud(settings.userProfile).catch(() => {});
  }

  window.addEventListener('keydown', onKeyDown);

  CapApp.addListener('backButton', () => {
    handleBackPress(true);
  }).catch(() => {});
});

onBeforeUnmount(() => {
  window.removeEventListener('keydown', onKeyDown);
});
</script>

<template>
  <div class="h-full w-full flex justify-center echo-bg overflow-hidden">
    <div
      class="relative h-full w-full max-w-[480px] flex flex-col echo-bg sm:border-x sm:border-black/5 dark:sm:border-white/5 sm:shadow-2xl"
      style="padding-top: var(--safe-top)"
    >
      <!-- Toast Banner -->
      <Transition
        enter-active-class="transition duration-200 ease-out"
        enter-from-class="-translate-y-4 opacity-0"
        enter-to-class="translate-y-0 opacity-100"
        leave-active-class="transition duration-150 ease-in"
        leave-from-class="opacity-100"
        leave-to-class="opacity-0"
      >
        <div
          v-if="player.toastMessage"
          class="pointer-events-none fixed top-4 left-1/2 -translate-x-1/2 z-[80] max-w-[88vw] rounded-2xl bg-slate-900/90 text-white px-4 py-2 text-xs font-medium shadow-xl backdrop-blur-md text-center"
        >
          {{ player.toastMessage }}
        </div>
      </Transition>

      <!-- Main Scrollable Page Viewport -->
      <main class="flex-1 overflow-y-auto overflow-x-hidden">
        <RouterView v-slot="{ Component }">
          <KeepAlive>
            <component :is="Component" />
          </KeepAlive>
        </RouterView>
      </main>

      <!-- Floating Mini Player + Bottom Navigation Bar -->
      <div class="shrink-0 z-30 pt-1" style="padding-bottom: var(--safe-bottom)">
        <MiniPlayerBar />

        <nav
          class="bg-[var(--bg-elevated)] backdrop-blur-2xl border-t echo-hairline px-8 pt-2 pb-1.5 grid grid-cols-3"
        >
          <button
            v-for="tab in tabs"
            :key="tab.path"
            type="button"
            class="relative flex flex-col items-center justify-center py-1 transition active:scale-95"
            :class="
              (route.path === tab.path || (tab.path === '/' && (route.path === '/explore' || route.path === '/fm')))
                ? 'echo-text'
                : 'echo-muted'
            "
            @click="router.push(tab.path)"
          >
            <component
              :is="tab.icon"
              class="h-[20px] w-[20px] transition-transform"
              :stroke-width="
                (route.path === tab.path || (tab.path === '/' && (route.path === '/explore' || route.path === '/fm')))
                  ? 2.1
                  : 1.55
              "
            />
            <span class="mt-1 text-[10px] font-medium tracking-[0.04em]">{{ tab.label }}</span>
            <span
              v-if="route.path === tab.path || (tab.path === '/' && (route.path === '/explore' || route.path === '/fm'))"
              class="mt-0.5 h-[3px] w-[3px] rounded-full echo-accent-bg"
            ></span>
            <span v-else class="mt-0.5 h-[3px] w-[3px]"></span>
          </button>
        </nav>
      </div>

      <!-- Global Player Overlays -->
      <FullPlayerModal />
      <ArtistDetailSheet />
      <SoundQualitySheet />
      <DownloadSheet />
      <AddToPlaylistSheet />
      <CommentsSheet />
      <QueueSheet />
    </div>
  </div>
</template>
