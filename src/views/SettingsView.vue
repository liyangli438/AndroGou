<script setup lang="ts">
import { onBeforeUnmount, ref, watch } from 'vue';
import {
  Server,
  Palette,
  Sliders,
  UserCheck,
  Clock,
  CheckCircle2,
  Gift,
  LogOut,
  Wifi,
  QrCode,
  Smartphone,
  KeyRound,
  RefreshCw,
  CloudDownload,
  ChevronDown,
  ExternalLink,
} from 'lucide-vue-next';
import {
  claimDailyConceptVip,
  loginByCellphone,
  sendLoginCaptcha,
  testServerConnection,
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

// Advanced Optional External Server Collapsible
const showAdvancedServer = ref(false);
const testingServer = ref(false);
const serverStatusMsg = ref('');
const serverStatusOk = ref(false);
const syncingCloud = ref(false);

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

async function handleTestServer() {
  if (!settings.serverUrl.trim()) {
    serverStatusOk.value = false;
    serverStatusMsg.value = '请先填写外部 KuGouMusicApi 地址';
    return;
  }
  testingServer.value = true;
  serverStatusMsg.value = '正在测试连通性...';
  const res = await testServerConnection(settings.serverUrl);
  testingServer.value = false;
  serverStatusOk.value = res.ok;
  serverStatusMsg.value = res.message;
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

    <!-- 2. Theme & Custom Accent Color -->
    <section class="rounded-3xl echo-surface p-4 space-y-4">
      <div class="flex items-center gap-2">
        <Palette class="h-4 w-4 echo-accent-text" />
        <h2 class="text-sm font-bold echo-text">极致美学 · 外观与主题色</h2>
      </div>

      <div class="grid grid-cols-3 gap-2">
        <button
          v-for="m in [
            { id: 'light', label: '暖砂概念白' },
            { id: 'dark', label: '深邃夜空黑' },
            { id: 'system', label: '跟随系统' },
          ]"
          :key="m.id"
          type="button"
          class="rounded-xl py-2 text-xs font-semibold transition"
          :class="
            settings.themeMode === m.id
              ? 'echo-accent-bg text-white shadow-xs'
              : 'echo-card echo-subtext'
          "
          @click="settings.themeMode = m.id as any"
        >
          {{ m.label }}
        </button>
      </div>

      <div>
        <span class="text-xs echo-subtext block mb-2">概念主题色</span>
        <div class="grid grid-cols-3 gap-2">
          <button
            v-for="preset in ACCENT_PRESETS"
            :key="preset.id"
            type="button"
            class="flex items-center gap-2 rounded-xl echo-card px-2.5 py-2 text-xs font-medium echo-text border transition"
            :style="
              settings.accentId === preset.id
                ? { borderColor: preset.color, backgroundColor: preset.soft }
                : {}
            "
            @click="settings.accentId = preset.id"
          >
            <span
              class="h-4 w-4 rounded-full shrink-0"
              :style="{ backgroundColor: preset.color }"
            ></span>
            <span class="truncate">{{ preset.name }}</span>
          </button>
        </div>
      </div>
    </section>

    <!-- 3. Audio Quality, Equalizer & Playback Preferences -->
    <section class="rounded-3xl echo-surface p-4 space-y-3.5">
      <div class="flex items-center gap-2">
        <Sliders class="h-4 w-4 echo-accent-text" />
        <h2 class="text-sm font-bold echo-text">音频引擎与歌词偏好</h2>
      </div>

      <div>
        <div class="flex items-center justify-between mb-1.5">
          <span class="text-xs echo-subtext">默认播放音质偏好</span>
          <button
            type="button"
            class="text-xs font-semibold echo-accent-text"
            @click="player.openQualitySelector()"
          >
            打开七档音质选择 &gt;
          </button>
        </div>
        <div class="grid grid-cols-4 gap-1.5">
          <button
            v-for="q in [
              { id: '128', label: '标准 SD' },
              { id: '320', label: '高品质 HQ' },
              { id: 'flac', label: '无损 SQ' },
              { id: 'high', label: 'Hi-Res' },
            ]"
            :key="q.id"
            type="button"
            class="rounded-xl py-2 text-xs font-semibold transition"
            :class="
              settings.soundQuality === q.id
                ? 'echo-accent-bg text-white'
                : 'echo-card echo-subtext'
            "
            @click="settings.soundQuality = q.id as any"
          >
            {{ q.label }}
          </button>
        </div>
      </div>

      <label class="flex items-center justify-between py-1 cursor-pointer">
        <span class="text-xs font-semibold echo-text">显示双语歌词翻译</span>
        <input
          v-model="settings.showTranslation"
          type="checkbox"
          class="accent-[var(--accent)] h-4 w-4"
        />
      </label>

      <label class="flex items-center justify-between py-1 cursor-pointer">
        <span class="text-xs font-semibold echo-text">全屏歌词顶部热评弹幕</span>
        <input
          v-model="settings.showDanmaku"
          type="checkbox"
          class="accent-[var(--accent)] h-4 w-4"
        />
      </label>

      <!-- Sleep Timer -->
      <div class="pt-1">
        <div class="flex items-center justify-between mb-1.5">
          <span class="text-xs font-semibold echo-text flex items-center gap-1.5">
            <Clock class="h-3.5 w-3.5 echo-accent-text" />
            睡眠定时关闭
          </span>
          <span v-if="settings.sleepRemainingSec > 0" class="text-xs echo-accent-text font-mono">
            剩余 {{ Math.floor(settings.sleepRemainingSec / 60) }}:{{
              String(settings.sleepRemainingSec % 60).padStart(2, '0')
            }}
          </span>
        </div>
        <div class="grid grid-cols-5 gap-1.5">
          <button
            v-for="m in [0, 15, 30, 45, 60]"
            :key="m"
            type="button"
            class="rounded-xl py-1.5 text-xs font-medium transition"
            :class="
              settings.sleepTimerMinutes === m
                ? 'echo-accent-bg text-white'
                : 'echo-card echo-subtext'
            "
            @click="player.setSleepTimer(m)"
          >
            {{ m === 0 ? '关闭' : `${m}分` }}
          </button>
        </div>
      </div>
    </section>

    <!-- 4. Collapsible Optional External Server (Advanced Users Only) -->
    <section class="rounded-3xl echo-surface p-4 space-y-3">
      <button
        type="button"
        class="w-full flex items-center justify-between text-left"
        @click="showAdvancedServer = !showAdvancedServer"
      >
        <div class="flex items-center gap-2">
          <Server class="h-4 w-4 echo-muted" />
          <div>
            <h2 class="text-xs font-bold echo-text">高级选项：自定义外部服务端（可选，默认无需配置）</h2>
            <p class="text-[11px] echo-muted">当前已默认启用「内置概念版签名引擎」，开箱即可直接登录</p>
          </div>
        </div>
        <ChevronDown
          class="h-4 w-4 echo-muted transition-transform"
          :class="{ 'rotate-180': showAdvancedServer }"
        />
      </button>

      <div v-if="showAdvancedServer" class="pt-2 space-y-3 border-t border-black/5 dark:border-white/5">
        <div class="grid grid-cols-3 gap-2">
          <button
            v-for="mode in [
              { id: 'native', label: '内置原生引擎' },
              { id: 'hybrid', label: '混合容灾' },
              { id: 'server', label: '仅外部服务' },
            ]"
            :key="mode.id"
            type="button"
            class="rounded-xl py-2 text-xs font-semibold transition"
            :class="
              settings.apiMode === mode.id
                ? 'echo-accent-bg text-white'
                : 'echo-card echo-subtext'
            "
            @click="settings.apiMode = mode.id as any"
          >
            {{ mode.label }}
          </button>
        </div>

        <div class="flex items-center gap-2">
          <input
            v-model="settings.serverUrl"
            type="url"
            placeholder="可选外部 KuGouMusicApi 地址，如 http://192.168.1.100:3000"
            class="flex-1 rounded-xl echo-card px-3 py-2 text-xs echo-text outline-none"
          />
          <button
            type="button"
            :disabled="testingServer"
            class="inline-flex items-center gap-1 rounded-xl px-3 py-2 text-xs font-semibold echo-accent-soft echo-accent-text shrink-0"
            @click="handleTestServer"
          >
            <Wifi class="h-3.5 w-3.5" />
            {{ testingServer ? '检测中' : '测试' }}
          </button>
        </div>
        <p
          v-if="serverStatusMsg"
          class="text-xs"
          :class="serverStatusOk ? 'text-emerald-500' : 'text-amber-500'"
        >
          {{ serverStatusMsg }}
        </p>
      </div>
    </section>

    <!-- Disclaimer Footer -->
    <div class="px-2 text-center text-[11px] echo-muted leading-relaxed">
      EchoMusic Android 基于 GPL-3.0 开源协议构建 · 致敬 hoowhoami/EchoMusic<br />
      仅供音乐播放器前端与音频架构技术学习交流，请支持正版数字音乐
    </div>
  </div>
</template>
