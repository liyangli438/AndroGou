import { Capacitor, CapacitorHttp } from '@capacitor/core';

export type ExternalPlatform = 'auto' | 'netease' | 'qq' | 'kugou';

export interface ExternalTrackSeed {
  title: string;
  artist: string;
  album?: string;
}

export interface ParsedExternalPlaylist {
  platform: 'netease' | 'qq';
  sourceLabel: string;
  name: string;
  description: string;
  cover: string;
  creator: string;
  totalCount: number;
  seeds: ExternalTrackSeed[];
}

export interface DetectedInputInfo {
  kind: 'netease' | 'qq' | 'kugou' | 'shortlink' | 'text' | 'empty';
  id?: string;
  url?: string;
  label: string;
}

const MAX_EXTERNAL_TRACKS = 120;

function isNative(): boolean {
  return Capacitor.isNativePlatform();
}

async function fetchExternalText(
  targetUrl: string,
  options: {
    method?: 'GET' | 'POST';
    headers?: Record<string, string>;
    body?: string;
  } = {},
): Promise<{ text: string; finalUrl: string }> {
  const method = options.method || 'GET';
  const headers: Record<string, string> = {
    'User-Agent':
      'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/126.0.0.0 Safari/537.36',
    ...(options.headers || {}),
  };

  if (isNative()) {
    const res =
      method === 'POST'
        ? await CapacitorHttp.post({
            url: targetUrl,
            headers,
            data: options.body || '',
          })
        : await CapacitorHttp.get({
            url: targetUrl,
            headers,
          });
    const text = typeof res.data === 'string' ? res.data : JSON.stringify(res.data);
    return { text, finalUrl: res.url || targetUrl };
  }

  const fetchHeaders: Record<string, string> = {
    'x-kg-headers': JSON.stringify(headers),
  };
  if (method === 'POST' && headers['Content-Type']) {
    fetchHeaders['Content-Type'] = headers['Content-Type'];
  }

  const res = await fetch(`/__kg_proxy__?url=${encodeURIComponent(targetUrl)}`, {
    method,
    headers: fetchHeaders,
    body: method === 'POST' ? options.body : undefined,
  });
  if (!res.ok) throw new Error(`请求失败 (HTTP ${res.status})`);
  const text = await res.text();
  const finalUrl = res.headers.get('X-Final-Url') || targetUrl;
  return { text, finalUrl };
}

function extractFirstUrl(text: string): string | null {
  const m = text.match(/https?:\/\/[^\s"'<>，。！？、）】\]]+/i);
  return m ? m[0] : null;
}

function extractNeteaseId(text: string): string | null {
  const patterns = [
    /(?:music\.163\.com|163\.com)[^\s]*?(?:playlist|toplist)[^\s]*?[?&#]id=(\d{4,14})/i,
    /(?:music\.163\.com|163\.com)\/(?:#\/)?(?:m\/)?playlist\/(\d{4,14})/i,
    /playlist\?id=(\d{4,14})/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) return m[1];
  }
  return null;
}

function extractQqId(text: string): string | null {
  const patterns = [
    /y\.qq\.com\/n\/(?:ryqq|yqq)\/playlist\/(\d{5,14})/i,
    /y\.qq\.com\/[^\s]*?taoge\.html[^\s]*?[?&]id=(\d{5,14})/i,
    /y\.qq\.com\/[^\s]*?[?&](?:disstid|tid|id)=(\d{5,14})/i,
    /qq\.com\/[^\s]*?playlist\/(\d{5,14})/i,
  ];
  for (const re of patterns) {
    const m = text.match(re);
    if (m?.[1]) return m[1];
  }
  return null;
}

function extractKuGouId(text: string): string | null {
  const m =
    text.match(/kugou\.com[^\s]*?special\/single\/(\d+)/i) ||
    text.match(/kugou\.com[^\s]*?plist\/list\/(\d+)/i) ||
    text.match(/special\/single\/(\d+)/i) ||
    text.match(/plist\/list\/(\d+)/i) ||
    text.match(/specialid=(\d+)/i);
  return m?.[1] || null;
}

export function detectPlaylistInput(
  rawInput: string,
  preferredPlatform: ExternalPlatform = 'auto',
): DetectedInputInfo {
  const trimmed = rawInput.trim();
  if (!trimmed) {
    return { kind: 'empty', label: '' };
  }

  // 1. Direct URL / share text matching
  const neId = extractNeteaseId(trimmed);
  if (neId) {
    return { kind: 'netease', id: neId, label: `已识别：网易云音乐歌单 #${neId}` };
  }

  const qqId = extractQqId(trimmed);
  if (qqId) {
    return { kind: 'qq', id: qqId, label: `已识别：QQ 音乐歌单 #${qqId}` };
  }

  const kgId = extractKuGouId(trimmed);
  if (kgId) {
    return { kind: 'kugou', id: kgId, label: `已识别：酷狗歌单 #${kgId}` };
  }

  // 2. Short links (163cn.tv, c6.y.qq.com/base/fcgi-bin/u, kugou short link)
  const url = extractFirstUrl(trimmed);
  if (url) {
    if (/163cn\.tv|163cn\.link/i.test(url)) {
      return { kind: 'shortlink', url, label: '已识别：网易云短链接（导入时自动展开）' };
    }
    if (/c6?\.y\.qq\.com|i\.y\.qq\.com|y\.qq\.com/i.test(url)) {
      return { kind: 'shortlink', url, label: '已识别：QQ 音乐分享链接（导入时自动展开）' };
    }
    if (/kugou\.com/i.test(url)) {
      return { kind: 'shortlink', url, label: '已识别：酷狗分享链接（导入时自动展开）' };
    }
  }

  // 3. Pure numeric ID
  if (/^\d{5,14}$/.test(trimmed)) {
    if (preferredPlatform === 'netease') {
      return { kind: 'netease', id: trimmed, label: `网易云音乐歌单 ID #${trimmed}` };
    }
    if (preferredPlatform === 'qq') {
      return { kind: 'qq', id: trimmed, label: `QQ 音乐歌单 ID #${trimmed}` };
    }
    if (preferredPlatform === 'kugou') {
      return { kind: 'kugou', id: trimmed, label: `酷狗歌单 ID #${trimmed}` };
    }
    return {
      kind: 'kugou',
      id: trimmed,
      label: `纯数字 ID #${trimmed}（上方可切换网易云 / QQ音乐 / 酷狗）`,
    };
  }

  // 4. Plain text list
  const lineCount = trimmed
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 2 && !/^https?:\/\//i.test(l)).length;
  return {
    kind: 'text',
    label: lineCount > 0 ? `已识别：文本曲目列表（约 ${lineCount} 首）` : '请输入有效的歌单链接或曲目文本',
  };
}

export async function resolveShortPlaylistLink(url: string): Promise<DetectedInputInfo> {
  const { text, finalUrl } = await fetchExternalText(url, {
    headers: {
      Accept: 'text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8',
    },
  });

  // First inspect final redirected URL
  const fromUrl = detectPlaylistInput(finalUrl, 'auto');
  if (fromUrl.kind === 'netease' || fromUrl.kind === 'qq' || fromUrl.kind === 'kugou') {
    return fromUrl;
  }

  // Fallback: inspect HTML body for embedded playlist IDs
  const htmlNe =
    text.match(/playlist\?id=(\d{5,14})/i) || text.match(/"playlistId"\s*:\s*"?(\d{5,14})"?/i);
  if (htmlNe?.[1] && /163/i.test(finalUrl + url)) {
    return { kind: 'netease', id: htmlNe[1], label: `已识别：网易云音乐歌单 #${htmlNe[1]}` };
  }

  const htmlQq =
    text.match(/disstid["']?\s*[:=]\s*["']?(\d{5,14})/i) ||
    text.match(/taoge\.html[^\s"'<>]*?id=(\d{5,14})/i) ||
    text.match(/\/playlist\/(\d{5,14})/i);
  if (htmlQq?.[1] && /qq\.com/i.test(finalUrl + url)) {
    return { kind: 'qq', id: htmlQq[1], label: `已识别：QQ 音乐歌单 #${htmlQq[1]}` };
  }

  const htmlKg = extractKuGouId(text);
  if (htmlKg) {
    return { kind: 'kugou', id: htmlKg, label: `已识别：酷狗歌单 #${htmlKg}` };
  }

  throw new Error('未能从该分享短链中解析出歌单 ID，请尝试复制完整歌单链接或歌单 ID');
}

function normalizeHttpCover(raw?: string): string {
  if (!raw) return '/logo.png';
  return raw.replace(/^http:\/\//i, 'https://');
}

/**
 * Fetch playlist metadata & tracks from NetEase Cloud Music public APIs.
 */
export async function fetchNeteasePlaylist(playlistId: string): Promise<ParsedExternalPlaylist> {
  const headers = {
    Referer: 'https://music.163.com/',
    Origin: 'https://music.163.com',
  };

  let pl: Record<string, any> | null = null;
  try {
    const { text } = await fetchExternalText(
      `https://music.163.com/api/v6/playlist/detail?id=${encodeURIComponent(playlistId)}&n=1000`,
      { headers },
    );
    const json = JSON.parse(text);
    if (json?.code === 200 && json?.playlist) {
      pl = json.playlist;
    }
  } catch {
    // fallback below
  }

  if (!pl) {
    const { text } = await fetchExternalText(
      `https://music.163.com/api/playlist/detail?id=${encodeURIComponent(playlistId)}`,
      { headers },
    );
    const json = JSON.parse(text);
    pl = json?.result || json?.playlist || null;
  }

  if (!pl) {
    throw new Error('无法读取该网易云歌单，请确认歌单已设为「公开」且 ID 正确');
  }

  const name = String(pl.name || `网易云歌单 ${playlistId}`).trim();
  const cover = normalizeHttpCover(pl.coverImgUrl);
  const creator = String(pl.creator?.nickname || '网易云音乐用户').trim();
  const description = String(pl.description || '').trim();

  const rawTracks: any[] = Array.isArray(pl.tracks) ? pl.tracks : [];
  const rawTrackIds: { id: number | string }[] = Array.isArray(pl.trackIds) ? pl.trackIds : [];
  const totalCount = Math.max(rawTrackIds.length, rawTracks.length, Number(pl.trackCount || 0));

  const mapNeTrack = (t: any): ExternalTrackSeed | null => {
    const title = String(t?.name || '').trim();
    if (!title) return null;
    const arList = t?.ar || t?.artists || [];
    const artist = Array.isArray(arList)
      ? arList
          .map((a: any) => String(a?.name || '').trim())
          .filter(Boolean)
          .slice(0, 3)
          .join(' / ')
      : '';
    const album = String(t?.al?.name || t?.album?.name || '').trim();
    return { title, artist, album };
  };

  const seeds: ExternalTrackSeed[] = [];
  const seenIds = new Set<string>();

  for (const t of rawTracks) {
    if (seeds.length >= MAX_EXTERNAL_TRACKS) break;
    const mapped = mapNeTrack(t);
    if (mapped) {
      seeds.push(mapped);
      if (t?.id) seenIds.add(String(t.id));
    }
  }

  // If playlist detail only returned partial tracks (e.g. 10 or 20), hydrate remaining via v3/song/detail
  const missingIds = rawTrackIds
    .map((x) => String(x?.id || ''))
    .filter((id) => id && !seenIds.has(id))
    .slice(0, Math.max(0, MAX_EXTERNAL_TRACKS - seeds.length));

  if (missingIds.length > 0) {
    const CHUNK = 50;
    for (let i = 0; i < missingIds.length; i += CHUNK) {
      const batch = missingIds.slice(i, i + CHUNK).map((id) => ({ id: Number(id) || id }));
      try {
        const { text } = await fetchExternalText(
          `https://music.163.com/api/v3/song/detail?c=${encodeURIComponent(JSON.stringify(batch))}`,
          { headers },
        );
        const json = JSON.parse(text);
        const songs: any[] = Array.isArray(json?.songs) ? json.songs : [];
        for (const s of songs) {
          const mapped = mapNeTrack(s);
          if (mapped) seeds.push(mapped);
        }
      } catch {
        // continue with what we have
      }
    }
  }

  if (seeds.length === 0) {
    throw new Error('该网易云歌单暂无可读取的曲目（可能是私密歌单）');
  }

  return {
    platform: 'netease',
    sourceLabel: '网易云音乐歌单导入',
    name,
    description: description || `来自网易云音乐 · 创建者 ${creator}`,
    cover,
    creator,
    totalCount,
    seeds,
  };
}

/**
 * Fetch playlist metadata & tracks from QQ Music public APIs (with musicu fallback).
 */
export async function fetchQqPlaylist(disstid: string): Promise<ParsedExternalPlaylist> {
  const headers = {
    Referer: 'https://y.qq.com/',
    Origin: 'https://y.qq.com',
  };

  const mapQqSong = (s: any): ExternalTrackSeed | null => {
    const title = String(s?.name || s?.songname || s?.title || '').trim();
    if (!title) return null;
    const singers = Array.isArray(s?.singer) ? s.singer : [];
    const artist = singers
      .map((a: any) => String(a?.name || '').trim())
      .filter(Boolean)
      .slice(0, 3)
      .join(' / ');
    const album = String(s?.album?.name || s?.albumname || '').trim();
    return { title, artist, album };
  };

  // Primary: fcg_ucc_getcdinfo_byids_cp (returns full songlist in one shot)
  try {
    const url =
      `https://c.y.qq.com/qzone/fcg-bin/fcg_ucc_getcdinfo_byids_cp.fcg` +
      `?type=1&json=1&utf8=1&onlysong=0&new_format=1&disstid=${encodeURIComponent(disstid)}` +
      `&format=json&inCharset=utf8&outCharset=utf-8`;
    const { text } = await fetchExternalText(url, { headers });
    const cleaned = text.trim().replace(/^callback\(/, '').replace(/\);?$/, '');
    const json = JSON.parse(cleaned);
    const cd = json?.cdlist?.[0];
    const songlist: any[] = Array.isArray(cd?.songlist) ? cd.songlist : [];
    if (cd && songlist.length > 0) {
      const seeds = songlist
        .slice(0, MAX_EXTERNAL_TRACKS)
        .map(mapQqSong)
        .filter((x): x is ExternalTrackSeed => Boolean(x));

      if (seeds.length > 0) {
        const creator = String(cd.nickname || cd.nick || 'QQ音乐用户').trim();
        return {
          platform: 'qq',
          sourceLabel: 'QQ音乐歌单导入',
          name: String(cd.dissname || `QQ音乐歌单 ${disstid}`).trim(),
          description:
            String(cd.desc || '')
              .replace(/<[^>]+>/g, ' ')
              .trim() || `来自 QQ 音乐 · 创建者 ${creator}`,
          cover: normalizeHttpCover(cd.logo || cd.headurl),
          creator,
          totalCount: Number(cd.total_song_num || songlist.length),
          seeds,
        };
      }
    }
  } catch {
    // fallback to musicu.fcg
  }

  // Fallback: u.y.qq.com/cgi-bin/musicu.fcg (paginated up to MAX_EXTERNAL_TRACKS)
  const seeds: ExternalTrackSeed[] = [];
  let name = `QQ音乐歌单 ${disstid}`;
  let description = '';
  let cover = '/logo.png';
  let creator = 'QQ音乐用户';
  let totalCount = 0;

  const PAGE_SIZE = 60;
  for (let begin = 0; begin < MAX_EXTERNAL_TRACKS; begin += PAGE_SIZE) {
    const payload = {
      req_0: {
        module: 'music.srfDissInfo.aiDissInfo',
        method: 'uniform_get_Dissinfo',
        param: {
          disstid: Number(disstid) || disstid,
          enc_host_uin: '',
          tag: 1,
          userinfo: 1,
          song_begin: begin,
          song_num: PAGE_SIZE,
        },
      },
    };
    const { text } = await fetchExternalText('https://u.y.qq.com/cgi-bin/musicu.fcg', {
      method: 'POST',
      headers: {
        ...headers,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
    });
    const json = JSON.parse(text);
    const data = json?.req_0?.data;
    if (!data) break;

    if (begin === 0 && data.dirinfo) {
      name = String(data.dirinfo.title || name).trim();
      description = String(data.dirinfo.desc || '')
        .replace(/<[^>]+>/g, ' ')
        .trim();
      cover = normalizeHttpCover(data.dirinfo.picurl || data.dirinfo.picurl2);
      creator = String(data.dirinfo.creator?.nick || creator).trim();
      totalCount = Number(data.total_song_num || data.dirinfo.songnum || 0);
    }

    const batch: any[] = Array.isArray(data.songlist) ? data.songlist : [];
    for (const s of batch) {
      if (seeds.length >= MAX_EXTERNAL_TRACKS) break;
      const mapped = mapQqSong(s);
      if (mapped) seeds.push(mapped);
    }

    if (batch.length < PAGE_SIZE || (totalCount > 0 && seeds.length >= totalCount)) {
      break;
    }
  }

  if (seeds.length === 0) {
    throw new Error('无法读取该 QQ 音乐歌单，请确认歌单已公开且链接/ID 正确');
  }

  return {
    platform: 'qq',
    sourceLabel: 'QQ音乐歌单导入',
    name,
    description: description || `来自 QQ 音乐 · 创建者 ${creator}`,
    cover,
    creator,
    totalCount: Math.max(totalCount, seeds.length),
    seeds,
  };
}
