<script setup lang="ts">
import { computed, onBeforeUnmount, ref, watch } from 'vue';
import { X, Sparkles, Loader2, CheckCircle2, Link2 } from 'lucide-vue-next';
import { importExternalPlaylist } from '@/services/kugouApi';
import { detectPlaylistInput, type ExternalPlatform } from '@/services/externalPlaylist';
import { useLibraryStore } from '@/stores/library';
import { usePlayerStore } from '@/stores/player';
import { registerBackHandler } from '@/utils/backHandler';

const props = defineProps<{
  open: boolean;
}>();

const emit = defineEmits<{
  (e: 'close'): void;
}>();

let unregisterBack: (() => void) | null = null;
watch(
  () => props.open,
  (isOpen) => {
    if (isOpen) {
      if (!unregisterBack) {
        unregisterBack = registerBackHandler(() => {
          emit('close');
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

const library = useLibraryStore();
const player = usePlayerStore();

const PLATFORMS: { id: ExternalPlatform; label: string }[] = [
  { id: 'auto', label: '自动识别' },
  { id: 'netease', label: '网易云' },
  { id: 'qq', label: 'QQ音乐' },
  { id: 'kugou', label: '酷狗' },
];

const selectedPlatform = ref<ExternalPlatform>('auto');
const playlistName = ref('');
const rawInput = ref('');
const isImporting = ref(false);
const progressText = ref('');
const progressDone = ref(0);
const progressTotal = ref(0);
const errorMsg = ref('');

const detected = computed(() => detectPlaylistInput(rawInput.value, selectedPlatform.value));

const progressPct = computed(() => {
  if (!progressTotal.value) return 0;
  return Math.min(100, Math.round((progressDone.value / progressTotal.value) * 100));
});

const placeholderText = computed(() => {
  if (selectedPlatform.value === 'netease') {
    return '粘贴网易云歌单链接、分享口令或纯数字 ID\n例如：https://music.163.com/#/playlist?id=3778678 或 3778678';
  }
  if (selectedPlatform.value === 'qq') {
    return '粘贴 QQ 音乐歌单链接、分享口令或纯数字 ID\n例如：https://y.qq.com/n/ryqq/playlist/7382629476 或 7382629476';
  }
  if (selectedPlatform.value === 'kugou') {
    return '粘贴酷狗歌单链接或 specialid\n例如：https://m.kugou.com/plist/list/9126490';
  }
  return '直接粘贴网易云 / QQ音乐 / 酷狗分享文案、歌单链接或短链，或每行一首「歌手 - 歌名」文本';
});

function fillNeteaseDemo() {
  selectedPlatform.value = 'netease';
  playlistName.value = '';
  rawInput.value = 'https://music.163.com/#/playlist?id=3778678';
  errorMsg.value = '';
}

function fillQqDemo() {
  selectedPlatform.value = 'qq';
  playlistName.value = '';
  rawInput.value = 'https://y.qq.com/n/ryqq/playlist/7382629476';
  errorMsg.value = '';
}

async function handleImport() {
  if (!rawInput.value.trim()) {
    errorMsg.value = '请先粘贴网易云 / QQ音乐 / 酷狗歌单链接、ID 或曲目文本';
    return;
  }
  errorMsg.value = '';
  isImporting.value = true;
  progressDone.value = 0;
  progressTotal.value = 0;
  progressText.value = '正在解析歌单数据...';

  try {
    const imported = await importExternalPlaylist(
      rawInput.value,
      playlistName.value,
      (done, total, stage) => {
        progressDone.value = done;
        progressTotal.value = total;
        progressText.value =
          total > 0
            ? `${stage || '正在智能匹配曲库'} (${done}/${total})...`
            : stage || '正在解析歌单数据...';
      },
      selectedPlatform.value,
    );
    library.addImportedPlaylist(imported);
    player.showToast(`🎉 成功导入「${imported.name}」共 ${imported.trackCount} 首歌曲`);
    playlistName.value = '';
    rawInput.value = '';
    selectedPlatform.value = 'auto';
    emit('close');
  } catch (err) {
    errorMsg.value = (err as Error)?.message || '导入失败，请确认歌单已公开或稍后重试';
  } finally {
    isImporting.value = false;
    progressText.value = '';
    progressDone.value = 0;
    progressTotal.value = 0;
  }
}
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition duration-220 ease-out"
      enter-from-class="opacity-0"
      enter-to-class="opacity-100"
      leave-active-class="transition duration-160 ease-in"
      leave-from-class="opacity-100"
      leave-to-class="opacity-0"
    >
      <div
        v-if="open"
        class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
        @click.self="!isImporting && emit('close')"
      >
        <div
          class="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl echo-bg p-5 shadow-2xl border echo-hairline"
          style="padding-bottom: calc(1.25rem + var(--safe-bottom))"
        >
          <div class="flex items-center justify-between">
            <div class="flex items-center gap-2">
              <Sparkles class="h-4.5 w-4.5 echo-accent-text" />
              <h3 class="text-[16px] font-semibold tracking-tight echo-text">跨平台歌单导入</h3>
            </div>
            <button
              type="button"
              :disabled="isImporting"
              class="h-8 w-8 rounded-full echo-tonal flex items-center justify-center echo-subtext active:scale-90 transition disabled:opacity-40"
              @click="emit('close')"
            >
              <X class="h-4 w-4" />
            </button>
          </div>

          <p class="mt-2 text-xs echo-subtext leading-relaxed">
            支持直接粘贴<strong>网易云音乐</strong>、<strong>QQ音乐</strong>、<strong>酷狗</strong>的公开歌单链接 / 分享口令 / 短链 / ID，自动解析并智能匹配酷狗曲库；也支持粘贴每行一首「歌手 - 歌名」文本。
          </p>

          <!-- Platform Selector -->
          <div class="mt-3.5 grid grid-cols-4 gap-1.5 rounded-2xl echo-tonal p-1">
            <button
              v-for="p in PLATFORMS"
              :key="p.id"
              type="button"
              :disabled="isImporting"
              class="rounded-xl py-1.5 text-[11px] font-medium transition-all duration-200"
              :class="
                selectedPlatform === p.id
                  ? 'echo-ink-btn shadow-xs'
                  : 'echo-subtext hover:echo-text'
              "
              @click="selectedPlatform = p.id"
            >
              {{ p.label }}
            </button>
          </div>

          <div class="mt-3.5 space-y-3">
            <div>
              <div class="flex items-center justify-between mb-1.5">
                <label class="text-xs font-medium echo-subtext">歌单链接 / 分享口令 / ID / 文本</label>
                <div class="flex items-center gap-2.5 text-[11px]">
                  <button
                    type="button"
                    :disabled="isImporting"
                    class="echo-accent-text font-medium hover:underline disabled:opacity-40"
                    @click="fillNeteaseDemo"
                  >
                    网易云示例
                  </button>
                  <span class="echo-muted opacity-40">·</span>
                  <button
                    type="button"
                    :disabled="isImporting"
                    class="echo-accent-text font-medium hover:underline disabled:opacity-40"
                    @click="fillQqDemo"
                  >
                    QQ音乐示例
                  </button>
                </div>
              </div>
              <textarea
                v-model="rawInput"
                :disabled="isImporting"
                rows="4"
                :placeholder="placeholderText"
                class="w-full rounded-2xl echo-card px-3.5 py-2.5 text-[13px] echo-text outline-none focus:ring-1 focus:ring-[var(--ink)] resize-none transition disabled:opacity-60"
              ></textarea>

              <!-- Live Detection Chip -->
              <div
                v-if="detected.kind !== 'empty'"
                class="mt-1.5 flex items-center gap-1.5 text-[11px] px-1"
                :class="
                  detected.kind === 'netease' || detected.kind === 'qq' || detected.kind === 'kugou'
                    ? 'text-emerald-600 dark:text-emerald-400'
                    : 'echo-subtext'
                "
              >
                <CheckCircle2
                  v-if="detected.kind === 'netease' || detected.kind === 'qq' || detected.kind === 'kugou'"
                  class="h-3.5 w-3.5 shrink-0"
                />
                <Link2 v-else class="h-3.5 w-3.5 shrink-0" />
                <span class="truncate">{{ detected.label }}</span>
              </div>
            </div>

            <div>
              <label class="block text-xs font-medium echo-subtext mb-1">自定义歌单名称（可选，留空自动使用原歌单名）</label>
              <input
                v-model="playlistName"
                :disabled="isImporting"
                type="text"
                placeholder="例如：我的通勤宝藏歌单"
                class="w-full rounded-2xl echo-card px-3.5 py-2.5 text-[13px] echo-text outline-none focus:ring-1 focus:ring-[var(--ink)] transition disabled:opacity-60"
              />
            </div>

            <p v-if="errorMsg" class="text-xs text-rose-500 leading-relaxed">{{ errorMsg }}</p>

            <!-- Live Progress Indicator -->
            <div v-if="isImporting" class="space-y-1.5">
              <div class="flex items-center justify-between text-[11px] echo-subtext">
                <span class="flex items-center gap-1.5 truncate">
                  <Loader2 class="h-3.5 w-3.5 animate-spin echo-accent-text shrink-0" />
                  <span class="truncate">{{ progressText }}</span>
                </span>
                <span v-if="progressTotal > 0" class="tabular-nums font-medium shrink-0 ml-2">
                  {{ progressPct }}%
                </span>
              </div>
              <div class="h-1 w-full rounded-full echo-tonal overflow-hidden">
                <div
                  class="h-full rounded-full echo-accent-bg transition-all duration-200"
                  :style="{ width: progressTotal > 0 ? `${progressPct}%` : '35%' }"
                ></div>
              </div>
            </div>

            <button
              type="button"
              :disabled="isImporting"
              class="w-full rounded-2xl py-3 text-sm font-semibold echo-ink-btn shadow-md disabled:opacity-50 flex items-center justify-center gap-2 echo-pressable"
              @click="handleImport"
            >
              <Loader2 v-if="isImporting" class="h-4 w-4 animate-spin" />
              <span>{{ isImporting ? '正在解析并匹配曲库...' : '立即解析并导入' }}</span>
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
