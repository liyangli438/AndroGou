<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import {
  UserCheck,
  CheckCircle2,
  Gift,
  LogOut,
  QrCode,
  Smartphone,
  KeyRound,
  RefreshCw,
  CloudDownload,
  ExternalLink,
  Sun,
  Moon,
  Monitor,
  Check,
  ChevronRight,
} from 'lucide-vue-next';
import {
  claimDailyConceptVip,
  loginByCellphone,
  sendLoginCaptcha,
} from '@/services/kugouApi';
import {
  checkNativeQrLogin,
  createNativeQrLogin,
  fetchNativeVipDetail,
} from '@/services/kugouConceptNative';
import { ACCENT_PRESETS, useSettingsStore } from '@/stores/settings';
import { usePlayerStore } from '@/stores/player';
import { useLibraryStore } from '@/stores/library';

const settings = useSettingsStore();
const player = usePlayerStore();
const library = useLibraryStore();

// Login Method Tabs: 'qr' (Default, Zero-Config!), 'sms', 'token'
const loginTab = ref<'qr' | 'sms' | 'token'>('qr');
const qrPlatform = ref<'lite' | 'standard'>('lite');
const qrImage = ref('');
const qrKey = ref('');
const qrJumpUrl = ref('');
const qrStatusText = ref('点击生成登录二维码');
const qrLoading = ref(false);
let qrPollTimer: ReturnType<typeof setInterval> | null = null;

// SMS Login state
const mobileInput = ref('');
const captchaInput = ref('');
const smsCooldown = ref(0);
const sendingSms = ref(false);
let cooldownTimer: ReturnType<typeof setInterval> | null = null;
const loginBusy = ref(false);

// Manual Token state
const manualToken = ref('');
const manualUserId = ref('');

const syncingCloud = ref(false);

const QUALITY_TIERS = [
  { id: '128', label: 'SD' },
  { id: '320', label: 'HQ' },
  { id: 'flac', label: 'SQ' },
  { id: 'high', label: 'Hi-Res' },
] as const;

const SLEEP_OPTIONS = [0, 15, 30, 45, 60] as const;

function getQualityTierIndex(): number {
  const idx = QUALITY_TIERS.findIndex((q) => q.id === settings.soundQuality);
  return idx >= 0 ? idx : 1;
}

function getSleepOptionIndex(): number {
  const idx = SLEEP_OPTIONS.findIndex((m) => m === settings.sleepTimerMinutes);
  return idx >= 0 ? idx : 0;
}

function stopQrPolling() {
  if (qrPollTimer) {
    clearInterval(qrPollTimer);
    qrPollTimer = null;
  }
}

async function generateQrCode() {
  stopQrPolling();
  qrLoading.value = true;
  qrStatusText.value = '正在向酷狗概念版网关申请安全二维码...';
  try {
    const res = await createNativeQrLogin(qrPlatform.value);
    qrKey.value = res.qrKey;
    qrImage.value = res.qrImageBase64;
    qrJumpUrl.value = res.qrUrl;
    qrStatusText.value =
      qrPlatform.value === 'lite'
        ? '请使用「酷狗概念版 / 酷狗音乐 App」扫码授权'
        : '请使用「酷狗音乐 App」扫码授权';

    qrPollTimer = setInterval(async () => {
      if (!qrKey.value || settings.userProfile) {
        stopQrPolling();
        return;
      }
      try {
        const check = await checkNativeQrLogin(qrKey.value, qrPlatform.value);
        if (check.status === 0) {
          qrStatusText.value = '二维码已过期，请点击刷新重试';
          stopQrPolling();
        } else if (check.status === 1) {
          qrStatusText.value = '等待手机扫码中...';
        } else if (check.status === 2) {
          qrStatusText.value = '✅ 已扫码，请在手机端点击「确认登录」';
        } else if (check.status === 4 && check.profile) {
          stopQrPolling();
          settings.userProfile = check.profile;
          player.showToast(`🎉 登录成功！欢迎回来，${check.profile.nickname}`);
          handleSyncCloudPlaylists(true);
        }
      } catch {
        // ignore transient poll error
      }
    }, 2200);
  } catch (err) {
    qrStatusText.value = (err as Error)?.message || '二维码获取失败，请点击重试';
  } finally {
    qrLoading.value = false;
  }
}

watch(
  [loginTab, qrPlatform, () => settings.userProfile],
  ([tab, , profile]) => {
    if (!profile && tab === 'qr') {
      generateQrCode();
    } else {
      stopQrPolling();
    }
  },
  { immediate: true },
);

onBeforeUnmount(() => {
  stopQrPolling();
  if (cooldownTimer) clearInterval(cooldownTimer);
});

async function handleSendCode() {
  if (smsCooldown.value > 0 || sendingSms.value) return;
  if (!/^1\d{10}$/.test(mobileInput.value.trim())) {
    player.showToast('请输入有效的 11 位手机号码');
    return;
  }
  sendingSms.value = true;
  try {
    await sendLoginCaptcha(mobileInput.value.trim());
    player.showToast('📱 短信验证码已直接发送，请注意查收');
    smsCooldown.value = 60;
    if (cooldownTimer) clearInterval(cooldownTimer);
    cooldownTimer = setInterval(() => {
      if (smsCooldown.value > 1) smsCooldown.value--;
      else {
        smsCooldown.value = 0;
        if (cooldownTimer) clearInterval(cooldownTimer);
      }
    }, 1000);
  } catch (err) {
    player.showToast((err as Error)?.message || '发送验证码失败，推荐使用扫码登录', 4000);
  } finally {
    sendingSms.value = false;
  }
}

async function handleSmsOrTokenLogin() {
  if (loginTab.value === 'token') {
    if (!manualToken.value.trim() || !manualUserId.value.trim()) {
      player.showToast('请填写完整的 userid 与 token');
      return;
    }
    const baseProfile = {
      userid: manualUserId.value.trim(),
      token: manualToken.value.trim(),
      nickname: `概念听友_${manualUserId.value.trim().slice(-4)}`,
      avatar: '/logo.png',
      authPlatform: 'lite' as const,
      isVip: true,
      vipTypeLabel: '概念版账号',
      level: 6,
    };
    try {
      const vip = await fetchNativeVipDetail(baseProfile);
      baseProfile.isVip = vip.isVip;
      baseProfile.vipTypeLabel = vip.label;
    } catch {
      // ignore
    }
    settings.userProfile = baseProfile;
    player.showToast('🎉 已保存登录凭证');
    handleSyncCloudPlaylists(true);
    return;
  }

  if (!mobileInput.value.trim() || !captchaInput.value.trim()) {
    player.showToast('请填写手机号与收到的短信验证码');
    return;
  }
  loginBusy.value = true;
  try {
    const profile = await loginByCellphone(mobileInput.value.trim(), captchaInput.value.trim());
    settings.userProfile = profile;
    player.showToast(`🎉 欢迎回来，${profile.nickname}`);
    handleSyncCloudPlaylists(true);
  } catch (err) {
    player.showToast((err as Error)?.message || '登录失败');
  } finally {
    loginBusy.value = false;
  }
}

async function handleClaimVip() {
  try {
    const msg = await claimDailyConceptVip();
    if (settings.userProfile) {
      settings.userProfile = {
        ...settings.userProfile,
        isVip: true,
        vipType: 6,
        vipTypeLabel: '概念畅听 VIP',
      };
    }
    player.showToast(msg, 3500);
  } catch (err) {
    player.showToast((err as Error)?.message || '领取失败');
  }
}

async function handleSyncCloudPlaylists(silent = false) {
  if (!settings.userProfile) return;
  syncingCloud.value = true;
  try {
    const res = await library.syncAllFromCloud(settings.userProfile);
    if (!silent) {
      player.showToast(
        `☁️ 已同步 ${res.playlistCount} 个云歌单与 ${res.favoriteCount} 首我最喜爱歌曲`,
      );
    }
  } catch {
    if (!silent) player.showToast('同步云歌单失败，请稍后重试');
  } finally {
    syncingCloud.value = false;
  }
}

function logout() {
  settings.userProfile = null;
  library.resetCloudCollections();
  player.showToast('已退出当前账号');
}
</script>

<template>
  <div class="px-4 pt-3 pb-10 space-y-5">
    <div>
      <h1 class="text-xl font-extrabold echo-text">账号与设置</h1>
      <p class="text-xs echo-subtext mt-0.5">内置酷狗概念版原生加密引擎 · 免配置扫码即登</p>
    </div>

    <!-- 1. Zero-Config Native Account Login & Daily Concept VIP (PROMINENT TOP CARD) -->
    <section class="rounded-3xl echo-surface p-4 space-y-3.5">
      <div class="flex items-center justify-between">
        <div class="flex items-center gap-2">
          <UserCheck class="h-4 w-4 echo-accent-text" />
          <h2 class="text-sm font-bold echo-text">酷狗概念版账号 · 免配置直连登录</h2>
        </div>
        <span
          class="rounded-full px-2 py-0.5 text-[10px] font-bold echo-accent-soft echo-accent-text"
        >
          无需外部服务器
        </span>
      </div>

      <!-- LOGGED IN STATE -->
      <template v-if="settings.userProfile">
        <div class="echo-card rounded-2xl p-3.5 space-y-3">
          <div class="flex items-center justify-between gap-2">
            <div class="flex items-center gap-3 min-w-0">
              <img
                :src="settings.userProfile.avatar || '/logo.png'"
                alt="avatar"
                class="h-12 w-12 rounded-2xl object-cover shrink-0 shadow-xs"
                @error="(e) => ((e.target as HTMLImageElement).src = '/logo.png')"
              />
              <div class="min-w-0">
                <div class="flex items-center gap-1.5">
                  <span class="text-sm font-bold echo-text truncate">
                    {{ settings.userProfile.nickname }}
                  </span>
                  <CheckCircle2 class="h-4 w-4 text-emerald-500 shrink-0" />
                </div>
                <div class="mt-0.5 flex items-center gap-1.5">
                  <span
                    class="rounded px-1.5 py-0.5 text-[10px] font-bold"
                    style="background-color: var(--vip-bg); color: var(--vip-text)"
                  >
                    {{ settings.userProfile.vipTypeLabel }}
                  </span>
                  <span class="text-[11px] echo-muted">UID: {{ settings.userProfile.userid }}</span>
                </div>
              </div>
            </div>

            <button
              type="button"
              class="p-2 rounded-xl echo-surface echo-muted hover:text-rose-500 shrink-0"
              title="退出登录"
              @click="logout"
            >
              <LogOut class="h-4 w-4" />
            </button>
          </div>

          <div class="grid grid-cols-2 gap-2.5 pt-1">
            <button
              type="button"
              class="inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-bold text-white echo-accent-bg shadow-xs active:scale-95 transition"
              @click="handleClaimVip"
            >
              <Gift class="h-4 w-4" />
              领取今日概念 VIP
            </button>
            <button
              type="button"
              :disabled="syncingCloud"
              class="inline-flex items-center justify-center gap-1.5 rounded-xl py-2.5 text-xs font-semibold echo-surface echo-text active:scale-95 transition"
              @click="handleSyncCloudPlaylists(false)"
            >
              <CloudDownload class="h-4 w-4 echo-accent-text" />
              {{ syncingCloud ? '同步中...' : '同步云端歌单' }}
            </button>
          </div>
        </div>
      </template>

      <!-- LOGGED OUT STATE (QR / SMS / Token) -->
      <template v-else>
        <!-- 3 Login Mode Pills -->
        <div class="grid grid-cols-3 gap-2">
          <button
            type="button"
            class="flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition"
            :class="
              loginTab === 'qr'
                ? 'echo-accent-bg text-white shadow-xs'
                : 'echo-card echo-subtext'
            "
            @click="loginTab = 'qr'"
          >
            <QrCode class="h-3.5 w-3.5" />
            扫码登录
          </button>
          <button
            type="button"
            class="flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition"
            :class="
              loginTab === 'sms'
                ? 'echo-accent-bg text-white shadow-xs'
                : 'echo-card echo-subtext'
            "
            @click="loginTab = 'sms'"
          >
            <Smartphone class="h-3.5 w-3.5" />
            短信验证码
          </button>
          <button
            type="button"
            class="flex items-center justify-center gap-1.5 rounded-xl py-2 text-xs font-semibold transition"
            :class="
              loginTab === 'token'
                ? 'echo-accent-bg text-white shadow-xs'
                : 'echo-card echo-subtext'
            "
            @click="loginTab = 'token'"
          >
            <KeyRound class="h-3.5 w-3.5" />
            Token 填入
          </button>
        </div>

        <!-- TAB 1: Native QR Code Login -->
        <div v-if="loginTab === 'qr'" class="echo-card rounded-2xl p-4 flex flex-col items-center space-y-3">
          <div class="flex items-center gap-1.5 rounded-xl echo-surface p-1 text-[11px]">
            <button
              type="button"
              class="rounded-lg px-2.5 py-1 font-semibold transition"
              :class="qrPlatform === 'lite' ? 'echo-accent-bg text-white' : 'echo-subtext'"
              @click="qrPlatform = 'lite'"
            >
              概念版令牌 (推荐)
            </button>
            <button
              type="button"
              class="rounded-lg px-2.5 py-1 font-semibold transition"
              :class="qrPlatform === 'standard' ? 'echo-accent-bg text-white' : 'echo-subtext'"
              @click="qrPlatform = 'standard'"
            >
              标准版令牌
            </button>
          </div>

          <div
            class="relative h-44 w-44 rounded-2xl bg-white p-2.5 shadow-sm flex items-center justify-center cursor-pointer"
            title="点击刷新二维码"
            @click="generateQrCode"
          >
            <img
              v-if="qrImage"
              :src="qrImage"
              alt="酷狗扫码登录二维码"
              class="h-full w-full object-contain rounded-lg"
            />
            <RefreshCw v-else class="h-7 w-7 text-slate-400 animate-spin" />
          </div>

          <p class="text-xs font-medium echo-text text-center">{{ qrStatusText }}</p>

          <div class="flex items-center gap-3">
            <button
              type="button"
              :disabled="qrLoading"
              class="inline-flex items-center gap-1 rounded-xl echo-surface px-3 py-1.5 text-xs font-medium echo-subtext active:scale-95"
              @click="generateQrCode"
            >
              <RefreshCw class="h-3.5 w-3.5" :class="{ 'animate-spin': qrLoading }" />
              刷新二维码
            </button>

            <a
              v-if="qrJumpUrl"
              :href="qrJumpUrl"
              target="_blank"
              rel="noopener noreferrer"
              class="inline-flex items-center gap-1 rounded-xl echo-accent-soft px-3 py-1.5 text-xs font-semibold echo-accent-text active:scale-95"
            >
              <ExternalLink class="h-3.5 w-3.5" />
              本机网页授权
            </a>
          </div>
        </div>

        <!-- TAB 2: Native SMS Login -->
        <div v-else-if="loginTab === 'sms'" class="space-y-2.5">
          <p class="text-[11px] echo-subtext">
            已内置酷狗概念版（<code>appid=3116</code>）RSA + AES 硬件级登录签名，直接向官方网关发送验证码。
          </p>
          <div class="flex gap-2">
            <input
              v-model="mobileInput"
              type="tel"
              maxlength="11"
              placeholder="输入 11 位手机号"
              class="flex-1 rounded-xl echo-card px-3.5 py-2.5 text-xs echo-text outline-none"
            />
            <button
              type="button"
              :disabled="smsCooldown > 0 || sendingSms"
              class="rounded-xl echo-card px-3.5 py-2.5 text-xs font-semibold echo-accent-text shrink-0 disabled:opacity-50"
              @click="handleSendCode"
            >
              {{ sendingSms ? '发送中...' : smsCooldown > 0 ? `${smsCooldown}s 后重发` : '获取验证码' }}
            </button>
          </div>
          <div class="flex gap-2">
            <input
              v-model="captchaInput"
              type="text"
              maxlength="8"
              placeholder="输入短信验证码"
              class="flex-1 rounded-xl echo-card px-3.5 py-2.5 text-xs echo-text outline-none"
            />
            <button
              type="button"
              :disabled="loginBusy"
              class="rounded-xl px-5 py-2.5 text-xs font-bold text-white echo-accent-bg shrink-0"
              @click="handleSmsOrTokenLogin"
            >
              {{ loginBusy ? '登录中...' : '立即登录' }}
            </button>
          </div>
        </div>

        <!-- TAB 3: Manual Token Input -->
        <div v-else class="space-y-2">
          <input
            v-model="manualUserId"
            type="text"
            placeholder="填入酷狗 userid"
            class="w-full rounded-xl echo-card px-3.5 py-2.5 text-xs echo-text outline-none"
          />
          <input
            v-model="manualToken"
            type="password"
            placeholder="填入概念版 token"
            class="w-full rounded-xl echo-card px-3.5 py-2.5 text-xs echo-text outline-none"
          />
          <button
            type="button"
            class="w-full rounded-xl py-2.5 text-xs font-bold text-white echo-accent-bg"
            @click="handleSmsOrTokenLogin"
          >
            保存凭证并登录
          </button>
        </div>
      </template>
    </section>

    <!-- 2. Minimalist Appearance & Accent Palette -->
    <section class="echo-card rounded-[24px] p-4 space-y-4">
      <div class="flex items-center justify-between">
        <h2 class="text-[13px] font-semibold tracking-[0.02em] echo-text">外观</h2>
        <span class="text-[11px] echo-muted">
          {{
            settings.themeMode === 'light'
              ? '浅色'
              : settings.themeMode === 'dark'
                ? '深色'
                : '跟随系统'
          }}
        </span>
      </div>

      <!-- Segmented Sliding Control (Light / Dark / System) -->
      <div class="relative grid grid-cols-3 rounded-2xl echo-tonal p-1">
        <div
          class="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/3)] rounded-[13px] bg-[var(--bg-card)] shadow-[0_1px_4px_rgba(0,0,0,0.08)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.45)] transition-transform duration-300"
          :style="{
            transform: `translate3d(${
              settings.themeMode === 'light' ? 0 : settings.themeMode === 'dark' ? 100 : 200
            }%, 0, 0)`,
            transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
          }"
        ></div>

        <button
          type="button"
          class="relative z-10 flex items-center justify-center gap-1.5 py-2 text-[12px] font-medium transition-colors duration-200"
          :class="settings.themeMode === 'light' ? 'echo-text' : 'echo-muted'"
          @click="settings.themeMode = 'light'"
        >
          <Sun class="h-3.5 w-3.5" :stroke-width="1.8" />
          <span>浅色</span>
        </button>

        <button
          type="button"
          class="relative z-10 flex items-center justify-center gap-1.5 py-2 text-[12px] font-medium transition-colors duration-200"
          :class="settings.themeMode === 'dark' ? 'echo-text' : 'echo-muted'"
          @click="settings.themeMode = 'dark'"
        >
          <Moon class="h-3.5 w-3.5" :stroke-width="1.8" />
          <span>深色</span>
        </button>

        <button
          type="button"
          class="relative z-10 flex items-center justify-center gap-1.5 py-2 text-[12px] font-medium transition-colors duration-200"
          :class="settings.themeMode === 'system' ? 'echo-text' : 'echo-muted'"
          @click="settings.themeMode = 'system'"
        >
          <Monitor class="h-3.5 w-3.5" :stroke-width="1.8" />
          <span>自动</span>
        </button>
      </div>

      <!-- Pure Minimalist Accent Swatch Dots (No Text) -->
      <div class="pt-3 border-t echo-hairline flex items-center justify-between px-1">
        <button
          v-for="preset in ACCENT_PRESETS"
          :key="preset.id"
          type="button"
          :aria-label="preset.name"
          :title="preset.name"
          class="relative h-7 w-7 rounded-full flex items-center justify-center transition-all duration-200 active:scale-90"
          :style="{
            backgroundColor: preset.color,
            boxShadow:
              settings.accentId === preset.id
                ? `0 0 0 2px var(--bg-card), 0 0 0 4px ${preset.color}`
                : 'inset 0 1px 2px rgba(255,255,255,0.28), 0 1px 3px rgba(0,0,0,0.12)',
            transform: settings.accentId === preset.id ? 'scale(1.06)' : 'scale(1)',
          }"
          @click="settings.accentId = preset.id"
        >
          <Check
            v-if="settings.accentId === preset.id"
            class="h-3.5 w-3.5 text-white drop-shadow-xs"
            :stroke-width="2.6"
          />
        </button>
      </div>
    </section>

    <!-- 3. Minimalist Playback, Audio Quality & Preferences -->
    <section class="echo-card rounded-[24px] p-4 space-y-4">
      <!-- Quality Header + Segmented Slider -->
      <div class="space-y-2.5">
        <div class="flex items-center justify-between">
          <h2 class="text-[13px] font-semibold tracking-[0.02em] echo-text">播放与音质</h2>
          <button
            type="button"
            class="inline-flex items-center gap-0.5 text-[11px] font-medium echo-muted hover:echo-text transition"
            @click="player.openQualitySelector()"
          >
            <span>全部七档</span>
            <ChevronRight class="h-3.5 w-3.5" />
          </button>
        </div>

        <div class="relative grid grid-cols-4 rounded-2xl echo-tonal p-1">
          <div
            class="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/4)] rounded-[13px] bg-[var(--bg-card)] shadow-[0_1px_4px_rgba(0,0,0,0.08)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.45)] transition-transform duration-300"
            :style="{
              transform: `translate3d(${getQualityTierIndex() * 100}%, 0, 0)`,
              transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
            }"
          ></div>

          <button
            v-for="q in QUALITY_TIERS"
            :key="q.id"
            type="button"
            class="relative z-10 py-2 text-[12px] font-medium transition-colors duration-200"
            :class="settings.soundQuality === q.id ? 'echo-text font-semibold' : 'echo-muted'"
            @click="settings.soundQuality = q.id as any"
          >
            {{ q.label }}
          </button>
        </div>
      </div>

      <!-- Minimal iOS-style Toggle Switches -->
      <div class="divide-y divide-black/[0.05] dark:divide-white/[0.06] border-t echo-hairline">
        <button
          type="button"
          role="switch"
          :aria-checked="settings.showTranslation"
          class="w-full py-3 flex items-center justify-between text-left active:opacity-80 transition"
          @click="settings.showTranslation = !settings.showTranslation"
        >
          <span class="text-[13px] font-medium echo-text">双语歌词翻译</span>
          <span
            class="relative inline-flex h-[24px] w-[42px] shrink-0 items-center rounded-full transition-colors duration-250"
            :class="settings.showTranslation ? 'echo-ink-btn' : 'bg-black/12 dark:bg-white/15'"
          >
            <span
              class="h-[18px] w-[18px] rounded-full shadow-xs transition-transform duration-250"
              :class="
                settings.showTranslation
                  ? 'translate-x-[21px] bg-[var(--ink-inverse)]'
                  : 'translate-x-[3px] bg-white dark:bg-white/85'
              "
              style="transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1)"
            ></span>
          </span>
        </button>

        <button
          type="button"
          role="switch"
          :aria-checked="settings.showDanmaku"
          class="w-full py-3 flex items-center justify-between text-left active:opacity-80 transition"
          @click="settings.showDanmaku = !settings.showDanmaku"
        >
          <span class="text-[13px] font-medium echo-text">全屏热评弹幕</span>
          <span
            class="relative inline-flex h-[24px] w-[42px] shrink-0 items-center rounded-full transition-colors duration-250"
            :class="settings.showDanmaku ? 'echo-ink-btn' : 'bg-black/12 dark:bg-white/15'"
          >
            <span
              class="h-[18px] w-[18px] rounded-full shadow-xs transition-transform duration-250"
              :class="
                settings.showDanmaku
                  ? 'translate-x-[21px] bg-[var(--ink-inverse)]'
                  : 'translate-x-[3px] bg-white dark:bg-white/85'
              "
              style="transition-timing-function: cubic-bezier(0.22, 1, 0.36, 1)"
            ></span>
          </span>
        </button>
      </div>

      <!-- Sleep Timer Segmented Control -->
      <div class="pt-3 border-t echo-hairline space-y-2.5">
        <div class="flex items-center justify-between">
          <span class="text-[13px] font-medium echo-text">睡眠定时</span>
          <span
            v-if="settings.sleepRemainingSec > 0"
            class="text-[11px] font-mono tabular-nums echo-accent-text"
          >
            剩余 {{ Math.floor(settings.sleepRemainingSec / 60) }}:{{
              String(settings.sleepRemainingSec % 60).padStart(2, '0')
            }}
          </span>
          <span v-else class="text-[11px] echo-muted">未开启</span>
        </div>

        <div class="relative grid grid-cols-5 rounded-2xl echo-tonal p-1">
          <div
            class="pointer-events-none absolute top-1 bottom-1 left-1 w-[calc((100%-8px)/5)] rounded-[13px] bg-[var(--bg-card)] shadow-[0_1px_4px_rgba(0,0,0,0.08)] dark:shadow-[0_2px_8px_rgba(0,0,0,0.45)] transition-transform duration-300"
            :style="{
              transform: `translate3d(${getSleepOptionIndex() * 100}%, 0, 0)`,
              transitionTimingFunction: 'cubic-bezier(0.22, 1, 0.36, 1)',
            }"
          ></div>

          <button
            v-for="m in SLEEP_OPTIONS"
            :key="m"
            type="button"
            class="relative z-10 py-1.5 text-[11px] font-medium tabular-nums transition-colors duration-200"
            :class="settings.sleepTimerMinutes === m ? 'echo-text font-semibold' : 'echo-muted'"
            @click="player.setSleepTimer(m)"
          >
            {{ m === 0 ? '关闭' : `${m}分` }}
          </button>
        </div>
      </div>
    </section>

    <!-- Disclaimer Footer -->
    <div class="px-2 text-center text-[11px] echo-muted leading-relaxed">
      EchoMusic Android 基于 GPL-3.0 开源协议构建 · 致敬 hoowhoami/EchoMusic<br />
      仅供音乐播放器前端与音频架构技术学习交流，请支持正版数字音乐
    </div>
  </div>
</template>
