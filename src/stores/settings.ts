import { defineStore } from 'pinia';
import { ref, watch } from 'vue';
import { configureKuGouApi } from '@/services/kugouApi';
import type { AccentPreset, ApiMode, SoundQuality, ThemeMode, UserProfile } from '@/types/music';

export const ACCENT_PRESETS: AccentPreset[] = [
  { id: 'amber', name: '概念暖珀', color: '#C87D4B', soft: 'rgba(200, 125, 75, 0.16)' },
  { id: 'kugou', name: '晴空海蓝', color: '#2B85E4', soft: 'rgba(43, 133, 228, 0.16)' },
  { id: 'jade', name: '松石薄荷', color: '#129A77', soft: 'rgba(18, 154, 119, 0.16)' },
  { id: 'sakura', name: '雾樱微粉', color: '#DB5A87', soft: 'rgba(219, 90, 135, 0.16)' },
  { id: 'violet', name: '暮光星紫', color: '#7C5DFA', soft: 'rgba(124, 93, 250, 0.16)' },
  { id: 'crimson', name: '丹砂赤红', color: '#D94848', soft: 'rgba(217, 72, 72, 0.16)' },
];

const STORAGE_KEY = 'echo_music_android_settings_v1';

export const useSettingsStore = defineStore('settings', () => {
  const themeMode = ref<ThemeMode>('light');
  const accentId = ref<string>('amber');
  const apiMode = ref<ApiMode>('native');
  const serverUrl = ref<string>('');
  const soundQuality = ref<SoundQuality>('320');
  const showTranslation = ref<boolean>(true);
  const showDanmaku = ref<boolean>(true);
  const sleepTimerMinutes = ref<number>(0);
  const sleepRemainingSec = ref<number>(0);
  const userProfile = ref<UserProfile | null>(null);

  // Hydrate from localStorage
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (raw) {
      const saved = JSON.parse(raw);
      if (saved.themeMode) themeMode.value = saved.themeMode;
      if (saved.accentId) accentId.value = saved.accentId;
      if (saved.apiMode) {
        apiMode.value = saved.apiMode === 'direct' ? 'native' : saved.apiMode;
      }
      if (typeof saved.serverUrl === 'string') serverUrl.value = saved.serverUrl;
      if (saved.soundQuality) soundQuality.value = saved.soundQuality;
      if (typeof saved.showTranslation === 'boolean') showTranslation.value = saved.showTranslation;
      if (typeof saved.showDanmaku === 'boolean') showDanmaku.value = saved.showDanmaku;
      if (saved.userProfile) userProfile.value = saved.userProfile;
    }
  } catch {
    // ignore storage parse error
  }

  function applyDomTheme() {
    const prefersDark = window.matchMedia?.('(prefers-color-scheme: dark)').matches;
    const isDark =
      themeMode.value === 'dark' || (themeMode.value === 'system' && prefersDark);

    document.documentElement.classList.toggle('dark', isDark);

    const preset = ACCENT_PRESETS.find((p) => p.id === accentId.value) || ACCENT_PRESETS[0];
    document.documentElement.style.setProperty('--accent', preset.color);
    document.documentElement.style.setProperty('--accent-soft', preset.soft);

    const metaTheme = document.querySelector('meta[name="theme-color"]');
    if (metaTheme) {
      metaTheme.setAttribute('content', isDark ? '#11161F' : '#FAF6F2');
    }
  }

  function syncApiService() {
    configureKuGouApi({
      mode: apiMode.value,
      serverUrl: serverUrl.value,
      token: userProfile.value?.token,
      userid: userProfile.value?.userid,
      userProfile: userProfile.value,
    });
  }

  watch(
    [themeMode, accentId, apiMode, serverUrl, soundQuality, showTranslation, showDanmaku, userProfile],
    () => {
      applyDomTheme();
      syncApiService();
      try {
        localStorage.setItem(
          STORAGE_KEY,
          JSON.stringify({
            themeMode: themeMode.value,
            accentId: accentId.value,
            apiMode: apiMode.value,
            serverUrl: serverUrl.value,
            soundQuality: soundQuality.value,
            showTranslation: showTranslation.value,
            showDanmaku: showDanmaku.value,
            userProfile: userProfile.value,
          }),
        );
      } catch {
        // ignore quota errors
      }
    },
    { immediate: true, deep: true },
  );

  return {
    themeMode,
    accentId,
    apiMode,
    serverUrl,
    soundQuality,
    showTranslation,
    showDanmaku,
    sleepTimerMinutes,
    sleepRemainingSec,
    userProfile,
    applyDomTheme,
  };
});
