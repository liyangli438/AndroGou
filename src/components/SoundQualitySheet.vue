<script setup lang="ts">
import { Check, Loader2, X } from 'lucide-vue-next';
import { usePlayerStore } from '@/stores/player';
import type { QualityOption } from '@/types/music';

const player = usePlayerStore();

function handleSelect(opt: QualityOption) {
  player.selectSoundQuality(opt.quality);
}
</script>

<template>
  <Teleport to="body">
    <Transition
      enter-active-class="transition duration-200 ease-out"
      enter-from-class="opacity-0 translate-y-6"
      enter-to-class="opacity-100 translate-y-0"
      leave-active-class="transition duration-150 ease-in"
      leave-from-class="opacity-100 translate-y-0"
      leave-to-class="opacity-0 translate-y-6"
    >
      <div
        v-if="player.showQualitySheet"
        class="fixed inset-0 z-[70] flex items-end sm:items-center justify-center bg-black/45 backdrop-blur-xs p-0 sm:p-4"
        @click.self="player.showQualitySheet = false"
      >
        <div
          class="w-full sm:w-[320px] rounded-t-3xl sm:rounded-3xl echo-bg p-4 shadow-2xl border border-black/5 dark:border-white/10"
          style="padding-bottom: calc(1rem + var(--safe-bottom))"
        >
          <!-- Header matching desktop screenshot ("音质选择 / 播放音质") -->
          <div class="flex items-start justify-between px-2 pt-1 pb-3 border-b border-black/5 dark:border-white/5">
            <div>
              <h3 class="text-base font-bold echo-text leading-tight">音质选择</h3>
              <p class="mt-0.5 text-xs echo-subtext">播放音质</p>
            </div>
            <div class="flex items-center gap-2">
              <Loader2
                v-if="player.isSwitchingQuality"
                class="h-4 w-4 animate-spin echo-accent-text"
              />
              <button
                type="button"
                class="h-7 w-7 rounded-full echo-card flex items-center justify-center echo-muted"
                @click="player.showQualitySheet = false"
              >
                <X class="h-3.5 w-3.5" />
              </button>
            </div>
          </div>

          <!-- 7 Quality Tiers List -->
          <div class="mt-2 space-y-1 max-h-[68vh] overflow-y-auto no-scrollbar">
            <button
              v-for="opt in player.displayQualityOptions"
              :key="opt.quality"
              type="button"
              class="w-full flex items-center justify-between rounded-2xl px-3.5 py-2.5 text-left transition active:scale-[0.99]"
              :class="[
                player.activeQuality === opt.quality && !opt.disabledReason
                  ? 'echo-accent-soft'
                  : 'hover:bg-black/[0.03] dark:hover:bg-white/[0.04]',
                opt.disabledReason ? 'opacity-45 cursor-not-allowed' : 'cursor-pointer',
              ]"
              @click="handleSelect(opt)"
            >
              <!-- Left: Quality Name & Size / VIP Restriction -->
              <div class="min-w-0 pr-3">
                <div
                  class="text-sm font-bold leading-snug"
                  :class="
                    player.activeQuality === opt.quality && !opt.disabledReason
                      ? 'echo-accent-text'
                      : 'echo-text'
                  "
                >
                  {{ opt.label }}
                </div>
                <div
                  v-if="opt.disabledReason || opt.sizeText"
                  class="mt-0.5 text-xs leading-tight"
                  :class="
                    player.activeQuality === opt.quality && !opt.disabledReason
                      ? 'echo-accent-text opacity-85'
                      : 'echo-subtext'
                  "
                >
                  {{ opt.disabledReason || opt.sizeText }}
                </div>
              </div>

              <!-- Right: Badge [SD / HQ / SQ / HR / VPT / VPC / VPA] + Active Checkmark -->
              <div class="flex items-center gap-2 shrink-0">
                <span
                  class="inline-flex items-center justify-center min-w-[34px] rounded-md px-1.5 py-0.5 text-[10px] font-extrabold tracking-tight border"
                  :class="
                    player.activeQuality === opt.quality && !opt.disabledReason
                      ? 'echo-accent-text border-[var(--accent)]/40 bg-[var(--accent)]/10'
                      : opt.disabledReason
                        ? 'echo-muted border-current/25'
                        : 'text-indigo-500 dark:text-sky-400 border-indigo-400/35 dark:border-sky-400/35 bg-indigo-500/5 dark:bg-sky-400/10'
                  "
                >
                  {{ opt.badge }}
                </span>

                <div class="w-4 flex items-center justify-center">
                  <Check
                    v-if="player.activeQuality === opt.quality && !opt.disabledReason"
                    class="h-4 w-4 echo-accent-text"
                    :stroke-width="2.6"
                  />
                </div>
              </div>
            </button>
          </div>
        </div>
      </div>
    </Transition>
  </Teleport>
</template>
