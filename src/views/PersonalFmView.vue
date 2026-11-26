<script setup lang="ts">
import { computed, onMounted } from 'vue';
import { useRouter } from 'vue-router';
import {
  ChevronLeft,
  Heart,
  HeartOff,
  HeartPulse,
  Loader2,
  Pause,
  Play,
  RefreshCw,
  SkipForward,
  Tag,
} from 'lucide-vue-next';
import { usePlayerStore } from '@/stores/player';
import { useLibraryStore } from '@/stores/library';
import SongRowCard from '@/components/SongRowCard.vue';
import type { PersonalFmMode, PersonalFmPoolId } from '@/services/kugouConceptNative';

const router = useRouter();
const player = usePlayerStore();
const library = useLibraryStore();

const SONG_POOLS: { id: PersonalFmPoolId; label: string; desc: string }[] = [
  { id: 0, label: '口味', desc: '根据口味' },
  { id: 1, label: '风格', desc: '根据风格' },
  { id: 2, label: '探索', desc: '探索发现' },
];

const FM_MODES: { id: PersonalFmMode; label: string; title: string }[] = [
  { id: 'normal', label: '红心', title: '红心 Radio' },
  { id: 'small', label: '小众', title: '小众 Radio' },
  { id: 'peak', label: '速览', title: '速览 Radio' },
  { id: 'radio', label: '电台', title: '电台 Radio' },
];

const currentModeMeta = computed(
  () => FM_MODES.find((m) => m.id === player.fmMode) || FM_MODES[0],
);

const currentPoolMeta = computed(
  () => SONG_POOLS.find((p) => p.id === player.fmSongPoolId) || SONG_POOLS[0],
);

const activeFmTrack = computed(() => {
  if (player.isPersonalFm && player.currentTrack) return player.currentTrack;
  return player.fmTracks[0] || null;
});

const isFmPlaying = computed(
  () =>
    player.isPersonalFm &&
    player.isPlaying &&
    activeFmTrack.value &&
    player.currentTrack?.id === activeFmTrack.value.id,
);

const isFavActive = computed(() => library.isFavorite(activeFmTrack.value));

function handleHeroPlayToggle() {
  if (!activeFmTrack.value) {
    player.loadPersonalFm({ autoPlay: true });
    return;
  }
  if (player.isPersonalFm && player.currentTrack?.id === activeFmTrack.value.id) {
    player.togglePlay();
  } else {
    player.playFmTrack(activeFmTrack.value);
  }
}

function handleToggleFavActive() {
  if (!activeFmTrack.value) return;
  const nextLiked = !library.isFavorite(activeFmTrack.value);
  library.toggleFavorite(activeFmTrack.value);
  player.reportFmFavoriteFeedback(activeFmTrack.value, nextLiked);
  player.showToast(nextLiked ? '❤️ 已加入我喜欢并优化 FM 推荐' : '已取消红心');
}

onMounted(() => {
  if (player.fmTracks.length === 0) {
    player.loadPersonalFm({ autoPlay: false });
  }
});
</script>

<template>
  <div class="px-4 pt-3 pb-10 space-y-5">
    <!-- Top Nav Bar -->
    <div class="flex items-center justify-between">
      <button
        type="button"
        class="inline-flex items-center gap-1 rounded-full echo-card px-3 py-1.5 text-xs font-semibold echo-text active:scale-95 transition"
        @click="router.push('/')"
      >
        <ChevronLeft class="h-4 w-4" />
        返回推荐
      </button>

      <div class="flex items-center gap-2">
        <button
          type="button"
          :disabled="player.fmLoading"
          class="inline-flex items-center gap-1 rounded-full echo-card px-3 py-1.5 text-xs font-medium echo-subtext active:scale-95 transition"
          @click="player.loadPersonalFm({ autoPlay: player.isPersonalFm, action: 'play' })"
        >
          <RefreshCw class="h-3.5 w-3.5" :class="{ 'animate-spin': player.fmLoading }" />
          换一批
        </button>
        <span
          class="rounded-lg px-2 py-1 text-[11px] font-extrabold tracking-wide"
          style="background-color: var(--vip-bg); color: var(--vip-text)"
        >
          FM
        </span>
      </div>
    </div>

    <!-- Desktop-Parity Header Block -->
    <div class="flex items-start gap-3.5">
      <div
        class="h-20 w-20 rounded-2xl shrink-0 flex items-center justify-center shadow-md text-white"
        style="
          background: linear-gradient(135deg, var(--accent) 0%, rgba(160, 128, 96, 0.78) 100%);
        "
      >
        <HeartPulse class="h-9 w-9" :stroke-width="2.1" />
      </div>

      <div class="min-w-0 flex-1 space-y-1">
        <h1 class="text-xl font-extrabold tracking-tight echo-text">私人 FM</h1>
        <p class="text-xs echo-subtext leading-snug">
          实时推送契合口味的音乐，随反馈动态更新专属歌单。
        </p>
        <div class="flex items-center gap-1.5 text-[11px] echo-muted truncate pt-0.5">
          <Tag class="h-3 w-3 shrink-0 echo-accent-text" />
          <span class="font-semibold echo-subtext">{{ currentModeMeta.title }}</span>
          <span>·</span>
          <span>{{ currentPoolMeta.desc }}</span>
          <template v-if="activeFmTrack">
            <span>·</span>
            <span class="truncate">{{ activeFmTrack.title }} · {{ activeFmTrack.artist }}</span>
          </template>
        </div>
      </div>
    </div>

    <!-- 3 Song Pool Tabs (口味 | 风格 | 探索) matching desktop screenshot -->
    <div class="inline-flex items-center rounded-2xl echo-surface p-1 gap-1">
      <button
        v-for="pool in SONG_POOLS"
        :key="pool.id"
        type="button"
        class="rounded-xl px-4 py-1.5 text-xs font-bold transition active:scale-95"
        :class="
          player.fmSongPoolId === pool.id
            ? 'echo-card echo-accent-text shadow-xs'
            : 'echo-subtext'
        "
        @click="player.setFmSongPool(pool.id)"
      >
        {{ pool.label }}
      </button>
    </div>

    <!-- Hero Dark Glass Radio Card (4 Modes: 红心 / 小众 / 速览 / 电台) -->
    <div
      class="relative overflow-hidden rounded-3xl p-4 text-white shadow-xl"
      style="background: linear-gradient(145deg, #3c3228 0%, #241e19 52%, #171412 100%)"
    >
      <!-- Ambient Cover Glow -->
      <img
        v-if="activeFmTrack?.cover"
        :src="activeFmTrack.cover"
        alt=""
        class="pointer-events-none absolute -right-10 -bottom-10 h-44 w-44 rounded-full object-cover blur-2xl opacity-30"
      />

      <!-- 4 Mode Switcher Pills inside Radio Card -->
      <div class="relative z-10 flex items-center gap-1 rounded-xl bg-white/10 p-1 backdrop-blur-xs">
        <button
          v-for="m in FM_MODES"
          :key="m.id"
          type="button"
          class="flex-1 rounded-lg py-1.5 text-xs font-bold transition"
          :class="
            player.fmMode === m.id
              ? 'bg-white/22 text-white shadow-xs'
              : 'text-white/60 hover:text-white/85'
          "
          @click="player.setFmMode(m.id)"
        >
          {{ m.label }}
        </button>
      </div>

      <!-- Radio Title & Current Track -->
      <div class="relative z-10 mt-5 mb-5">
        <h2 class="text-2xl font-extrabold tracking-tight">{{ currentModeMeta.title }}</h2>
        <p class="mt-1 text-xs text-white/75 truncate">
          <template v-if="player.fmLoading">正在调频拉取专属推荐...</template>
          <template v-else-if="activeFmTrack">
            {{ activeFmTrack.title }} · {{ activeFmTrack.artist }}
          </template>
          <template v-else>点击右侧按钮开启你的专属电台</template>
        </p>
      </div>

      <!-- Bottom Row: Waveform Bars + Dislike (garbage) + Skip + Play/Pause -->
      <div class="relative z-10 flex items-center justify-between">
        <!-- Animated Mini Waveform Bars -->
        <div class="flex items-end gap-1 h-5 opacity-75">
          <span
            v-for="i in 10"
            :key="i"
            class="w-0.5 rounded-full bg-white/80 transition-all duration-300"
            :class="isFmPlaying ? 'animate-pulse' : ''"
            :style="{
              height: isFmPlaying
                ? `${30 + ((i * 29) % 70)}%`
                : `${25 + ((i * 17) % 45)}%`,
              animationDelay: `${i * 80}ms`,
            }"
          ></span>
        </div>

        <div class="flex items-center gap-2.5">
          <button
            type="button"
            class="h-9 w-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/85 active:scale-90 transition"
            title="不喜欢（移出并减少类似推荐）"
            @click="player.dislikeFmTrack(activeFmTrack)"
          >
            <HeartOff class="h-4 w-4" />
          </button>

          <button
            type="button"
            class="h-9 w-9 rounded-full bg-white/10 hover:bg-white/20 flex items-center justify-center text-white/85 active:scale-90 transition"
            title="切下一首 FM"
            @click="player.isPersonalFm ? player.playNext() : player.loadPersonalFm({ autoPlay: true })"
          >
            <SkipForward class="h-4 w-4" />
          </button>

          <button
            type="button"
            class="h-11 w-11 rounded-full flex items-center justify-center text-white shadow-lg active:scale-95 transition"
            style="background-color: var(--accent)"
            @click="handleHeroPlayToggle"
          >
            <Loader2 v-if="player.fmLoading || player.isLoading" class="h-5 w-5 animate-spin" />
            <Pause v-else-if="isFmPlaying" class="h-5 w-5 fill-current" />
            <Play v-else class="h-5 w-5 fill-current ml-0.5" />
          </button>
        </div>
      </div>
    </div>

    <!-- Horizontal Circular Vinyl Disc Carousel (matching desktop screenshot!) -->
    <section v-if="player.fmTracks.length > 0" class="space-y-2.5">
      <div class="flex items-center justify-between">
        <span class="text-xs font-bold echo-subtext">唱片漫游 · 点击任意唱片立即切播</span>
        <span class="text-[11px] echo-muted">{{ player.fmTracks.length }} 首待播</span>
      </div>

      <div class="flex items-center gap-4 overflow-x-auto no-scrollbar py-2 px-1">
        <button
          v-for="track in player.fmTracks"
          :key="track.id"
          type="button"
          class="group flex flex-col items-center shrink-0 w-24 space-y-1.5 active:scale-95 transition"
          @click="player.playFmTrack(track)"
        >
          <div
            class="relative h-22 w-22 rounded-full p-1 transition-all duration-300 shadow-md"
            :class="
              activeFmTrack?.id === track.id
                ? 'ring-2 ring-[var(--accent)] scale-105 bg-slate-900'
                : 'bg-slate-800/80 opacity-85 group-hover:opacity-100'
            "
          >
            <img
              :src="track.cover || '/logo.png'"
              :alt="track.title"
              class="h-full w-full rounded-full object-cover"
              @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
            />
            <span
              v-if="activeFmTrack?.id === track.id"
              class="absolute inset-0 m-auto h-4 w-4 rounded-full bg-black/50 border-2 border-white/80"
            ></span>
          </div>
          <span
            class="w-full truncate text-[11px] font-semibold text-center"
            :class="activeFmTrack?.id === track.id ? 'echo-accent-text' : 'echo-text'"
          >
            {{ track.title }}
          </span>
          <span class="w-full truncate text-[10px] echo-muted text-center -mt-1">
            {{ track.artist }}
          </span>
        </button>
      </div>
    </section>

    <!-- Now Playing Card ("当前播放" matching bottom of desktop screenshot) -->
    <section v-if="activeFmTrack" class="rounded-3xl echo-surface p-4 space-y-3">
      <div class="flex items-center justify-between">
        <h3 class="text-xs font-bold echo-subtext">当前播放</h3>
        <div class="flex items-center gap-2">
          <button
            type="button"
            class="inline-flex items-center gap-1 rounded-xl echo-card px-2.5 py-1 text-xs font-medium transition"
            :class="isFavActive ? 'text-rose-500' : 'echo-subtext'"
            @click="handleToggleFavActive"
          >
            <Heart class="h-3.5 w-3.5" :fill="isFavActive ? 'currentColor' : 'none'" />
            {{ isFavActive ? '已红心' : '红心' }}
          </button>
          <button
            type="button"
            class="inline-flex items-center gap-1 rounded-xl echo-card px-2.5 py-1 text-xs font-medium echo-subtext"
            @click="player.dislikeFmTrack(activeFmTrack)"
          >
            <HeartOff class="h-3.5 w-3.5" />
            不喜欢
          </button>
        </div>
      </div>

      <div
        class="flex items-center gap-3.5 cursor-pointer"
        @click="player.showFullPlayer = true"
      >
        <img
          :src="activeFmTrack.cover || '/logo.png'"
          :alt="activeFmTrack.title"
          class="h-18 w-18 rounded-2xl object-cover shadow-md shrink-0"
          @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
        />
        <div class="min-w-0 flex-1">
          <h4 class="text-base font-extrabold echo-text truncate">{{ activeFmTrack.title }}</h4>
          <p class="mt-0.5 text-xs echo-subtext truncate">
            {{ activeFmTrack.artist }}
            <template v-if="activeFmTrack.album"> · {{ activeFmTrack.album }}</template>
          </p>
          <div class="mt-2 flex items-center gap-1.5">
            <span
              v-if="activeFmTrack.isVip"
              class="rounded px-1.5 py-0.5 text-[10px] font-bold"
              style="background-color: var(--vip-bg); color: var(--vip-text)"
            >
              VIP
            </span>
            <span
              v-if="activeFmTrack.hasSq"
              class="rounded px-1.5 py-0.5 text-[10px] font-bold"
              style="background-color: var(--sq-bg); color: var(--sq-text)"
            >
              SQ
            </span>
            <span class="text-[11px] echo-muted">点击查看逐字歌词与热评 &gt;</span>
          </div>
        </div>
      </div>
    </section>

    <!-- Upcoming FM Queue -->
    <section v-if="player.fmTracks.length > 1" class="space-y-2.5">
      <h3 class="text-xs font-bold echo-subtext px-1">专属 FM 队列</h3>
      <div class="space-y-2">
        <SongRowCard
          v-for="(t, idx) in player.fmTracks"
          :key="t.id"
          :track="t"
          :index="idx"
          compact
          @play="(tr) => player.playFmTrack(tr)"
        />
      </div>
    </section>
  </div>
</template>
