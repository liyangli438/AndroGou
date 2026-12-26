# AndroGou (EchoMusic Android) — 项目交接文档 (`HANDOFF.md`)

> 本文档用于在新的 Antigravity 对话、工作区或压缩上下文后，快速恢复全部项目背景、技术架构、已完成功能与用户偏好。

## 1. 项目概览
- **应用名称**：`AndroGou`（手机桌面纯英文显示，图标采用原版 EchoMusic 风格：纯白底 + 淡蓝双同心细圆环 + 黑字 `Andro` + 蓝字 `Gou` + 底部浅蓝横线）
- **当前版本**：`v1.0.4` (`versionCode: 5`, `versionName: "1.0.4"`)
- **本地工程目录**：`D:\AndroGou`
- **GitHub 仓库（公开）**：`https://github.com/liyangli438/AndroGou`
- **最新 Release**：`https://github.com/liyangli438/AndroGou/releases/tag/v1.0.4`
  - 正式签名版 APK：`AndroGou-v1.0.4-release-signed.apk`
  - 调试版 APK：`AndroGou-v1.0.4-debug.apk`
- **技术栈**：Vue 3 + TypeScript + Tailwind CSS v4 + Pinia + Vue Router + Capacitor 7 (`@capacitor/android`, `@capacitor/app`, `@capacitor/filesystem`, `@capacitor/preferences`, `@capacitor/share`, `@capacitor/splash-screen`, `@capacitor/status-bar`) + GitHub Actions 云端自动打包（本机仅装有 Node.js，未装本地 JDK / Android SDK / Git）。

---

## 2. 核心架构与关键文件

### 前端核心
- **酷狗概念版原生加密与协议**：
  - `src/utils/md5.ts`、`src/utils/kugouCrypto.ts`（纯 TS BigInt 1024-bit RSA + AES-CBC + 概念版 `appid=3116`, `clientver=11440`, `liteSalt`、持久化虚拟设备 `guid/mid/dfid/dev`）
  - `src/services/kugouConceptNative.ts`：
    - 零配置扫码登录（概念版/标准版）、短信验证码登录、Token 登录
    - 概念 VIP 状态查询（精准区分「概念VIP」与「超级VIP」）与每日领取
    - 7 档音质权限与真实体积查询（`POST /v2/get_res_privilege/lite`）
    - 3 步鉴权音源解析（`/v1/user_verify` → `/v1/authorization` → `/tracker/v5/url`，支持 `need_ogg=0` 输出标准 MP3、`need_ogg=1` 输出 OGG、FLAC SQ / HR）
    - **重要约定**：酷狗概念版音频 CDN（`http://fs.youthandroid*.kugou.com`）强行改 `https://` 会证书报错，必须保留原始 `http://`（配合 `androidScheme: 'http'` + `usesCleartextTraffic="true"`）
    - 云端「我最喜爱」双向同步 + 自建歌单 / 收藏歌单加载 + 自动去除 `.mp3/.flac` 歌名后缀 + 封面后台补全
    - 原生每日推荐（`/everyday_song_recommend`）、原生私人 FM（`/v2/personal_recommend`，4 模式 + 3 曲库池 + 红心/不喜欢真实回传）、原生歌手详情/歌曲/专辑
- **音频播放与原生锁屏桥接**：
  - `src/services/audioEngine.ts`：纯原生 HTML5 `<audio>` 多源容灾引擎（已按用户要求永久移除均衡器），通过 `window.EchoAndroidBridge.updateMediaState(...)` 同步原生锁屏/媒体气泡，并通过 `window.__androgouMediaAction` 接收锁屏/蓝牙/通知栏控制回调。
- **后台下载与本地离线播放**：
  - `src/services/downloader.ts` & `src/stores/downloads.ts`：支持最多 2 路后台并发下载（MP3 320k / MP3 128k / OGG 320k / FLAC SQ / FLAC HR + 可选 `.lrc`）；安卓端写入 `Documents/EchoMusic/` 并上报实时进度；Web 端缓存至 IndexedDB 支持刷新后离线播放。
- **曲目排序与持久化记忆**：
  - `src/utils/trackSort.ts`：支持中文拼音排序（默认 / 歌名 / 歌手 / 时长 / 时间）+ 正序/倒序一键切换，且每个歌单、本地音乐、播放历史独立记忆在 `localStorage`。
- **跨平台歌单导入（`src/services/externalPlaylist.ts` + `src/components/ImportPlaylistModal.vue`）**：支持直接粘贴**网易云音乐**、**QQ音乐**、**酷狗**公开歌单链接/分享口令/短链/纯数字 ID 与文本列表，5 路并发智能匹配酷狗曲库（单次最高 120 首，智能避开伴奏/DJ/翻唱）。
- **全局左右滑动手势与物理动效（`src/composables/useSwipeGesture.ts` + `src/styles/main.css`）**：支持主 Tab（`首页 ⇄ 音乐库 ⇄ 设置`）、搜索分类（`单曲 ⇄ 歌单 ⇄ 专辑 ⇄ 歌手`）、音乐库（`歌单 ⇄ 本地 ⇄ 历史`）、私人 FM 舞台、底部悬浮迷你播放器及全屏双黑胶唱片拱形圆弧联动轮播切歌。
- **全屏播放器升级（`src/components/FullPlayerModal.vue` + `src/services/audioEngine.ts`）**：圆形黑胶旋转唱片（原地停转不跳回）、60fps 零重排平滑逐字歌词、恒定匀速双轨防撞弹幕、以及自适应 AGC 中心波峰扩散实时 FFT 音频频谱（同步应用于底部悬浮迷你播放条柔和 SVG 波浪）。
- **极简设置页与音乐库架构升级**：移除外部自定义服务端入口默认直连内置原生引擎、新增 Token 失效（`35005`）精准提示；设置页「外观」与「播放与音质」全面升级为弹性滑动分段条 + 纯色圆点色板 + iOS 风格开关；音乐库重构为 `歌单 | 本地 | 历史` 三合一平级切换，默认首屏直达歌单。
  - `src/views/HomeView.vue`：顶部问候 + 2×2 卡片（每日推荐 / 排行榜 / 我喜欢 / 歌单导入）+ 内嵌原生「私人 FM」模块 + 精选概念歌单（已按用户要求移除原「风格推荐」模块）。
  - `src/views/PersonalFmView.vue`：完整桌面级私人 FM 页面（`/#/fm`）。
  - `src/views/LibraryView.vue`：「本地音乐（后台下载进度/离线播放/打开文件位置 + 本地扫描）」与「播放历史」+ 云端自建/收藏歌单。
  - `src/components/MiniPlayerBar.vue`：含歌名 + 可点击歌手名 + 音质角标 + 红心 / 上一首 / 播放暂停 / 下一首 / 队列。
  - `src/components/PlaylistDetailSheet.vue`：歌单/每日推荐/排行榜/我喜欢详情页，内置持久化排序选择与底部常驻 `MiniPlayerBar`。
  - `src/components/ArtistDetailSheet.vue`、`DownloadSheet.vue`、`SoundQualitySheet.vue`、`FullPlayerModal.vue`。

### Android 原生层
- `android/app/src/main/AndroidManifest.xml`：声明 `android:appCategory="audio"`、`CATEGORY_APP_MUSIC`、`FOREGROUND_SERVICE_MEDIA_PLAYBACK`、`POST_NOTIFICATIONS`、`usesCleartextTraffic="true"` 以及文件目录 `<queries>`。
- `android/app/src/main/java/io/github/echomusic/android/MediaPlaybackService.java`：原生 `MediaSession` + `Notification.MediaStyle` 前台媒体服务（适配红米 MIUI / 澎湃 OS 音乐应用识别、锁屏播控卡片、状态栏媒体胶囊与后台保活）。
- `android/app/src/main/java/io/github/echomusic/android/MainActivity.java`：注册 `EchoAndroidBridge`（`updateMediaState` 与 `openDownloadFolder` 直接打开 `Documents/EchoMusic` 目录），并在 Android 13+ 启动时申请通知权限。
- `.github/workflows/build-android.yml`：推送 `main` 或 `v*` 标签后自动在云端编译并发布 Debug & Signed Release APK。

---

## 3. 常用命令
```powershell
# 本地开发预览（热更新）
npx vite --host 127.0.0.1 --port 5173

# 类型检查 + 生产构建 + 同步到 Android 工程
npm run cap:sync

# 核心自动化测试（5 项：Gradle 签名、Capacitor 配置、KRC 解码、AES 加解密、酷狗 7 档音质接口）
node --test tests/core.test.mjs
```

---

## 4. 用户偏好与注意事项
- **不要再添加均衡器**（用户明确不需要）。
- **省配额**：非明确要求时，不要擅自启动 `browser` 子代理做长流程测试，优先让用户在 `http://127.0.0.1:5173/` 本地预览验证。
- **App 名称与图标**：保持纯英文 `AndroGou`，使用原版 EchoMusic 风格的 `Andro` + `Gou` 图标（白底淡蓝双圆环）。
- **版本发包**：每次改动前端或 Android 代码后执行 `npm run cap:sync`，发新版本时同步递增 `android/app/build.gradle` 中的 `versionCode` / `versionName` 和 `.github/workflows/build-android.yml` 中的输出文件名。
- **固定签名（已完成）**：已生成 30 年有效期的固定 PKCS#12 签名证书（alias `androgou`）并写入 GitHub Secrets（`ANDROID_KEYSTORE_BASE64`、`ANDROID_KEYSTORE_PASSWORD`、`ANDROID_KEY_ALIAS`、`ANDROID_KEY_PASSWORD`），同时已将私密备份 `AndroGou-Fixed-Signing-Keystore-PRIVATE.zip` 存至 Google 云端硬盘 `Antigravity_Backups`。从 `v1.0.3` 起所有后续版本均可直接覆盖安装、保留登录态与数据。
