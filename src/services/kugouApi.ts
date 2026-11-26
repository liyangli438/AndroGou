import { Capacitor, CapacitorHttp } from '@capacitor/core';
import {
  claimNativeConceptDailyVip,
  fetchNativeDailyRecommend,
  fetchNativePersonalFm,
  fetchTrackQualityOptions,
  getUserQualityMembership,
  loginNativeByMobileCode,
  resolveNativeAuthMergeSongUrls,
  sendNativeMobileCode,
  type NativePersonalFmOptions,
} from '@/services/kugouConceptNative';
import { parseAnyLyrics } from '@/utils/lyrics';
import type {
  AlbumItem,
  ApiMode,
  ArtistItem,
  CommentItem,
  LyricLine,
  Playlist,
  QualityOption,
  RankingItem,
  SoundQuality,
  Track,
  UserProfile,
} from '@/types/music';

interface ApiConfig {
  mode: ApiMode;
  serverUrl: string;
  token?: string;
  userid?: string;
  userProfile?: UserProfile | null;
}

let apiConfig: ApiConfig = {
  mode: 'native',
  serverUrl: '',
  userProfile: null,
};

export function configureKuGouApi(next: Partial<ApiConfig>) {
  apiConfig = { ...apiConfig, ...next };
}

export function normalizeCover(raw?: string, size = 400): string {
  if (!raw) return '/logo.png';
  return raw.replace('{size}', String(size)).replace(/^http:\/\//i, 'https://');
}

function isNativeAndroid(): boolean {
  return Capacitor.isNativePlatform();
}

async function requestDirectJson<T = Record<string, any>>(targetUrl: string): Promise<T> {
  if (isNativeAndroid()) {
    const response = await CapacitorHttp.get({
      url: targetUrl,
      headers: {
        'User-Agent':
          'Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Mobile Safari/537.36',
        Referer: 'https://m.kugou.com/',
        Cookie: 'kg_mid=23333333333333333333333333333333; kg_dfid=1a2b3c4d5e6f',
      },
    });
    if (typeof response.data === 'string') {
      return JSON.parse(response.data) as T;
    }
    return response.data as T;
  }

  const proxiedUrl = `/__kg_proxy__?url=${encodeURIComponent(targetUrl)}`;
  const res = await fetch(proxiedUrl);
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const text = await res.text();
  return JSON.parse(text) as T;
}

async function requestServerJson<T = Record<string, any>>(
  path: string,
  params: Record<string, string | number | undefined> = {},
): Promise<T> {
  const base = apiConfig.serverUrl.trim().replace(/\/+$/, '');
  if (!base) throw new Error('未配置外部服务端地址');

  const search = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== '') search.set(k, String(v));
  }
  if (apiConfig.token && apiConfig.userid) {
    search.set('cookie', `token=${apiConfig.token};userid=${apiConfig.userid}`);
  }
  const fullUrl = `${base}${path.startsWith('/') ? path : `/${path}`}${
    search.toString() ? `?${search.toString()}` : ''
  }`;

  if (isNativeAndroid()) {
    const res = await CapacitorHttp.get({ url: fullUrl });
    return (typeof res.data === 'string' ? JSON.parse(res.data) : res.data) as T;
  }
  const res = await fetch(fullUrl);
  if (!res.ok) throw new Error(`Server HTTP ${res.status}`);
  return (await res.json()) as T;
}

function shouldTryServer(): boolean {
  return (
    (apiConfig.mode === 'server' || apiConfig.mode === 'hybrid') &&
    Boolean(apiConfig.serverUrl.trim())
  );
}

export function mapKuGouSong(
  item: Record<string, any>,
): Track & { hqHash?: string; sqHash?: string } {
  const filename: string = item.filename || item.songname || '未知歌曲';
  const splitParts = filename.split(/\s*-\s*/);
  const title =
    item.songname ||
    item.name ||
    (splitParts.length > 1 ? splitParts.slice(1).join(' - ') : filename);
  const artist =
    item.singername ||
    item.author_name ||
    item.author ||
    (splitParts.length > 1 ? splitParts[0] : '未知歌手');

  const rawCover =
    item.trans_param?.union_cover ||
    item.album_sizable_cover ||
    item.sizable_cover ||
    item.img ||
    item.imgUrl ||
    '';

  const hash = String(item.hash || item.FileHash || '').toLowerCase();
  const hqHash = item['320hash'] ? String(item['320hash']).toLowerCase() : undefined;
  const sqHash = item.sqhash ? String(item.sqhash).toLowerCase() : undefined;

  return {
    id: hash || `${title}-${artist}`,
    hash,
    albumId: item.album_id ? String(item.album_id) : undefined,
    albumAudioId: item.album_audio_id ? String(item.album_audio_id) : undefined,
    title: String(title).trim(),
    artist: String(artist).trim(),
    album: String(item.album_name || item.remark || '单曲精选').trim(),
    cover: normalizeCover(rawCover),
    duration: Number(item.duration || item.timelen || 0),
    isVip: Number(item.pay_type || (item.privilege === 10 ? 3 : 0)) > 0,
    hasSq: Boolean(sqHash || item.sqfilesize > 0),
    hasHq: Boolean(hqHash || item['320filesize'] > 0),
    mvHash: item.mvhash ? String(item.mvhash) : undefined,
    source: 'kugou',
    hqHash,
    sqHash,
  };
}

export async function searchSongs(keyword: string, page = 1, pagesize = 30): Promise<Track[]> {
  if (!keyword.trim()) return [];

  if (shouldTryServer()) {
    try {
      const serverData = await requestServerJson('/search', {
        keywords: keyword,
        page,
        pagesize,
        type: 'song',
      });
      const lists = serverData?.data?.lists || serverData?.data?.info;
      if (Array.isArray(lists) && lists.length > 0) {
        return lists.map(mapKuGouSong).filter((t) => t.hash);
      }
    } catch {
      if (apiConfig.mode === 'server') throw new Error('连接外部 KuGouMusicApi 失败');
    }
  }

  const url = `http://mobilecdn.kugou.com/api/v3/search/song?format=json&keyword=${encodeURIComponent(
    keyword,
  )}&page=${page}&pagesize=${pagesize}&showtype=1`;
  const data = await requestDirectJson(url);
  const list = data?.data?.info || [];
  return list.map(mapKuGouSong).filter((t: Track) => t.hash);
}

export async function searchPlaylists(keyword: string, page = 1): Promise<Playlist[]> {
  const url = `http://mobilecdn.kugou.com/api/v3/search/special?format=json&keyword=${encodeURIComponent(
    keyword,
  )}&page=${page}&pagesize=20&showtype=1`;
  const data = await requestDirectJson(url);
  const list = data?.data?.info || [];
  return list.map((item: Record<string, any>) => ({
    id: String(item.specialid),
    name: String(item.specialname || '').replace(/<\/?em>/g, ''),
    description: String(item.intro || '精选歌单'),
    cover: normalizeCover(item.imgurl),
    creator: String(item.nickname || '酷狗音乐人'),
    playCount: Number(item.play_count || item.playcount || 0),
    trackCount: Number(item.song_count || item.songcount || 0),
  }));
}

export async function searchAlbums(keyword: string, page = 1): Promise<AlbumItem[]> {
  const url = `http://mobilecdn.kugou.com/api/v3/search/album?format=json&keyword=${encodeURIComponent(
    keyword,
  )}&page=${page}&pagesize=20`;
  const data = await requestDirectJson(url);
  const list = data?.data?.info || [];
  return list.map((item: Record<string, any>) => ({
    albumId: String(item.albumid),
    name: String(item.albumname || '').replace(/<\/?em>/g, ''),
    singerName: String(item.singername || '').replace(/<\/?em>/g, ''),
    cover: normalizeCover(item.imgurl),
    publishTime: String(item.publishtime || '').slice(0, 10),
  }));
}

export async function searchArtists(keyword: string): Promise<ArtistItem[]> {
  const songs = await searchSongs(keyword, 1, 25);
  const seen = new Map<string, ArtistItem>();
  for (const s of songs) {
    const primary = s.artist.split(/[、/&,]/)[0].trim();
    if (primary && !seen.has(primary)) {
      seen.set(primary, {
        singerId: seen.size + 1,
        name: primary,
        avatar: s.cover,
        songCount: songs.filter((t) => t.artist.includes(primary)).length,
      });
    }
  }
  return [...seen.values()];
}

export async function getStyleRecommendations(tagKeyword: string): Promise<Track[]> {
  const queryMap: Record<string, string> = {
    华语流行: '华语流行热歌',
    粤语流行: '粤语经典流行',
    韩语流行: 'K-Pop热门单曲',
    日语流行: '日语流行精选',
    英语流行: '欧美流行热单',
    网络流行: '抖音热歌榜',
    DJ: '车载DJ热歌',
    国风: '国风古风纯享',
    电子: '电子纯音乐电音',
    ACG: '二次元动漫神曲',
    纯音乐: '唯美纯音乐钢琴',
    嘻哈: '中文说唱Rap',
    治愈: '温柔治愈轻音乐',
    深夜: '深夜EMO安静听歌',
    学习: '纯音乐专注学习',
    运动: '运动跑步燃曲',
    通勤: '清晨通勤好心情',
  };
  const q = queryMap[tagKeyword] || tagKeyword;
  const tracks = await searchSongs(q, 1, 20);
  // If user is not logged in yet, float free-playable songs first so clicking right away plays immediately!
  if (!apiConfig.userProfile) {
    return tracks.sort((a, b) => Number(Boolean(a.isVip)) - Number(Boolean(b.isVip)));
  }
  return tracks;
}

export async function getDailyRecommendations(): Promise<Track[]> {
  if (apiConfig.userProfile?.token && apiConfig.mode !== 'server') {
    try {
      const nativeDaily = await fetchNativeDailyRecommend(apiConfig.userProfile);
      if (nativeDaily.length > 0) return nativeDaily;
    } catch {
      // fall through
    }
  }
  if (shouldTryServer()) {
    try {
      const serverRes = await requestServerJson('/everyday/recommend');
      const list = serverRes?.data?.song_list;
      if (Array.isArray(list) && list.length > 0) {
        return list.map(mapKuGouSong).filter((t) => t.hash);
      }
    } catch {
      // fallback
    }
  }
  const [indie, chill] = await Promise.all([
    searchSongs('独立民谣 治愈', 1, 15),
    searchSongs('纯音乐 唯美', 1, 15),
  ]);
  const merged = [...indie, ...chill];
  const unique = new Map<string, Track>();
  for (const t of merged) {
    if (!unique.has(t.hash)) unique.set(t.hash, t);
  }
  return [...unique.values()]
    .sort((a, b) => Number(Boolean(a.isVip)) - Number(Boolean(b.isVip)))
    .slice(0, 24);
}

export async function getRankings(): Promise<RankingItem[]> {
  const data = await requestDirectJson('http://m.kugou.com/rank/list&json=true');
  const list = data?.rank?.list || [];
  return list.slice(0, 18).map((r: Record<string, any>) => ({
    rankId: Number(r.rankid),
    name: String(r.rankname || '热门榜单'),
    updateFrequency: String(r.update_frequency || '每日更新'),
    cover: normalizeCover(r.imgurl || r.album_img_9 || r.img_9),
    banner: normalizeCover(r.banner7url || r.banner_9, 600),
    intro: String(r.intro || ''),
    topPreview: Array.isArray(r.songinfo)
      ? r.songinfo.slice(0, 3).map((s: Record<string, any>) => String(s.songname || s.name || ''))
      : [],
  }));
}

export async function getRankingTracks(
  rankId: number,
  page = 1,
): Promise<{ info: RankingItem; tracks: Track[] }> {
  const data = await requestDirectJson(
    `http://m.kugou.com/rank/info/?rankid=${rankId}&page=${page}&json=true`,
  );
  const infoRaw = data?.info || {};
  const songsRaw = data?.songs?.list || [];
  return {
    info: {
      rankId,
      name: String(infoRaw.rankname || '排行榜'),
      updateFrequency: String(infoRaw.update_frequency || '实时更新'),
      cover: normalizeCover(infoRaw.imgurl || infoRaw.banner7url),
      intro: String(infoRaw.intro || ''),
    },
    tracks: songsRaw.map(mapKuGouSong).filter((t: Track) => t.hash),
  };
}

export async function getRecommendedPlaylists(page = 1): Promise<Playlist[]> {
  const data = await requestDirectJson(`http://m.kugou.com/plist/index&json=true&page=${page}`);
  const list = data?.plist?.list?.info || [];
  return list.slice(0, 16).map((item: Record<string, any>) => ({
    id: String(item.specialid),
    name: String(item.specialname || '精选歌单'),
    description: String(item.intro || 'EchoMusic 为你甄选'),
    cover: normalizeCover(item.imgurl),
    creator: String(item.username || '概念编辑室'),
    playCount: Number(item.playcount || 0),
    trackCount: Number(item.songcount || 0),
  }));
}

export async function getPlaylistDetail(specialId: string): Promise<Playlist> {
  const data = await requestDirectJson(`http://m.kugou.com/plist/list/${specialId}?json=true`);
  const info = data?.info?.list || {};
  const songs = data?.list?.list?.info || [];
  return {
    id: specialId,
    name: String(info.specialname || '歌单详情'),
    description: String(info.intro || ''),
    cover: normalizeCover(info.imgurl),
    creator: String(info.nickname || '酷狗歌单'),
    playCount: Number(info.playcount || 0),
    trackCount: songs.length,
    tracks: songs.map(mapKuGouSong).filter((t: Track) => t.hash),
  };
}

export async function getAlbumTracks(albumId: string): Promise<Track[]> {
  const data = await requestDirectJson(
    `http://mobilecdn.kugou.com/api/v3/album/song?version=9108&albumid=${encodeURIComponent(
      albumId,
    )}&plat=0&pagesize=50&area_code=1`,
  );
  const list = data?.data?.info || [];
  return list.map(mapKuGouSong).filter((t: Track) => t.hash);
}

function buildPlayableCandidates(rawUrls: string[]): string[] {
  const unique = [...new Set(rawUrls.map((u) => u.trim()).filter(Boolean))];
  if (isNativeAndroid()) return unique;
  // In Web browsers, append local loopback proxy candidates so even Chrome HTTPS-Only mode never fails on http://fs.youthandroid*.kugou.com!
  const proxied = unique.map((u) => `/__kg_proxy__?url=${encodeURIComponent(u)}`);
  return [...unique, ...proxied];
}

//Descending fallback order matching EchoMusic desktop compatibilityMode
const QUALITY_FALLBACK_ORDER: SoundQuality[] = [
  'viper_atmos',
  'viper_clear',
  'viper_tape',
  'high',
  'flac',
  '320',
  '128',
];

function buildCandidateQualities(preferred: SoundQuality): SoundQuality[] {
  const startIdx = QUALITY_FALLBACK_ORDER.indexOf(preferred);
  if (startIdx < 0) return ['320', '128'];
  return QUALITY_FALLBACK_ORDER.slice(startIdx);
}

/**
 * Resolves playable audio stream URLs + 7-tier Quality Options!
 * Never wraps audio URLs in local proxy — returns direct HTTPS CDN URLs for rock-solid <audio> playback.
 */
export async function resolveTrackPlayUrl(
  track: Track,
  preferredQuality: SoundQuality = '320',
  strictQuality = false,
  preferMp3 = false,
): Promise<{
  urls: string[];
  resolvedQuality: SoundQuality;
  qualityOptions: QualityOption[];
  cover?: string;
  duration?: number;
  downgradeNotice?: string;
}> {
  if (track.source === 'local' && track.localBlobUrl) {
    return {
      urls: [track.localBlobUrl],
      resolvedQuality: 'flac',
      qualityOptions: [],
    };
  }
  if (track.streamUrl) {
    return {
      urls: [track.streamUrl],
      resolvedQuality: '128',
      qualityOptions: [],
    };
  }

  const user = apiConfig.userProfile;
  const membership = getUserQualityMembership(user);

  // Step 1: Query get_res_privilege/lite for exact 7-tier quality hashes, MB sizes & VIP eligibility
  let qualityOptions: QualityOption[] = [];
  let enrichedAlbumId = track.albumId;
  let enrichedAlbumAudioId = track.albumAudioId;
  let enrichedCover: string | undefined;
  let enrichedDuration: number | undefined;

  try {
    const priv = await fetchTrackQualityOptions(track, user);
    qualityOptions = priv.options;
    if (priv.albumId) enrichedAlbumId = priv.albumId;
    if (priv.albumAudioId) enrichedAlbumAudioId = priv.albumAudioId;
    if (priv.cover) enrichedCover = priv.cover;
    if (priv.duration) enrichedDuration = priv.duration;
  } catch {
    // Continue even if privilege query fails
  }

  // If user explicitly tapped a specific quality in the popup, check access restriction first
  const requestedOpt = qualityOptions.find((o) => o.quality === preferredQuality);
  if (strictQuality && requestedOpt?.disabledReason) {
    throw new Error(`无法切换至${requestedOpt.label}：${requestedOpt.disabledReason}`);
  }

  const candidateQualities = strictQuality
    ? [preferredQuality]
    : buildCandidateQualities(preferredQuality);

  // Step 2: Logged-in EchoMusic 3-step Auth Merge (/v1/user_verify -> /v1/authorization -> /tracker/v5/url)
  if (membership.isLoggedIn && user && apiConfig.mode !== 'server') {
    for (const q of candidateQualities) {
      const opt = qualityOptions.find((o) => o.quality === q);
      if (opt && opt.disabledReason) continue;
      const targetHash = opt?.hash || track.hash;
      if (!targetHash) continue;

      try {
        const urls = await resolveNativeAuthMergeSongUrls(targetHash, q, user, {
          albumId: enrichedAlbumId,
          albumAudioId: enrichedAlbumAudioId,
          preferMp3,
        });
        if (urls.length > 0) {
          return {
            urls: buildPlayableCandidates(urls),
            resolvedQuality: q,
            qualityOptions,
            cover: enrichedCover,
            duration: enrichedDuration,
            downgradeNotice:
              q !== preferredQuality && requestedOpt?.disabledReason
                ? `当前账号${requestedOpt.disabledReason}，已自动为您切换为「${opt?.label || q}」播放`
                : undefined,
          };
        }
      } catch {
        // try next candidate quality
      }
    }

    // Compatibility empty-quality probe (normalizes to 128 on KuGou tracker)
    if (!strictQuality) {
      try {
        const urls = await resolveNativeAuthMergeSongUrls(track.hash, '', user, {
          albumId: enrichedAlbumId,
          albumAudioId: enrichedAlbumAudioId,
        });
        if (urls.length > 0) {
          return {
            urls: buildPlayableCandidates(urls),
            resolvedQuality: '128',
            qualityOptions,
            cover: enrichedCover,
            duration: enrichedDuration,
          };
        }
      } catch {
        // fall through
      }
    }
  }

  // Step 3: Optional external KuGouMusicApi server if configured
  if (shouldTryServer()) {
    for (const q of candidateQualities) {
      try {
        const serverRes = await requestServerJson('/song/url', {
          hash: qualityOptions.find((o) => o.quality === q)?.hash || track.hash,
          album_id: enrichedAlbumId,
          album_audio_id: enrichedAlbumAudioId,
          quality: q,
        });
        const rawList = serverRes?.url || serverRes?.backupUrl || [];
        const urls = (Array.isArray(rawList) ? rawList : [rawList])
          .filter((u) => typeof u === 'string' && u.trim())
          .map((u: string) => u.trim());
        if (urls.length > 0) {
          return {
            urls,
            resolvedQuality: q,
            qualityOptions,
            cover: enrichedCover,
            duration: enrichedDuration,
          };
        }
      } catch {
        // continue
      }
    }
  }

  // Step 4: Unlogged-in direct mobile playInfo (plays all non-VIP public songs directly via HTTPS CDN!)
  for (const q of candidateQualities) {
    const opt = qualityOptions.find((o) => o.quality === q);
    if (opt && !opt.exists) continue;
    const h = opt?.hash || track.hash;
    try {
      const info = await requestDirectJson(
        `http://m.kugou.com/app/i/getSongInfo.php?cmd=playInfo&hash=${h}`,
      );
      if (info?.imgUrl && !enrichedCover) enrichedCover = normalizeCover(info.imgUrl);
      if (Number(info?.timeLength) > 0 && !enrichedDuration) {
        enrichedDuration = Number(info.timeLength);
      }

      const urls: string[] = [];
      if (typeof info?.url === 'string' && info.url.trim()) {
        urls.push(info.url.trim());
      }
      if (Array.isArray(info?.backup_url)) {
        for (const b of info.backup_url) {
          if (typeof b === 'string' && b.trim()) {
            urls.push(b.trim());
          }
        }
      }
      if (urls.length > 0) {
        return {
          urls: buildPlayableCandidates(urls),
          resolvedQuality: q,
          qualityOptions,
          cover: enrichedCover,
          duration: enrichedDuration,
        };
      }
    } catch {
      // continue
    }
  }

  if (!membership.isLoggedIn) {
    throw new Error('🔒 该曲目需登录播放，请前往「设置」扫码登录（概念版登录后可免费畅听标准音质）');
  }
  throw new Error('该曲目需概念版 VIP 权限，请在「设置」点击「领取今日概念 VIP」后重试');
}

export async function getTrackLyrics(track: Track): Promise<LyricLine[]> {
  if (track.source === 'local') {
    return [
      {
        timeMs: 0,
        durationMs: 5000,
        text: `${track.title} - ${track.artist}`,
        translation: '本地无损音频播放中',
      },
    ];
  }

  try {
    const durMs = Math.max((track.duration || 200) * 1000, 10000);
    const searchUrl = `http://krcs.kugou.com/search?ver=1&man=yes&client=mobi&keyword=${encodeURIComponent(
      `${track.artist} - ${track.title}`,
    )}&duration=${durMs}&hash=${track.hash}`;
    const searchData = await requestDirectJson(searchUrl);
    const cand = searchData?.candidates?.[0];
    if (cand?.id && cand?.accesskey) {
      const dlUrl = `http://lyrics.kugou.com/download?ver=1&client=pc&id=${cand.id}&accesskey=${cand.accesskey}&fmt=krc&charset=utf8`;
      const dlData = await requestDirectJson(dlUrl);
      if (dlData?.content) {
        const parsed = parseAnyLyrics(String(dlData.content), true);
        if (parsed.length > 0) return parsed;
      }
      const lrcUrl = `http://lyrics.kugou.com/download?ver=1&client=pc&id=${cand.id}&accesskey=${cand.accesskey}&fmt=lrc&charset=utf8`;
      const lrcData = await requestDirectJson(lrcUrl);
      if (lrcData?.content) {
        const parsed = parseAnyLyrics(String(lrcData.content), true);
        if (parsed.length > 0) return parsed;
      }
    }
  } catch {
    // fallback
  }

  return [
    { timeMs: 0, durationMs: 4000, text: track.title, translation: track.artist },
    { timeMs: 4000, durationMs: 6000, text: '纯音乐或暂无逐字歌词，尽情享受旋律 ~' },
  ];
}

export async function getSongComments(
  hash: string,
  page = 1,
): Promise<{ hot: CommentItem[]; latest: CommentItem[]; total: number }> {
  if (!hash) return { hot: [], latest: [], total: 0 };

  try {
    const url = `http://m.comment.service.kugou.com/index.php?r=commentsv2/getCommentWithLike&code=fc4be23b4e972707f36b8a828a93ba8a&extdata=${hash}&p=${page}&pagesize=20`;
    const data = await requestDirectJson(url);

    const mapComment = (c: Record<string, any>, isHot = false): CommentItem => ({
      id: String(c.id || Math.random()),
      userName: String(c.uname || 'Echo 听友'),
      userAvatar: normalizeCover(c.uhead, 120),
      content: String(c.content || '').trim(),
      likeCount: Number(c.like?.count || c.likenum || 0),
      time: String(c.addtime || ''),
      isHot,
      replyContent: c.pcontent ? String(c.pcontent) : undefined,
      replyUser: c.puname ? String(c.puname) : undefined,
    });

    const hotList = Array.isArray(data?.weightList)
      ? data.weightList
          .map((c: Record<string, any>) => mapComment(c, true))
          .filter((c: CommentItem) => c.content)
      : [];
    const latestList = Array.isArray(data?.list)
      ? data.list
          .map((c: Record<string, any>) => mapComment(c, false))
          .filter((c: CommentItem) => c.content)
      : [];

    return {
      hot: hotList,
      latest: latestList,
      total: Number(data?.count || hotList.length + latestList.length),
    };
  } catch {
    return { hot: [], latest: [], total: 0 };
  }
}

const FM_SEEDS = [
  '独立流行 治愈',
  'CityPop 复古律动',
  '轻音乐 钢琴森林',
  '国风 唯美古风',
  '民谣 温暖故事',
  '纯音乐 星空唯美',
];

const FM_MODE_SEEDS: Record<string, string[]> = {
  normal: ['华语流行 治愈', '流行热歌 经典', '温柔女声 精选'],
  small: ['独立民谣 小众', 'CityPop 复古律动', '后摇 独立乐队'],
  peak: ['抖音神曲 高潮', '热门榜单 爆款', '燃曲 节奏'],
  radio: ['深夜电台 轻音乐', '钢琴森林 助眠', '慵懒爵士 氛围'],
};

export async function getPersonalFmBatch(opts: NativePersonalFmOptions = {}): Promise<Track[]> {
  if (apiConfig.userProfile?.token && apiConfig.mode !== 'server') {
    try {
      const nativeFm = await fetchNativePersonalFm(apiConfig.userProfile, opts);
      if (nativeFm.length > 0) return nativeFm;
    } catch {
      // fall through
    }
  }
  const poolSeeds = FM_MODE_SEEDS[opts.mode || 'normal'] || FM_SEEDS;
  const randomSeed = poolSeeds[Math.floor(Math.random() * poolSeeds.length)];
  const randomPage = Math.floor(Math.random() * 2) + 1;
  const list = await searchSongs(randomSeed, randomPage, 25);
  const playableFirst = list.filter((t) => !t.isVip);
  const pool = !apiConfig.userProfile && playableFirst.length >= 4 ? playableFirst : list;
  return pool.sort(() => Math.random() - 0.5).slice(0, 12);
}

export async function importExternalPlaylist(
  input: string,
  customName?: string,
  onProgress?: (done: number, total: number) => void,
): Promise<Playlist> {
  const trimmed = input.trim();

  const kgSpecialMatch =
    trimmed.match(/special\/single\/(\d+)/i) ||
    trimmed.match(/plist\/list\/(\d+)/i) ||
    trimmed.match(/specialid=(\d+)/i) ||
    (/^\d{5,12}$/.test(trimmed) ? [trimmed, trimmed] : null);

  if (kgSpecialMatch?.[1]) {
    try {
      const detail = await getPlaylistDetail(kgSpecialMatch[1]);
      if (detail.tracks && detail.tracks.length > 0) {
        return {
          ...detail,
          id: `user-import-${Date.now()}`,
          name: customName?.trim() || detail.name,
          isUserCreated: true,
          externalSource: '酷狗歌单直连导入',
        };
      }
    } catch {
      // continue
    }
  }

  const lines = trimmed
    .split(/\r?\n/)
    .map((l) => l.replace(/^\s*\d+[\.\、\-\)\s]+/, '').trim())
    .filter((l) => l.length >= 2 && !/^https?:\/\//i.test(l))
    .slice(0, 30);

  if (lines.length === 0) {
    throw new Error('请输入有效的酷狗歌单链接/ID，或每行粘贴一首「歌名 - 歌手」文本列表');
  }

  const matchedTracks: Track[] = [];
  for (let i = 0; i < lines.length; i++) {
    onProgress?.(i + 1, lines.length);
    try {
      const res = await searchSongs(lines[i], 1, 3);
      if (res[0]) matchedTracks.push(res[0]);
    } catch {
      // skip
    }
  }

  if (matchedTracks.length === 0) {
    throw new Error('未能匹配到对应曲目，请检查歌名格式');
  }

  return {
    id: `user-import-${Date.now()}`,
    name: customName?.trim() || `导入歌单 (${matchedTracks.length}首)`,
    description: `通过 EchoMusic 智能匹配导入，共匹配 ${matchedTracks.length}/${lines.length} 首歌曲`,
    cover: matchedTracks[0]?.cover || '/logo.png',
    creator: '我导入的歌单',
    trackCount: matchedTracks.length,
    tracks: matchedTracks,
    isUserCreated: true,
    externalSource: '跨平台歌单匹配',
  };
}

export async function testServerConnection(
  serverUrl: string,
): Promise<{ ok: boolean; latencyMs: number; message: string }> {
  const start = performance.now();
  const prev = apiConfig.serverUrl;
  try {
    apiConfig.serverUrl = serverUrl;
    await requestServerJson('/search/hot');
    const latencyMs = Math.round(performance.now() - start);
    return { ok: true, latencyMs, message: `连接成功 (${latencyMs}ms)` };
  } catch (err) {
    return {
      ok: false,
      latencyMs: Math.round(performance.now() - start),
      message: (err as Error)?.message || '无法连接服务端',
    };
  } finally {
    apiConfig.serverUrl = prev;
  }
}

export async function sendLoginCaptcha(mobile: string): Promise<boolean> {
  if (apiConfig.mode === 'server' && apiConfig.serverUrl.trim()) {
    const res = await requestServerJson('/captcha/sent', { mobile });
    return res?.status === 1;
  }
  await sendNativeMobileCode(mobile);
  return true;
}

export async function loginByCellphone(mobile: string, code: string): Promise<UserProfile> {
  if (apiConfig.mode === 'server' && apiConfig.serverUrl.trim()) {
    const res = await requestServerJson('/login/cellphone', { mobile, code });
    if (res?.status !== 1 || !res?.data) {
      throw new Error(res?.data?.errmsg || res?.error_msg || '验证码登录失败');
    }
    return {
      userid: String(res.data.userid),
      token: String(res.data.token),
      nickname: String(res.data.nickname || 'Echo 概念听友'),
      avatar: normalizeCover(res.data.pic, 200),
      authPlatform: 'lite',
      isVip: Number(res.data.is_vip || 0) === 1,
      vipTypeLabel: Number(res.data.is_vip || 0) === 1 ? '概念VIP' : '概念听友',
      level: 5,
    };
  }
  return loginNativeByMobileCode(mobile, code);
}

export async function claimDailyConceptVip(): Promise<string> {
  if (apiConfig.mode === 'server' && apiConfig.serverUrl.trim()) {
    const res = await requestServerJson('/youth/vip');
    if (res?.status === 1) {
      return '🎉 概念版今日畅听 VIP 领取成功！';
    }
    throw new Error(res?.error_msg || '领取失败');
  }
  if (!apiConfig.userProfile) {
    throw new Error('请先登录酷狗概念版账号后再领取今日 VIP');
  }
  return claimNativeConceptDailyVip(apiConfig.userProfile);
}
