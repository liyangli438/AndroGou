# EchoMusic Android 🎉

<p align="center">
  <img src="public/logo.png" width="108" height="108" alt="EchoMusic Logo" />
</p>

<p align="center">
  <strong>EchoMusic 安卓端</strong> —— 致敬 <a href="https://github.com/hoowhoami/EchoMusic">hoowhoami/EchoMusic</a> 的简约高颜值第三方酷狗概念版音乐播放器。
</p>

---

## ✨ 核心特性

- **原汁原味概念美学**：完整还原 EchoMusic 标志性的「暖砂概念白 / 深邃夜空黑」双色视觉与 6 款自定义主题强调色，专为移动端单手触控与全面屏安全区重构。
- **双模式数据架构（开箱即用 + 完整扩展）**：
  - **内置直连模式**：在 Android 端基于 `CapacitorHttp` 原生网络栈直连酷狗移动端公开接口（绕过 WebView 跨域限制），零服务端配置即可使用歌曲/歌单/专辑/歌手搜索、排行榜、精选歌单、KRC 逐字歌词、热评与公版/试听播放。
  - **自建 `KuGouMusicApi` 模式**：支持在「设置」中填入局域网或云端部署的 [MakcRe/KuGouMusicApi](https://github.com/MakcRe/KuGouMusicApi) 地址（支持手机验证码登录、Token 凭证填入及概念版每日畅听 VIP 领取）。
- **沉浸式 AMLL 逐字歌词播放器**：支持酷狗 `.krc` 逐字高亮（zlib 解压 + 16 字节异或解密）与双语翻译、非当前行景深模糊、点击歌词跳播、顶部精彩热评弹幕、以及底部 44 段实时音频频谱可视化。
- **10 段专业图形均衡器 (FX)**：基于 Web Audio `BiquadFilterNode` 串联滤波链路，内置前级增益补偿与 8 种预设声场（流行概念、超重低音、清澈人声、ACG 律动等）。
- **私人漫游 FM & 歌曲热评**：一键开启个性化随心电台；支持查看歌曲精彩热评与最新评论楼层引用。
- **外部歌单导入 & 本地音乐扫描**：支持粘贴酷狗歌单链接/ID，或批量粘贴网易云/QQ音乐/Spotify「歌手 - 歌名」列表自动匹配导入；支持扫描手机本地 MP3/FLAC/WAV 音频并解析内嵌 ID3v2 封面。

---

## 🚀 本地预览与开发

```bash
# 安装依赖
npm install

# 启动移动端开发预览服务器（内置流媒体与接口代理）
npm run dev

# 类型检查 + 生产打包 + 同步到 Capacitor Android 原生目录
npm run cap:sync
```

---

## 📦 编译生成 Android APK

### 方式一：GitHub Actions 云端一键自动打包（推荐，免装本地 Android SDK）

本项目已内置 `.github/workflows/build-android.yml`：

1. 将本项目推送到你的 GitHub 仓库。
2. 打开仓库 **Actions** 页面 -> 选择 **Build EchoMusic Android APK** -> 点击 **Run workflow**（或推送 `main` 分支 / `v1.0.0` 标签）。
3. 构建完成后即可在 **Artifacts** 中下载已签名的安装包 `EchoMusic-Android-release-signed.apk` 直接安装到安卓手机！

### 方式二：本机 Android Studio 编译

确保本机已安装 JDK 21 与 Android SDK：

```bash
npm run cap:sync
cd android
./gradlew assembleDebug
```

输出 APK 位于 `android/app/build/outputs/apk/debug/app-debug.apk`。

---

## ⚖️ 开源协议与免责声明

本项目遵循 **GPL-3.0** 协议开源，仅供个人学习与前后端技术研究使用，不提供任何音频文件中转存储或商业服务，请尊重版权并支持正版音乐。
