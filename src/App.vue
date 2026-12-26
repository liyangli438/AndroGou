<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref, watch } from 'vue';
import { useRoute, useRouter } from 'vue-router';
import { App as CapApp } from '@capacitor/app';
import { Disc3, Library, Settings2 } from 'lucide-vue-next';
import { usePlayerStore } from '@/stores/player';
import { useSettingsStore } from '@/stores/settings';
import { useLibraryStore } from '@/stores/library';
import { dispatchBackStack } from '@/utils/backHandler';
import { useSwipeGesture } from '@/composables/useSwipeGesture';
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

const activeTabIndex = computed(() => {
  if (route.path === '/library') return 1;
  if (route.path === '/settings') return 2;
  return 0;
});

const isRootTabRoute = computed(
  () => route.path === '/' || route.path === '/library' || route.path === '/settings',
);

const isSubRoute = computed(() => route.path === '/explore' || route.path === '/fm');

const pageTransitionName = ref<'page-slide-left' | 'page-slide-right' | 'page-fade'>('page-fade');
let prevTabIndex = activeTabIndex.value;
let prevPath = route.path;

watch(
  () => route.path,
  (nextPath) => {
    const nextIdx = nextPath === '/library' ? 1 : nextPath === '/settings' ? 2 : 0;
    if (nextPath !== prevPath) {
      if (nextIdx > prevTabIndex) {
        pageTransitionName.value = 'page-slide-left';
      } else if (nextIdx < prevTabIndex) {
        pageTransitionName.value = 'page-slide-right';
      } else if (nextPath === '/' && (prevPath === '/explore' || prevPath === '/fm')) {
        pageTransitionName.value = 'page-slide-right';
      } else if (prevPath === '/' && (nextPath === '/explore' || nextPath === '/fm')) {
        pageTransitionName.value = 'page-slide-left';
      } else {
        pageTransitionName.value = 'page-fade';
      }
      prevTabIndex = nextIdx;
      prevPath = nextPath;
    }
  },
);

const hasBlockingOverlay = computed(
  () =>
    player.showFullPlayer ||
    player.showQueueSheet ||
    player.showCommentsSheet ||
    player.showQualitySheet ||
    !!player.pendingDownloadTrack ||
    !!library.pendingAddTrack ||
    !!player.activeArtistName,
);

const mainSwipe = useSwipeGesture({
  axis: 'x',
  threshold: 44,
  velocityThreshold: 0.22,
  maxOffset: 120,
  disabled: () => hasBlockingOverlay.value,
  canSwipeNegative: () => isRootTabRoute.value && activeTabIndex.value < tabs.length - 1,
  canSwipePositive: () =>
    (isRootTabRoute.value && activeTabIndex.value > 0) || isSubRoute.value,
  onSwipeNegative: () => {
    if (isRootTabRoute.value && activeTabIndex.value < tabs.length - 1) {
      pageTransitionName.value = 'page-slide-left';
      router.push(tabs[activeTabIndex.value + 1].path);
    }
  },
  onSwipePositive: () => {
    if (isSubRoute.value) {
      pageTransitionName.value = 'page-slide-right';
      router.push('/');
    } else if (isRootTabRoute.value && activeTabIndex.value > 0) {
      pageTransitionName.value = 'page-slide-right';
      router.push(tabs[activeTabIndex.value - 1].path);
    }
  },
});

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

      <!-- Main Scrollable Page Viewport (Swipe Left/Right to Switch Tabs) -->
      <main
        class="relative flex-1 overflow-y-auto overflow-x-hidden touch-pan-y select-none"
        v-bind="mainSwipe.handlers"
      >
        <div
          class="min-h-full"
          :class="player.currentTrack ? 'pb-24' : ''"
          :style="{
            transform: mainSwipe.offset.value
              ? `translate3d(${mainSwipe.offset.value * 0.42}px, 0, 0)`
              : undefined,
            transition: mainSwipe.isDragging.value
              ? 'none'
              : 'transform 0.32s cubic-bezier(0.22, 1, 0.36, 1)',
            willChange: mainSwipe.isDragging.value ? 'transform' : 'auto',
          }"
        >
          <RouterView v-slot="{ Component, route: currentRoute }">
            <Transition :name="pageTransitionName" mode="out-in">
              <KeepAlive>
                <component :is="Component" :key="currentRoute.path" />
              </KeepAlive>
            </Transition>
          </RouterView>
        </div>
      </main>

      <!-- Truly Floating Mini Player (overlays content directly with no opaque backdrop box) -->
      <div
        v-if="player.currentTrack"
        class="pointer-events-none absolute inset-x-0 z-30"
        :style="{ bottom: 'calc(68px + var(--safe-bottom))' }"
      >
        <div class="pointer-events-auto">
          <MiniPlayerBar />
        </div>
      </div>

      <!-- Bottom Navigation Bar -->
      <nav
        class="shrink-0 z-30 relative bg-[var(--bg-elevated)] backdrop-blur-2xl border-t echo-hairline px-8 pt-2"
        style="padding-bottom: calc(6px + var(--safe-bottom))"
      >
        <!-- Spring Sliding Active Indicator Pill -->
        <div
          class="pointer-events-none absolute top-0 left-8 right-8 h-[2px]"
          aria-hidden="true"
        >
          <div
            class="h-full w-1/3 flex justify-center transition-transform duration-300"
            :style="{
              transform: `translate3d(${activeTabIndex * 100}%, 0, 0)`,
              transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
            }"
          >
            <span class="h-[2px] w-7 rounded-full echo-accent-bg"></span>
          </div>
        </div>

        <div class="grid grid-cols-3">
          <button
            v-for="(tab, idx) in tabs"
            :key="tab.path"
            type="button"
            class="relative flex flex-col items-center justify-center py-1 transition-colors duration-200 active:scale-92"
            :class="activeTabIndex === idx ? 'echo-text' : 'echo-muted'"
            @click="router.push(tab.path)"
          >
            <component
              :is="tab.icon"
              class="h-[20px] w-[20px] transition-transform duration-200"
              :class="activeTabIndex === idx ? 'animate-tab-pop' : ''"
              :stroke-width="activeTabIndex === idx ? 2.1 : 1.55"
            />
            <span class="mt-1 text-[10px] font-medium tracking-[0.04em]">{{ tab.label }}</span>
            <span
              class="mt-0.5 h-[3px] w-[3px] rounded-full transition-all duration-300"
              :class="
                activeTabIndex === idx
                  ? 'echo-accent-bg scale-100 opacity-100'
                  : 'scale-0 opacity-0'
              "
            ></span>
          </button>
        </div>
      </nav>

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
