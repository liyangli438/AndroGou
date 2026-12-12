<script setup lang="ts">
import { computed, onBeforeUnmount, onMounted, ref } from 'vue';
import {
  ArrowDownWideNarrow,
  ArrowUpDown,
  ArrowUpNarrowWide,
  Check,
  ChevronDown,
} from 'lucide-vue-next';
import {
  TRACK_SORT_OPTIONS,
  type TrackSortKey,
  type TrackSortOrder,
} from '@/utils/trackSort';

const props = withDefaults(
  defineProps<{
    sortKey: TrackSortKey;
    sortOrder: TrackSortOrder;
    align?: 'left' | 'right';
  }>(),
  {
    align: 'right',
  },
);

const emit = defineEmits<{
  (e: 'update:sortKey', value: TrackSortKey): void;
  (e: 'update:sortOrder', value: TrackSortOrder): void;
}>();

const rootRef = ref<HTMLElement | null>(null);
const menuOpen = ref(false);

const currentLabel = computed(
  () => TRACK_SORT_OPTIONS.find((opt) => opt.key === props.sortKey)?.label || '默认',
);

const OPTION_HINTS: Record<TrackSortKey, string> = {
  default: '原始顺序',
  title: 'A - Z 拼音',
  artist: '按歌手名',
  duration: '歌曲长度',
  recent: '添加/发行',
};

function selectKey(key: TrackSortKey) {
  emit('update:sortKey', key);
  menuOpen.value = false;
}

function toggleOrder() {
  emit('update:sortOrder', props.sortOrder === 'asc' ? 'desc' : 'asc');
}

function onPointerDown(e: PointerEvent) {
  if (!menuOpen.value) return;
  if (rootRef.value && !rootRef.value.contains(e.target as Node)) {
    menuOpen.value = false;
  }
}

function onKeyDown(e: KeyboardEvent) {
  if (e.key === 'Escape' && menuOpen.value) {
    menuOpen.value = false;
  }
}

onMounted(() => {
  document.addEventListener('pointerdown', onPointerDown);
  window.addEventListener('keydown', onKeyDown);
});

onBeforeUnmount(() => {
  document.removeEventListener('pointerdown', onPointerDown);
  window.removeEventListener('keydown', onKeyDown);
});
</script>

<template>
  <div ref="rootRef" class="relative inline-flex items-center">
    <!-- Segmented Minimalist Pill Trigger -->
    <div
      class="inline-flex items-center rounded-full echo-tonal border echo-hairline p-0.5 text-[11px]"
    >
      <button
        type="button"
        class="inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium echo-text hover:bg-black/[0.04] dark:hover:bg-white/[0.06] active:scale-95 transition"
        :aria-expanded="menuOpen"
        aria-haspopup="listbox"
        @click="menuOpen = !menuOpen"
      >
        <ArrowUpDown class="h-3 w-3 echo-muted shrink-0" :stroke-width="1.8" />
        <span>{{ currentLabel }}</span>
        <ChevronDown
          class="h-3 w-3 echo-muted shrink-0 transition-transform duration-200"
          :class="{ 'rotate-180': menuOpen }"
          :stroke-width="2"
        />
      </button>

      <span class="h-3 w-[1px] bg-black/[0.08] dark:bg-white/[0.1] mx-0.5"></span>

      <button
        type="button"
        class="inline-flex items-center gap-1 rounded-full px-2.5 py-1 font-medium echo-text hover:bg-black/[0.04] dark:hover:bg-white/[0.06] active:scale-95 transition"
        :title="sortOrder === 'asc' ? '当前正序，点击切换倒序' : '当前倒序，点击切换正序'"
        @click="toggleOrder"
      >
        <ArrowUpNarrowWide
          v-if="sortOrder === 'asc'"
          class="h-3 w-3 echo-accent-text shrink-0"
          :stroke-width="2"
        />
        <ArrowDownWideNarrow
          v-else
          class="h-3 w-3 echo-accent-text shrink-0"
          :stroke-width="2"
        />
        <span>{{ sortOrder === 'asc' ? '正序' : '倒序' }}</span>
      </button>
    </div>

    <!-- Frosted Glass Popover Menu -->
    <Transition
      enter-active-class="transition duration-150 ease-out"
      enter-from-class="opacity-0 scale-95 -translate-y-1"
      enter-to-class="opacity-100 scale-100 translate-y-0"
      leave-active-class="transition duration-110 ease-in"
      leave-from-class="opacity-100 scale-100 translate-y-0"
      leave-to-class="opacity-0 scale-95 -translate-y-1"
    >
      <div
        v-if="menuOpen"
        role="listbox"
        class="absolute top-full mt-2 z-50 w-[164px] rounded-[18px] echo-glass p-1.5 space-y-0.5 origin-top"
        :class="align === 'left' ? 'left-0' : 'right-0'"
      >
        <div class="px-2.5 pt-1 pb-1 text-[10px] font-medium tracking-[0.06em] echo-muted uppercase">
          排序方式
        </div>
        <button
          v-for="opt in TRACK_SORT_OPTIONS"
          :key="opt.key"
          type="button"
          role="option"
          :aria-selected="sortKey === opt.key"
          class="w-full flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-left transition active:scale-[0.98]"
          :class="
            sortKey === opt.key
              ? 'echo-tonal echo-text font-semibold'
              : 'echo-subtext hover:bg-black/[0.03] dark:hover:bg-white/[0.04]'
          "
          @click="selectKey(opt.key)"
        >
          <div class="min-w-0">
            <div class="text-[12px] leading-tight">{{ opt.label }}</div>
            <div class="text-[10px] echo-muted leading-tight mt-0.5">{{ OPTION_HINTS[opt.key] }}</div>
          </div>
          <Check
            v-if="sortKey === opt.key"
            class="h-3.5 w-3.5 echo-accent-text shrink-0"
            :stroke-width="2.4"
          />
        </button>
      </div>
    </Transition>
  </div>
</template>
