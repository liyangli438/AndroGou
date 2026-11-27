<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import { X, Sparkles, Loader2 } from 'lucide-vue-next';
import { importExternalPlaylist } from '@/services/kugouApi';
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

const playlistName = ref('');
const rawInput = ref('');
const isImporting = ref(false);
const progressText = ref('');
const errorMsg = ref('');

const SAMPLE_LIST = `周杰伦 - 晴天
林俊杰 - 达尔文
陶喆 - 普通朋友
孙燕姿 - 我怀念的
郭顶 - 水星记`;

function fillSample() {
  playlistName.value = '华语黄金年代精选';
  rawInput.value = SAMPLE_LIST;
}

async function handleImport() {
  if (!rawInput.value.trim()) {
    errorMsg.value = '请先粘贴歌单链接/ID 或歌曲列表文本';
    return;
  }
  errorMsg.value = '';
  isImporting.value = true;
  progressText.value = '正在解析歌单数据...';

  try {
    const imported = await importExternalPlaylist(
      rawInput.value,
      playlistName.value,
      (done, total) => {
        progressText.value = `正在智能匹配曲库 (${done}/${total})...`;
      },
    );
    library.addImportedPlaylist(imported);
    player.showToast(`🎉 成功导入「${imported.name}」共 ${imported.trackCount} 首歌曲`);
    playlistName.value = '';
    rawInput.value = '';
    emit('close');
  } catch (err) {
    errorMsg.value = (err as Error)?.message || '导入失败，请重试';
  } finally {
    isImporting.value = false;
    progressText.value = '';
  }
}
</script>

<template>
  <Teleport to="body">
    <div
      v-if="open"
      class="fixed inset-0 z-50 flex items-end sm:items-center justify-center bg-black/50 backdrop-blur-xs p-0 sm:p-4"
      @click.self="emit('close')"
    >
      <div
        class="w-full sm:max-w-md rounded-t-3xl sm:rounded-3xl echo-bg p-5 shadow-2xl border border-white/10"
        style="padding-bottom: calc(1.25rem + var(--safe-bottom))"
      >
        <div class="flex items-center justify-between">
          <div class="flex items-center gap-2">
            <Sparkles class="h-5 w-5 echo-accent-text" />
            <h3 class="text-base font-bold echo-text">外部歌单导入</h3>
          </div>
          <button
            type="button"
            class="h-8 w-8 rounded-full echo-card flex items-center justify-center echo-subtext"
            @click="emit('close')"
          >
            <X class="h-4 w-4" />
          </button>
        </div>

        <p class="mt-2 text-xs echo-subtext leading-relaxed">
          支持直接粘贴<strong>酷狗歌单链接 / specialid</strong>，或从网易云、QQ音乐、汽水、Apple Music、Spotify 复制每行一首的「歌手 - 歌名」列表进行跨平台智能匹配。
        </p>

        <div class="mt-4 space-y-3">
          <div>
            <label class="block text-xs font-medium echo-subtext mb-1">自定义歌单名称（可选）</label>
            <input
              v-model="playlistName"
              type="text"
              placeholder="例如：我的通勤宝藏歌单"
              class="w-full rounded-xl echo-card px-3.5 py-2.5 text-sm echo-text outline-none focus:ring-2 focus:ring-[var(--accent)]"
            />
          </div>

          <div>
            <div class="flex items-center justify-between mb-1">
              <label class="text-xs font-medium echo-subtext">歌单链接 / ID 或曲目文本</label>
              <button
                type="button"
                class="text-xs echo-accent-text font-medium"
                @click="fillSample"
              >
                填入示例体验
              </button>
            </div>
            <textarea
              v-model="rawInput"
              rows="5"
              placeholder="粘贴酷狗歌单链接（如 https://m.kugou.com/plist/list/9126490）或每行一首：&#10;周杰伦 - 晴天&#10;林俊杰 - 达尔文"
              class="w-full rounded-xl echo-card px-3.5 py-2.5 text-sm echo-text outline-none focus:ring-2 focus:ring-[var(--accent)] resize-none"
            ></textarea>
          </div>

          <p v-if="errorMsg" class="text-xs text-rose-500">{{ errorMsg }}</p>
          <p v-if="progressText" class="text-xs echo-accent-text flex items-center gap-1.5">
            <Loader2 class="h-3.5 w-3.5 animate-spin" />
            {{ progressText }}
          </p>

          <button
            type="button"
            :disabled="isImporting"
            class="w-full rounded-2xl py-3 text-sm font-semibold text-white echo-accent-bg shadow-md disabled:opacity-50 flex items-center justify-center gap-2 active:scale-[0.99] transition"
            @click="handleImport"
          >
            <Loader2 v-if="isImporting" class="h-4 w-4 animate-spin" />
            <span>{{ isImporting ? '正在导入匹配中...' : '立即解析并导入' }}</span>
          </button>
        </div>
      </div>
    </div>
  </Teleport>
</template>
