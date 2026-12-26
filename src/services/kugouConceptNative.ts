import { Capacitor, CapacitorHttp } from '@capacitor/core';
import QRCode from 'qrcode';
import {
  getConceptDevice,
  KG_LITE_APPID,
  KG_LITE_CLIENTVER,
  KG_SRC_APPID,
  KG_STD_APPID,
  KG_STD_CLIENTVER,
  kgAesDecrypt,
  kgAesEncrypt,
  kgPlaylistAesDecrypt,
  kgPlaylistAesEncrypt,
  kgRsaEncryptPkcs1,
  kgRsaEncryptRaw,
  randomAlphaNum,
  signatureAndroidParams,
  signatureWebParams,
  signKey,
  signParamsKey,
  updateConceptDeviceDfid,
} from '@/utils/kugouCrypto';
import type {
  Playlist,
  QualityMembership,
  QualityOption,
  SoundQuality,
  Track,
  UserProfile,
} from '@/types/music';

const LITE_T2_KEY = 'fd14b35e3f81af3817a20ae7adae7020';
const LITE_T2_IV = '17a20ae7adae7020';
const LITE_T1_KEY = '5e4ef500e9597fe004bd09a46d8add98';
const LITE_T1_IV = '04bd09a46d8add98';

export const QUALITY_META: {
  quality: SoundQuality;
  label: string;
  badge: QualityOption['badge'];
  levels: number[];
  requireSuperVip?: boolean;
}[] = [
  { quality: '128', label: '标准', badge: 'SD', levels: [1, 2] },
  { quality: '320', label: '高品质', badge: 'HQ', levels: [4] },
  { quality: 'flac', label: '无损', badge: 'SQ', levels: [5] },
  { quality: 'high', label: 'Hi-Res', badge: 'HR', levels: [6] },
  { quality: 'viper_tape', label: '蝰蛇母带', badge: 'VPT', levels: [0], requireSuperVip: true },
  { quality: 'viper_clear', label: '蝰蛇超清', badge: 'VPC', levels: [0], requireSuperVip: true },
  { quality: 'viper_atmos', label: '蝰蛇全景声', badge: 'VPA', levels: [0], requireSuperVip: true },
];

export function getQualityBadge(q?: SoundQuality | null): QualityOption['badge'] {
  return QUALITY_META.find((m) => m.quality === q)?.badge || 'HQ';
}

export function getQualityLabel(q?: SoundQuality | null): string {
  return QUALITY_META.find((m) => m.quality === q)?.label || '高品质';
}

export function formatFileSize(bytes?: number): string {
  if (!bytes || bytes <= 0) return '';
  if (bytes >= 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024 / 1024).toFixed(1)}G`;
  if (bytes >= 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)}M`;
  return `${(bytes / 1024).toFixed(1)}K`;
}

interface SignedRequestOptions {
  baseURL?: string;
  url: string;
  method?: 'GET' | 'POST';
  params?: Record<string, any>;
  data?: Record<string, any> | string;
  headers?: Record<string, string>;
  encryptType?: 'android' | 'web';
  encryptKey?: boolean;
  isLite?: boolean;
  token?: string;
  userid?: string;
  customDfid?: string;
}

export async function sendSignedKuGouRequest<T = any>(opts: SignedRequestOptions): Promise<T> {
  const isLite = opts.isLite ?? true;
  const device = getConceptDevice();
  const clienttime = Math.floor(Date.now() / 1000);
  const appid = isLite ? KG_LITE_APPID : KG_STD_APPID;
  const clientver = isLite ? KG_LITE_CLIENTVER : KG_STD_CLIENTVER;

  const baseParams: Record<string, any> = {
    dfid: opts.customDfid || device.dfid || '-',
    mid: device.mid,
    uuid: '-',
    appid,
    clientver,
    clienttime,
  };

  if (opts.token) baseParams.token = opts.token;
  if (opts.userid && opts.userid !== '0') baseParams.userid = opts.userid;

  const mergedParams: Record<string, any> = {
    ...baseParams,
    ...(opts.params || {}),
  };

  if (opts.encryptKey && mergedParams.hash) {
    mergedParams.key = signKey(
      String(mergedParams.hash),
      String(mergedParams.mid),
      mergedParams.userid || 0,
      isLite,
    );
  }

  const bodyStr =
    opts.data === undefined
      ? ''
      : typeof opts.data === 'string'
        ? opts.data
        : JSON.stringify(opts.data);

  if (!mergedParams.signature) {
    mergedParams.signature =
      opts.encryptType === 'web'
        ? signatureWebParams(mergedParams, bodyStr)
        : signatureAndroidParams(mergedParams, bodyStr, isLite);
  }

  const query = new URLSearchParams();
  for (const [k, v] of Object.entries(mergedParams)) {
    if (v !== undefined && v !== null) {
      query.set(k, typeof v === 'object' ? JSON.stringify(v) : String(v));
    }
  }

  const baseUrl = (opts.baseURL || 'https://gateway.kugou.com').replace(/\/+$/, '');
  const fullUrl = `${baseUrl}${opts.url.startsWith('/') ? opts.url : `/${opts.url}`}?${query.toString()}`;

  const kgHeaders: Record<string, string> = {
    'User-Agent': 'Android15-1070-11083-46-0-DiscoveryDRADProtocol-wifi',
    dfid: String(mergedParams.dfid),
    clienttime: String(mergedParams.clienttime),
    mid: String(mergedParams.mid),
    'kg-rc': '1',
    'kg-thash': '5d816a0',
    'kg-rec': '1',
    'kg-rf': 'B9EDA08A64250DEFFBCADDEE00F8F25F',
    ...(opts.headers || {}),
  };

  const method = opts.method || 'GET';
  if (method === 'POST' && !kgHeaders['Content-Type'] && !kgHeaders['content-type']) {
    kgHeaders['Content-Type'] = 'application/json;charset=utf-8';
  }

  if (Capacitor.isNativePlatform()) {
    const res = await CapacitorHttp.request({
      method,
      url: fullUrl,
      headers: kgHeaders,
      // Send exact serialized bodyStr so Capacitor/JSONObject never reorders keys and breaks KuGou signature!
      data: method === 'POST' ? bodyStr : undefined,
    });
    if (typeof res.data === 'string') {
      try {
        return JSON.parse(res.data) as T;
      } catch {
        return res.data as unknown as T;
      }
    }
    return res.data as T;
  }

  const proxyUrl = `/__kg_proxy__?url=${encodeURIComponent(fullUrl)}`;
  const res = await fetch(proxyUrl, {
    method,
    headers: {
      ...(kgHeaders['Content-Type'] ? { 'Content-Type': kgHeaders['Content-Type'] } : {}),
      'x-kg-headers': JSON.stringify(kgHeaders),
    },
    body: method === 'POST' && bodyStr ? bodyStr : undefined,
  });

  const text = await res.text();
  try {
    return JSON.parse(text) as T;
  } catch {
    return text as unknown as T;
  }
}

let dfidRegisteredOnce = false;

export async function ensureNativeConceptDfid(): Promise<string> {
  const device = getConceptDevice();
  if (dfidRegisteredOnce) return device.dfid;
  dfidRegisteredOnce = true;

  try {
    const dataMap = {
      availableRamSize: 4983533568,
      availableRomSize: 48114719,
      availableSDSize: 48114717,
      basebandVer: '',
      batteryLevel: 92,
      batteryStatus: 3,
      brand: 'Xiaomi',
      buildSerial: 'unknown',
      device: 'marble',
      imei: device.guid,
      imsi: '',
      manufacturer: 'Xiaomi',
      uuid: device.guid,
      accelerometer: false,
      accelerometerValue: '',
      gravity: false,
      gravityValue: '',
      gyroscope: false,
      gyroscopeValue: '',
      light: false,
      lightValue: '',
      magnetic: false,
      magneticValue: '',
      orientation: false,
      orientationValue: '',
      pressure: false,
      pressureValue: '',
      step_counter: false,
      step_counterValue: '',
      temperature: false,
      temperatureValue: '',
    };
    const aesEnc = kgPlaylistAesEncrypt(dataMap);
    const p = kgRsaEncryptPkcs1({ aes: aesEnc.key, uid: '0', token: '' }, true);

    const rawRes = await sendSignedKuGouRequest<any>({
      baseURL: 'https://userservice.kugou.com',
      url: '/risk/v3/r_register_dev',
      method: 'POST',
      params: { part: 1, platid: 1, p },
      data: aesEnc.str,
      encryptType: 'android',
      isLite: true,
    });

    if (typeof rawRes === 'string' && rawRes.length > 8) {
      const b64 = btoa(rawRes);
      const dec = kgPlaylistAesDecrypt(b64, aesEnc.key);
      if (dec?.data?.dfid) {
        updateConceptDeviceDfid(String(dec.data.dfid));
        return String(dec.data.dfid);
      }
    } else if (rawRes?.data?.dfid) {
      updateConceptDeviceDfid(String(rawRes.data.dfid));
      return String(rawRes.data.dfid);
    }
  } catch {
    // keep fallback
  }
  return device.dfid;
}

/**
 * Membership helper matching EchoMusic's songQualityAccess.ts
 */
export function getUserQualityMembership(user?: UserProfile | null): QualityMembership {
  if (!user || !user.token || !user.userid) {
    return { isLoggedIn: false, conceptVip: false, superVip: false };
  }
  const superVip = Boolean(user.isSuperVip || ((user.userType || 0) & 16) !== 0);
  const conceptVip = Boolean(superVip || user.isVip || (user.vipType || 0) > 0);
  return {
    isLoggedIn: true,
    conceptVip,
    superVip,
  };
}

/**
 * Queries POST /v2/get_res_privilege/lite (x-router: media.store.kugou.com)
 * Exact port of MakcRe/KuGouMusicApi module/privilege_lite.js + EchoMusic songQualityAccess.ts!
 * Returns all 7 quality options with exact MB sizes, hashes, and VIP restriction reasons!
 */
export async function fetchTrackQualityOptions(
  track: Track,
  user?: UserProfile | null,
): Promise<{
  options: QualityOption[];
  albumId?: string;
  albumAudioId?: string;
  cover?: string;
  duration?: number;
}> {
  const membership = getUserQualityMembership(user);
  const isLite = (user?.authPlatform ?? 'lite') === 'lite';
  const appid = isLite ? KG_LITE_APPID : KG_STD_APPID;
  const clientver = isLite ? KG_LITE_CLIENTVER : KG_STD_CLIENTVER;

  const dataMap = {
    appid,
    area_code: 1,
    behavior: 'play',
    clientver,
    need_hash_offset: 1,
    relate: 1,
    support_verify: 1,
    resource: [
      {
        type: 'audio',
        page_id: 0,
        hash: track.hash.toLowerCase(),
        album_id: track.albumId || 0,
      },
    ],
    qualities: [
      '128',
      '320',
      'flac',
      'high',
      'viper_atmos',
      'viper_tape',
      'viper_clear',
      'super',
      'multitrack',
    ],
  };

  const res = await sendSignedKuGouRequest({
    url: '/v2/get_res_privilege/lite',
    method: 'POST',
    data: dataMap,
    headers: {
      'x-router': 'media.store.kugou.com',
      'Content-Type': 'application/json',
    },
    encryptType: 'android',
    isLite,
    token: user?.token,
    userid: user?.userid,
  });

  const resource = Array.isArray(res?.data) ? res.data[0] : null;
  const relateGoods: any[] = Array.isArray(resource?.relate_goods) ? resource.relate_goods : [];
  const transParam = resource?.trans_param || {};

  const options: QualityOption[] = QUALITY_META.map((meta) => {
    let relateItem = null;
    for (const lv of meta.levels) {
      const hit = relateGoods.find((g) => g.level === lv && g.quality === meta.quality);
      if (hit) {
        relateItem = hit;
        break;
      }
    }
    if (!relateItem) {
      relateItem = relateGoods.find((g) => g.quality === meta.quality) || null;
    }

    const exists = Boolean(relateItem);
    const needVip = exists && Number(relateItem.privilege ?? 0) !== 0;
    // Concept Edition "免费听": logged-in Concept user can play 128 standard even on VIP songs!
    const freeListen = isLite && meta.quality === '128' && needVip && membership.isLoggedIn;
    const obtainable = freeListen || (exists && !needVip && Number(relateItem.status ?? 1) !== 0);

    // Prefer MP3/FLAC relateItem.hash for universal browser + Android playback, with OGG size matching client popup
    const oggSize =
      meta.quality === '128'
        ? transParam.ogg_128_filesize
        : meta.quality === '320'
          ? transParam.ogg_320_filesize
          : 0;
    const size = exists ? Number(oggSize || relateItem?.info?.filesize || 0) : 0;
    const itemHash = exists ? String(relateItem?.hash || track.hash).toLowerCase() : '';

    const requireVipType: '' | 'concept' | 'suvip' =
      exists && !obtainable && needVip
        ? meta.requireSuperVip
          ? 'suvip'
          : 'concept'
        : meta.requireSuperVip
          ? 'suvip'
          : '';

    let disabledReason = '';
    if (!exists) {
      disabledReason = '歌曲不支持';
    } else if (meta.requireSuperVip) {
      if (!membership.superVip) disabledReason = '需超级 VIP';
    } else if (!obtainable && needVip) {
      if (!membership.isLoggedIn) {
        disabledReason = meta.quality === '128' ? '需登录概念版' : '需概念版 VIP';
      } else if (!membership.conceptVip) {
        disabledReason = '需概念版 VIP';
      }
    }

    return {
      quality: meta.quality,
      label: meta.label,
      badge: meta.badge,
      hash: itemHash,
      size,
      sizeText: formatFileSize(size),
      exists,
      obtainable,
      freeListen,
      needVip,
      requireVipType,
      disabledReason,
    };
  });

  const info = resource?.info || {};
  const rawCover =
    info.image || info.img || resource?.album_sizable_cover || transParam.union_cover || '';
  const durRaw = Number(info.duration || resource?.timelength || 0);

  return {
    options,
    albumId: resource?.album_id ? String(resource.album_id) : undefined,
    albumAudioId:
      resource?.album_audio_id && Number(resource.album_audio_id) > 0
        ? String(resource.album_audio_id)
        : undefined,
    cover: rawCover
      ? String(rawCover).replace('{size}', '400').replace(/^http:\/\//i, 'https://')
      : undefined,
    duration: durRaw > 10000 ? Math.round(durRaw / 1000) : durRaw > 0 ? durRaw : undefined,
  };
}

// Session-cached user_verify auth token (per user token)
let cachedVerifyTokenKey = '';
let cachedVerifyAuth = '';
let cachedVerifyAt = 0;

export class KuGouTokenExpiredError extends Error {
  readonly code = 'TOKEN_EXPIRED';
  constructor(message = '酷狗登录凭证已过期，请前往「设置」退出并重新扫码登录') {
    super(message);
    this.name = 'KuGouTokenExpiredError';
  }
}

export function isKuGouTokenExpiredError(err: unknown): boolean {
  if (!err) return false;
  if (err instanceof KuGouTokenExpiredError) return true;
  const msg = String((err as Error)?.message || err);
  return /token\s*invalid|35005|登录凭证已过期/i.test(msg);
}

async function getNativeUserVerifyAuth(user: UserProfile): Promise<string> {
  const key = `${user.userid}:${user.token}`;
  if (cachedVerifyTokenKey === key && cachedVerifyAuth && Date.now() - cachedVerifyAt < 300_000) {
    return cachedVerifyAuth;
  }

  const isLite = (user.authPlatform ?? 'lite') === 'lite';
  const res = await sendSignedKuGouRequest({
    baseURL: 'http://gateway.kugou.com',
    url: '/v1/user_verify',
    method: 'GET',
    params: { module_id: 51 },
    headers: { 'x-router': 'trackercdngz.kugou.com' },
    encryptType: 'android',
    isLite,
    token: user.token,
    userid: user.userid,
  });

  const errCode = Number(res?.error_code || res?.errcode || 0);
  const dataStr = typeof res?.data === 'string' ? res.data : '';
  if (errCode === 35005 || errCode === 20018 || /token\s*invalid/i.test(dataStr)) {
    cachedVerifyTokenKey = '';
    cachedVerifyAuth = '';
    cachedVerifyAt = 0;
    throw new KuGouTokenExpiredError();
  }

  const auth = String(res?.data?.auth || '').trim();
  if (!auth) {
    throw new Error(res?.msg || res?.error_msg || dataStr || '获取歌曲播放授权失败');
  }

  cachedVerifyTokenKey = key;
  cachedVerifyAuth = auth;
  cachedVerifyAt = Date.now();
  return auth;
}

/**
 * Exact Port of EchoMusic's 3-Step /song/url/auth/merge:
 * 1) /v1/user_verify -> userAuth
 * 2) /v1/authorization -> { auth, open_time }
 * 3) /tracker/v5/url -> { url: [...], backupUrl: [...] }
 */
export async function resolveNativeAuthMergeSongUrls(
  hash: string,
  quality: SoundQuality | '',
  user: UserProfile,
  opts?: { albumId?: string; albumAudioId?: string; ppageId?: string | number; preferMp3?: boolean },
): Promise<string[]> {
  await ensureNativeConceptDfid();
  const isLite = (user.authPlatform ?? 'lite') === 'lite';
  const userAuth = await getNativeUserVerifyAuth(user);

  const albumAudioIdNum = Number(opts?.albumAudioId || 0);
  const albumIdNum = Number(opts?.albumId || 0);
  const cleanHash = hash.toLowerCase();

  // Step 2: /v1/authorization
  const authRes = await sendSignedKuGouRequest({
    baseURL: 'http://gateway.kugou.com',
    url: '/v1/authorization',
    method: 'GET',
    params: {
      authorization: userAuth,
      module_id: 51,
      album_audio_id: albumAudioIdNum,
      clientver: 11561,
      hash: cleanHash,
    },
    headers: { 'x-router': 'trackercdngz.kugou.com' },
    encryptType: 'android',
    isLite,
    token: user.token,
    userid: user.userid,
  });

  const songAuth = String(authRes?.data?.auth || '');
  const openTime = authRes?.data?.open_time || 0;
  if (!songAuth && !openTime) {
    throw new Error('歌曲播放授权校验未通过');
  }

  // Step 3: /tracker/v5/url
  const pageId = isLite ? 967177915 : 151369488;
  const ppageId =
    opts?.ppageId ||
    (isLite ? '356753938,823673182,967485191' : '463467626,350369493,788954147');

  const urlRes = await sendSignedKuGouRequest({
    baseURL: 'https://gateway.kugou.com',
    url: '/tracker/v5/url',
    method: 'GET',
    params: {
      album_id: albumIdNum,
      area_code: 1,
      module: '',
      hash: cleanHash,
      need_m: 0,
      ssa_flag: 'is_fromtrack',
      version: 11430,
      open_time: openTime,
      ptype: 0,
      need_ogg: opts?.preferMp3 ? 0 : 1,
      page_id: pageId,
      auth: songAuth,
      mtype: 0,
      quality: quality || 128,
      album_audio_id: albumAudioIdNum,
      behavior: 'play',
      pid: isLite ? 411 : 2,
      module_id: 51,
      cmd: 26,
      ppage_id: ppageId,
      clientver: 11561,
      pidversion: 3001,
      cdnBackup: 1,
    },
    encryptType: 'android',
    encryptKey: true,
    isLite,
    token: user.token,
    userid: user.userid,
    customDfid: randomAlphaNum(24).toLowerCase(),
  });

  const urls: string[] = [];
  const pushUrls = (val: unknown) => {
    if (Array.isArray(val)) {
      for (const item of val) {
        if (typeof item === 'string' && item.trim()) {
          // Keep original http:// scheme! Subdomains like fs.youthandroid2.kugou.com
          // only have *.kugou.com certs and fail TLS if forced to https://
          urls.push(item.trim());
        }
      }
    } else if (typeof val === 'string' && val.trim()) {
      urls.push(val.trim());
    }
  };

  pushUrls(urlRes?.url);
  pushUrls(urlRes?.backupUrl);
  pushUrls(urlRes?.backup_url);
  return [...new Set(urls)];
}

/**
 * 1. Native QR Code Login
 */
export async function createNativeQrLogin(platform: 'lite' | 'standard' = 'lite'): Promise<{
  qrKey: string;
  qrImageBase64: string;
  qrUrl: string;
}> {
  await ensureNativeConceptDfid();
  const isLite = platform === 'lite';
  const targetAppId = isLite ? KG_LITE_APPID : KG_STD_APPID;

  const res = await sendSignedKuGouRequest({
    baseURL: 'https://login-user.kugou.com',
    url: '/v2/qrcode',
    method: 'GET',
    params: {
      appid: targetAppId,
      type: 1,
      plat: 4,
      qrcode_txt: `https://h5.kugou.com/apps/loginQRCode/html/index.html?appid=${targetAppId}&`,
      srcappid: KG_SRC_APPID,
    },
    encryptType: 'web',
    isLite,
  });

  const qrKey = String(res?.data?.qrcode || '');
  if (!qrKey) {
    throw new Error(res?.errmsg || '生成登录二维码失败');
  }
  const qrUrl = `https://h5.kugou.com/apps/loginQRCode/html/index.html?qrcode=${qrKey}`;
  const qrImageBase64 =
    res?.data?.qrcode_img ||
    (await QRCode.toDataURL(qrUrl, {
      margin: 2,
      width: 240,
      color: { dark: '#181F2C', light: '#FFFFFF' },
    }));

  return { qrKey, qrImageBase64, qrUrl };
}

export async function checkNativeQrLogin(
  qrKey: string,
  platform: 'lite' | 'standard' = 'lite',
): Promise<{
  status: number;
  profile?: UserProfile;
}> {
  const isLite = platform === 'lite';
  const targetAppId = isLite ? KG_LITE_APPID : KG_STD_APPID;
  const device = getConceptDevice();

  const res = await sendSignedKuGouRequest({
    baseURL: 'https://login-user.kugou.com',
    url: '/v2/get_userinfo_qrcode',
    method: 'GET',
    params: {
      plat: 4,
      appid: targetAppId,
      srcappid: KG_SRC_APPID,
      qrcode: qrKey,
      dev: device.dev,
    },
    encryptType: 'web',
    isLite,
  });

  const status = Number(res?.data?.status ?? -1);
  if (status === 4 && res?.data?.token && res?.data?.userid) {
    const userid = String(res.data.userid);
    const token = String(res.data.token);
    const nickname = String(res.data.nickname || `概念听友_${userid.slice(-4)}`);
    const rawPic = String(res.data.pic || '').replace(/^http:\/\//i, 'https://');

    const profile: UserProfile = {
      userid,
      token,
      nickname,
      avatar: rawPic || '/logo.png',
      authPlatform: platform,
      isVip: Number(res.data.is_vip || 0) === 1,
      vipType: Number(res.data.vip_type || 0),
      userType: Number(res.data.user_type || 0),
      vipTypeLabel: Number(res.data.is_vip || 0) === 1 ? '概念VIP' : '概念版账号',
      level: 5,
    };

    try {
      const vipInfo = await fetchNativeVipDetail(profile);
      profile.isVip = vipInfo.isVip;
      profile.isSuperVip = vipInfo.isSuperVip;
      profile.vipType = vipInfo.vipType;
      profile.userType = vipInfo.userType;
      profile.vipTypeLabel = vipInfo.label;
    } catch {
      // ignore
    }

    return { status: 4, profile };
  }

  return { status };
}

/**
 * 2. Native Mobile SMS Code Send & Verify Login
 */
export async function sendNativeMobileCode(mobile: string): Promise<void> {
  const payload = {
    businessid: 5,
    mobile: mobile.trim(),
    plat: 3,
  };

  // Note: KuGou's /v7/send_mobile_code rejects unregistered/random dfid with error_code 20028 ("请先通过验证").
  // Matching MakcRe/KuGouMusicApi captcha_sent.js, pass dfid='-' and try HTTPS loginserviceretry first with HTTP fallback.
  let res: any;
  try {
    res = await sendSignedKuGouRequest({
      baseURL: 'https://loginserviceretry.kugou.com',
      url: '/v7/send_mobile_code',
      method: 'POST',
      data: payload,
      encryptType: 'android',
      isLite: true,
      customDfid: '-',
    });
  } catch {
    res = await sendSignedKuGouRequest({
      baseURL: 'http://login.user.kugou.com',
      url: '/v7/send_mobile_code',
      method: 'POST',
      data: payload,
      encryptType: 'android',
      isLite: true,
      customDfid: '-',
    });
  }

  if (res?.status !== 1) {
    const serverMsg =
      (typeof res?.data === 'string' && res.data.trim()) ||
      res?.data?.errmsg ||
      res?.error_msg ||
      '';
    throw new Error(
      res?.error_code === 34172 || res?.error_code === 20028
        ? `${serverMsg || '触发安全验证'}，建议优先使用「扫码登录」（免验证码秒登）`
        : serverMsg
          ? `发送失败：${serverMsg}`
          : `发送失败 (${res?.error_code || '未知原因'})，建议使用扫码登录`,
    );
  }
}

export async function loginNativeByMobileCode(mobile: string, code: string): Promise<UserProfile> {
  await ensureNativeConceptDfid();
  const device = getConceptDevice();
  const dateTime = Date.now();
  const cleanMobile = mobile.trim();
  const maskedMobile = `${cleanMobile.slice(0, 2)}*****${cleanMobile.slice(10, 11)}`;

  const aesPayload = kgAesEncrypt({ mobile: cleanMobile, code: code.trim() }) as {
    str: string;
    key: string;
  };
  const t2 = kgAesEncrypt(
    `${device.guid}|0f607264fc6318a92b9e13c65db7cd3c|${device.mac}|${device.dev}|${dateTime}`,
    { key: LITE_T2_KEY, iv: LITE_T2_IV },
  ) as string;
  const t1 = kgAesEncrypt(`|${dateTime}`, { key: LITE_T1_KEY, iv: LITE_T1_IV }) as string;
  const pk = kgRsaEncryptRaw({ clienttime_ms: dateTime, key: aesPayload.key }, true).toUpperCase();

  const dataMap: Record<string, any> = {
    plat: 1,
    support_multi: 1,
    t1,
    t2,
    clienttime_ms: dateTime,
    mobile: maskedMobile,
    key: signParamsKey(dateTime, true),
    pk,
    params: aesPayload.str,
    dfid: device.dfid,
    dev: device.dev,
    gitversion: '5f0b7c4',
  };

  const res = await sendSignedKuGouRequest({
    baseURL: 'https://loginserviceretry.kugou.com',
    url: '/v7/login_by_verifycode',
    method: 'POST',
    data: dataMap,
    encryptType: 'android',
    isLite: true,
    headers: {
      'support-calm': '1',
      'User-Agent': 'Android16-1070-11440-130-0-LOGIN-wifi',
    },
  });

  if (res?.status !== 1 || !res?.data) {
    throw new Error(res?.data?.errmsg || res?.error_msg || '验证码登录失败');
  }

  let mergedData = { ...res.data };
  if (mergedData.secu_params) {
    const dec = kgAesDecrypt(String(mergedData.secu_params), aesPayload.key);
    if (dec && typeof dec === 'object') {
      mergedData = { ...mergedData, ...dec };
    } else if (typeof dec === 'string' && dec) {
      mergedData.token = dec;
    }
  }

  const userid = String(mergedData.userid || '');
  const token = String(mergedData.token || '');
  if (!userid || !token) {
    throw new Error('登录响应未返回有效令牌');
  }

  const profile: UserProfile = {
    userid,
    token,
    vipType: Number(mergedData.vip_type || 0),
    vipToken: String(mergedData.vip_token || ''),
    userType: Number(mergedData.user_type || 0),
    authPlatform: 'lite',
    nickname: String(mergedData.nickname || `概念听友_${userid.slice(-4)}`),
    avatar: String(mergedData.pic || '').replace(/^http:\/\//i, 'https://') || '/logo.png',
    isVip: Number(mergedData.is_vip || mergedData.vip_type || 0) > 0,
    vipTypeLabel: Number(mergedData.is_vip || 0) > 0 ? '概念VIP' : '概念版账号',
    level: 5,
  };

  try {
    const vipInfo = await fetchNativeVipDetail(profile);
    profile.isVip = vipInfo.isVip;
    profile.isSuperVip = vipInfo.isSuperVip;
    profile.vipType = vipInfo.vipType;
    profile.userType = vipInfo.userType;
    profile.vipTypeLabel = vipInfo.label;
  } catch {
    // ignore
  }

  return profile;
}

/**
 * 3. Fetch User Concept VIP / Super VIP Status
 */
export async function fetchNativeVipDetail(user: UserProfile): Promise<{
  isVip: boolean;
  isSuperVip: boolean;
  vipType: number;
  userType: number;
  label: string;
}> {
  const isLite = (user.authPlatform ?? 'lite') === 'lite';
  const res = await sendSignedKuGouRequest({
    baseURL: 'https://kugouvip.kugou.com',
    url: '/v1/get_union_vip',
    method: 'GET',
    params: { busi_type: 'concept' },
    encryptType: 'android',
    isLite,
    token: user.token,
    userid: user.userid,
  });

  const data = res?.data || {};
  const busiVip: any[] = Array.isArray(data.busi_vip) ? data.busi_vip : [];
  const userType = Number(data.user_type || 0);
  const vipType = Number(data.vip_type || 0);
  const isSuperVip =
    (userType & 16) !== 0 ||
    busiVip.some((v) => v.product_type === 'svip' && Number(v.is_vip) === 1);
  const isConceptVip =
    isSuperVip ||
    vipType === 6 ||
    Number(data.is_vip) === 1 ||
    busiVip.some((v) => Number(v.is_vip) === 1);

  return {
    isVip: isConceptVip,
    isSuperVip,
    vipType: vipType || (isConceptVip ? 6 : 0),
    userType,
    label: isSuperVip ? '超级VIP' : isConceptVip ? '概念VIP' : '概念版听友',
  };
}

export async function claimNativeConceptDailyVip(user: UserProfile): Promise<string> {
  await ensureNativeConceptDfid();
  const todayStr = new Date().toISOString().slice(0, 10);
  let claimed = false;
  let lastErr = '';

  try {
    const dayRes = await sendSignedKuGouRequest({
      url: '/youth/v1/recharge/receive_vip_listen_song',
      method: 'POST',
      params: { source_id: 90139, receive_day: todayStr },
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      encryptType: 'android',
      isLite: true,
      token: user.token,
      userid: user.userid,
    });
    if (dayRes?.status === 1 || dayRes?.error_code === 0) {
      claimed = true;
    } else if (dayRes?.error_msg) {
      lastErr = String(dayRes.error_msg);
    }
  } catch (err) {
    lastErr = (err as Error)?.message || '';
  }

  try {
    const now = Date.now();
    const adRes = await sendSignedKuGouRequest({
      url: '/youth/v1/ad/play_report',
      method: 'POST',
      data: {
        ad_id: 12307537187,
        play_end: now,
        play_start: now - 30000,
      },
      encryptType: 'android',
      isLite: true,
      token: user.token,
      userid: user.userid,
    });
    if (adRes?.status === 1 || adRes?.error_code === 0) {
      claimed = true;
    }
  } catch {
    // ignore
  }

  if (claimed) {
    return '🎉 概念VIP 今日畅听权益领取成功！已解锁无损 SQ 与 Hi-Res 音质';
  }
  if (lastErr.includes('已领') || lastErr.includes('上限') || lastErr.includes('repeat')) {
    return '✨ 今日概念VIP 权益已在生效中';
  }
  throw new Error(lastErr || '暂时无法领取（需概念版登录态或今日已领完）');
}

export async function fetchNativeUserPlaylists(user: UserProfile): Promise<Playlist[]> {
  const isLite = (user.authPlatform ?? 'lite') === 'lite';
  const PAGE_SIZE = 30;
  const rawList: any[] = [];

  for (let page = 1; page <= 10; page++) {
    const res = await sendSignedKuGouRequest({
      url: '/v7/get_all_list',
      method: 'POST',
      params: {
        plat: 1,
        userid: Number(user.userid),
        token: user.token,
      },
      data: {
        userid: user.userid,
        token: user.token,
        total_ver: 979,
        type: 2,
        page,
        pagesize: PAGE_SIZE,
      },
      headers: {
        'x-router': 'cloudlist.service.kugou.com',
      },
      encryptType: 'android',
      isLite,
      token: user.token,
      userid: user.userid,
    });

    const info = res?.data?.info || res?.info || [];
    if (!Array.isArray(info) || info.length === 0) break;
    rawList.push(...info);
    if (info.length < PAGE_SIZE) break;
  }

  const playlists: Playlist[] = rawList
    .filter((item: any) => item && item.name)
    .map((item: any) => {
      const name = String(item.name).trim();
      const listid = Number(item.listid || 0);
      const gid = String(item.global_collection_id || '').trim();
      const createGid = String(item.list_create_gid || '').trim();
      const createUid = Number(item.list_create_userid || 0);
      const source = Number(item.source || 0);
      const isOwned =
        source !== 2 && (!createUid || String(createUid) === String(user.userid));
      const isLiked =
        name === '我喜欢' ||
        name === '我喜欢的音乐' ||
        item.is_def === 2 ||
        Number(item.type) === 1;

      const rawPic = String(item.pic || item.m_pic || '');
      const cover = rawPic
        ? rawPic.replace('{size}', '400').replace(/^http:\/\//i, 'https://')
        : '/logo.png';

      return {
        id: gid || createGid || `cloud-${user.userid}-${listid}`,
        name,
        description: `${isOwned ? '自建云歌单' : '收藏云歌单'} · 共 ${item.count || 0} 首`,
        cover,
        creator: String(item.list_create_username || user.nickname),
        trackCount: Number(item.count || 0),
        isUserCreated: true,
        externalSource: isOwned ? '自建歌单' : '收藏歌单',
        cloudListId: listid > 0 ? listid : undefined,
        globalCollectionId: gid || undefined,
        listCreateGid: createGid || undefined,
        isOwnedCloud: isOwned,
        isLikedPlaylist: isLiked,
      };
    });

  // Fallback if no explicit '我喜欢' matched yet: check includes('喜欢') or '默认收藏'
  if (!playlists.some((p) => p.isLikedPlaylist)) {
    const fallbackLiked =
      playlists.find((p) => p.name.includes('喜欢')) ||
      playlists.find((p) => p.name === '默认收藏');
    if (fallbackLiked) fallbackLiked.isLikedPlaylist = true;
  }

  return playlists;
}

function mapCloudSongRecord(item: Record<string, any>): Track | null {
  const hash = String(
    item.hash || item.audio_info?.hash || item.FileHash || '',
  )
    .trim()
    .toLowerCase();
  if (!hash) return null;

  const rawName = String(item.name || item.filename || item.songname || '未知歌曲')
    .trim()
    .replace(/\.(mp3|flac|ogg|wav|m4a|aac|ape|opus|mkv)$/i, '');
  const splitParts = rawName.split(/\s*-\s*/);
  const explicitSinger = String(
    item.singername ||
      item.author_name ||
      (Array.isArray(item.singerinfo)
        ? item.singerinfo.map((s: any) => s.name).filter(Boolean).join(' / ')
        : ''),
  ).trim();
  const explicitTitle = String(item.songname || '').trim();

  const artist =
    explicitSinger || (splitParts.length > 1 ? splitParts[0].trim() : '未知歌手');
  const title =
    explicitTitle ||
    (splitParts.length > 1 ? splitParts.slice(1).join(' - ').trim() : rawName);

  const rawCover = String(
    item.cover ||
      item.album_img ||
      item.sizable_cover ||
      item.album_sizable_cover ||
      item.trans_param?.union_cover ||
      '',
  );
  const cover = rawCover
    ? rawCover.replace('{size}', '400').replace(/^http:\/\//i, 'https://')
    : '/logo.png';

  const rawDur = Number(item.timelen || item.duration || item.timelength || 0);
  const duration = rawDur > 1000 ? Math.round(rawDur / 1000) : rawDur;

  const relateGoods: any[] = Array.isArray(item.relate_goods) ? item.relate_goods : [];
  const hasSq =
    Boolean(item.sqhash || item.hash_flac) ||
    relateGoods.some((g) => g.quality === 'flac' || g.level === 5);
  const hasHq =
    Boolean(item['320hash'] || item.hash_320) ||
    relateGoods.some((g) => g.quality === '320' || g.level === 4);

  return {
    id: hash,
    hash,
    fileid: item.fileid ? Number(item.fileid) : undefined,
    albumId: item.album_id && String(item.album_id) !== '0' ? String(item.album_id) : undefined,
    albumAudioId:
      (item.album_audio_id || item.mixsongid) &&
      String(item.album_audio_id || item.mixsongid) !== '0'
        ? String(item.album_audio_id || item.mixsongid)
        : undefined,
    title: title || rawName,
    artist,
    album: String(item.album_name || item.albuminfo?.name || item.remark || '').trim(),
    cover,
    duration,
    isVip: Number(item.pay_type || (item.privilege === 10 ? 3 : 0)) > 0,
    hasSq,
    hasHq,
    mvHash: item.mvhash ? String(item.mvhash) : undefined,
    source: 'kugou',
  };
}

/**
 * Batch-enriches missing covers, album names, VIP & SQ badges for cloud tracks
 * using a single POST /v2/get_res_privilege/lite call per 40 songs!
 */
export async function enrichCloudTracksMetadata(
  tracks: Track[],
  user?: UserProfile | null,
  maxItems = 80,
): Promise<Track[]> {
  const needEnrich = tracks.filter((t) => !t.cover || t.cover === '/logo.png' || !t.albumAudioId);
  if (needEnrich.length === 0) return tracks;

  const isLite = (user?.authPlatform ?? 'lite') === 'lite';
  const appid = isLite ? KG_LITE_APPID : KG_STD_APPID;
  const clientver = isLite ? KG_LITE_CLIENTVER : KG_STD_CLIENTVER;

  const metaByHash = new Map<string, Partial<Track>>();
  const CHUNK_SIZE = 40;
  const limit = maxItems > 0 ? Math.min(needEnrich.length, maxItems) : needEnrich.length;

  for (let i = 0; i < limit; i += CHUNK_SIZE) {
    const slice = needEnrich.slice(i, i + CHUNK_SIZE);
    try {
      const res = await sendSignedKuGouRequest({
        url: '/v2/get_res_privilege/lite',
        method: 'POST',
        data: {
          appid,
          area_code: 1,
          behavior: 'play',
          clientver,
          need_hash_offset: 0,
          relate: 1,
          support_verify: 1,
          resource: slice.map((t) => ({
            type: 'audio',
            page_id: 0,
            hash: t.hash.toLowerCase(),
            album_id: t.albumId || 0,
          })),
          qualities: ['128', '320', 'flac', 'high'],
        },
        headers: {
          'x-router': 'media.store.kugou.com',
          'Content-Type': 'application/json',
        },
        encryptType: 'android',
        isLite,
        token: user?.token,
        userid: user?.userid,
      });

      const list: any[] = Array.isArray(res?.data) ? res.data : [];
      for (const item of list) {
        const h = String(item?.hash || '').toLowerCase();
        if (!h) continue;
        const info = item?.info || {};
        const rawCover =
          info.image ||
          info.img ||
          item.album_sizable_cover ||
          item.sizable_cover ||
          item.trans_param?.union_cover ||
          '';
        const goods: any[] = Array.isArray(item.relate_goods) ? item.relate_goods : [];
        const durRaw = Number(info.duration || item.timelength || 0);

        metaByHash.set(h, {
          cover: rawCover
            ? String(rawCover).replace('{size}', '400').replace(/^http:\/\//i, 'https://')
            : undefined,
          album: String(item.albumname || item.album_name || '').trim() || undefined,
          albumId: item.album_id && String(item.album_id) !== '0' ? String(item.album_id) : undefined,
          albumAudioId:
            item.album_audio_id && Number(item.album_audio_id) > 0
              ? String(item.album_audio_id)
              : undefined,
          duration: durRaw > 1000 ? Math.round(durRaw / 1000) : durRaw > 0 ? durRaw : undefined,
          isVip: goods.some((g) => g.quality === '128' && Number(g.privilege) !== 0),
          hasSq: goods.some((g) => g.quality === 'flac' || g.level === 5),
          hasHq: goods.some((g) => g.quality === '320' || g.level === 4),
        });
      }
    } catch {
      // ignore enrichment error
    }
  }

  return tracks.map((t) => {
    const extra = metaByHash.get(t.hash.toLowerCase());
    if (!extra) return t;
    return {
      ...t,
      cover: extra.cover || t.cover,
      album: t.album || extra.album || '',
      albumId: t.albumId || extra.albumId,
      albumAudioId: t.albumAudioId || extra.albumAudioId,
      duration: t.duration || extra.duration || 0,
      isVip: extra.isVip ?? t.isVip,
      hasSq: t.hasSq || extra.hasSq,
      hasHq: t.hasHq || extra.hasHq,
    };
  });
}

/**
 * Fetches ALL tracks inside a user's cloud playlist (owned listid OR collected globalCollectionId)
 * Exact port of playlist_track_all_new.js (/v4/get_list_all_file_v3) & playlist_track_all.js!
 */
export async function fetchNativeCloudPlaylistTracks(
  playlist: Playlist,
  user: UserProfile,
): Promise<Track[]> {
  const isLite = (user.authPlatform ?? 'lite') === 'lite';
  const collectedTracks: Track[] = [];

  // 1. Owned Cloud Playlist (including '我喜欢', '默认收藏', user-created lists) via /v4/get_list_all_file_v3
  if (playlist.cloudListId && playlist.isOwnedCloud !== false) {
    const PAGE_SIZE = 300;
    for (let page = 1; page <= 15; page++) {
      const res = await sendSignedKuGouRequest({
        url: '/v4/get_list_all_file_v3',
        method: 'POST',
        data: {
          listid: playlist.cloudListId,
          userid: user.userid,
          type: 0,
          page,
          pagesize: PAGE_SIZE,
          area_code: 1,
          allplatform: 1,
          show_cover: 1,
          token: user.token,
        },
        headers: {
          'x-router': 'cloudlist.service.kugou.com',
        },
        encryptType: 'android',
        isLite,
        token: user.token,
        userid: user.userid,
      });

      const rawSongs =
        res?.data?.info || res?.data?.songs || res?.info || [];
      if (!Array.isArray(rawSongs) || rawSongs.length === 0) break;

      for (const item of rawSongs) {
        const mapped = mapCloudSongRecord(item);
        if (mapped) collectedTracks.push(mapped);
      }
      if (rawSongs.length < PAGE_SIZE) break;
    }

    if (collectedTracks.length > 0) {
      return enrichCloudTracksMetadata(collectedTracks, user);
    }
  }

  // 2. Collected External Playlist ('收藏歌单') via /pubsongs/v2/get_other_list_file_nofilt
  // Prioritize original creator's listCreateGid before collector's globalCollectionId!
  const candidateGids = [...new Set([playlist.listCreateGid, playlist.globalCollectionId].filter(Boolean))] as string[];
  for (const targetGid of candidateGids) {
    const PAGE_SIZE = 100;
    for (let page = 1; page <= 10; page++) {
      const res = await sendSignedKuGouRequest({
        url: '/pubsongs/v2/get_other_list_file_nofilt',
        method: 'GET',
        params: {
          area_code: 1,
          begin_idx: (page - 1) * PAGE_SIZE,
          plat: 1,
          type: 1,
          mode: 1,
          personal_switch: 1,
          extend_fields: 'abtags,hot_cmt,popularization',
          pagesize: PAGE_SIZE,
          global_collection_id: targetGid,
        },
        encryptType: 'android',
        isLite,
        token: user.token,
        userid: user.userid,
      });

      const rawSongs = res?.data?.info || res?.data?.songs || res?.info || [];
      if (!Array.isArray(rawSongs) || rawSongs.length === 0) break;

      for (const item of rawSongs) {
        const mapped = mapCloudSongRecord(item);
        if (mapped) collectedTracks.push(mapped);
      }
      if (rawSongs.length < PAGE_SIZE) break;
    }

    if (collectedTracks.length > 0) {
      return enrichCloudTracksMetadata(collectedTracks, user);
    }
  }

  // 3. Fallback if collected playlist has a numeric cloudListId
  if (playlist.cloudListId && playlist.isOwnedCloud === false) {
    const res = await sendSignedKuGouRequest({
      url: '/v4/get_list_all_file_v3',
      method: 'POST',
      data: {
        listid: playlist.cloudListId,
        userid: user.userid,
        type: 0,
        page: 1,
        pagesize: 300,
        area_code: 1,
        allplatform: 1,
        show_cover: 1,
        token: user.token,
      },
      headers: {
        'x-router': 'cloudlist.service.kugou.com',
      },
      encryptType: 'android',
      isLite,
      token: user.token,
      userid: user.userid,
    });
    const rawSongs = res?.data?.info || res?.data?.songs || [];
    if (Array.isArray(rawSongs)) {
      for (const item of rawSongs) {
        const mapped = mapCloudSongRecord(item);
        if (mapped) collectedTracks.push(mapped);
      }
    }
  }

  return enrichCloudTracksMetadata(collectedTracks, user);
}

/**
 * Adds a track to a cloud playlist (e.g. '我喜欢' listid) — port of module/playlist_tracks_add.js
 */
export async function addTrackToNativeCloudPlaylist(
  listid: number,
  track: Track,
  user: UserProfile,
): Promise<boolean> {
  const isLite = (user.authPlatform ?? 'lite') === 'lite';
  const clienttime = Math.floor(Date.now() / 1000);
  const res = await sendSignedKuGouRequest({
    url: '/cloudlist.service/v6/add_song',
    method: 'POST',
    params: {
      last_time: clienttime,
      last_area: 'gztx',
      userid: user.userid,
      token: user.token,
    },
    data: {
      userid: user.userid,
      token: user.token,
      listid,
      list_ver: 0,
      type: 0,
      slow_upload: 1,
      scene: 'false;null',
      data: [
        {
          number: 1,
          name: `${track.artist} - ${track.title}`,
          hash: track.hash.toLowerCase(),
          size: 0,
          sort: 0,
          timelen: (track.duration || 0) * 1000,
          bitrate: 128,
          album_id: Number(track.albumId || 0),
          mixsongid: Number(track.albumAudioId || 0),
        },
      ],
    },
    encryptType: 'android',
    isLite,
    token: user.token,
    userid: user.userid,
  });
  return res?.status === 1;
}

/**
 * Deletes a track from a cloud playlist by fileid — port of module/playlist_tracks_del.js
 */
export async function deleteTrackFromNativeCloudPlaylist(
  listid: number,
  fileid: number,
  user: UserProfile,
): Promise<boolean> {
  if (!fileid) return false;
  const isLite = (user.authPlatform ?? 'lite') === 'lite';
  const res = await sendSignedKuGouRequest({
    url: '/v4/delete_songs',
    method: 'POST',
    data: {
      listid,
      userid: user.userid,
      data: [{ fileid }],
      type: 0,
      token: user.token,
      list_ver: 0,
    },
    headers: {
      'x-router': 'cloudlist.service.kugou.com',
    },
    encryptType: 'android',
    isLite,
    token: user.token,
    userid: user.userid,
  });
  return res?.status === 1;
}

/**
 * Creates a real cloud playlist on the logged-in user's KuGou account — port of module/playlist_add.js
 */
export async function createNativeCloudPlaylist(
  name: string,
  user: UserProfile,
): Promise<boolean> {
  const isLite = (user.authPlatform ?? 'lite') === 'lite';
  const clienttime = Math.floor(Date.now() / 1000);
  const res = await sendSignedKuGouRequest({
    url: '/cloudlist.service/v5/add_list',
    method: 'POST',
    params: {
      last_time: clienttime,
      last_area: 'gztx',
      userid: user.userid,
      token: user.token,
    },
    data: {
      userid: user.userid,
      token: user.token,
      total_ver: 0,
      name: name.trim(),
      type: 0,
      source: 1,
      is_pri: 0,
      list_create_userid: Number(user.userid),
      list_create_listid: 0,
      list_create_gid: '',
      from_shupinmv: 0,
    },
    encryptType: 'android',
    isLite,
    token: user.token,
    userid: user.userid,
  });
  return res?.status === 1;
}

/**
 * Native Personalized Daily Recommendations — port of module/everyday_recommend.js
 */
export async function fetchNativeDailyRecommend(user: UserProfile): Promise<Track[]> {
  const isLite = (user.authPlatform ?? 'lite') === 'lite';
  const res = await sendSignedKuGouRequest({
    url: '/everyday_song_recommend',
    method: 'POST',
    params: { platform: 'ios' },
    headers: { 'x-router': 'everydayrec.service.kugou.com' },
    encryptType: 'android',
    isLite,
    token: user.token,
    userid: user.userid,
  });

  const rawSongs = res?.data?.song_list || res?.data?.songs || [];
  if (!Array.isArray(rawSongs) || rawSongs.length === 0) return [];
  const mapped: Track[] = [];
  for (const item of rawSongs) {
    const t = mapCloudSongRecord(item);
    if (t) mapped.push(t);
  }
  return enrichCloudTracksMetadata(mapped, user, 40);
}

export type PersonalFmMode = 'normal' | 'small' | 'peak' | 'radio';
export type PersonalFmPoolId = 0 | 1 | 2;
export type PersonalFmAction =
  | 'play'
  | 'garbage'
  | 'click_red'
  | 'cancel_red'
  | 'change_song_pool'
  | 'update_recommend_source';

export interface NativePersonalFmOptions {
  mode?: PersonalFmMode;
  songPoolId?: PersonalFmPoolId;
  action?: PersonalFmAction;
  hash?: string;
  playtime?: number;
  isOverplay?: boolean;
  remainSongcnt?: number;
}

/**
 * Native Personalized FM Radio — port of module/personal_fm.js
 * Supports all 4 modes (normal/small/peak/radio), 3 song pools (0/1/2), and dynamic user feedback!
 */
export async function fetchNativePersonalFm(
  user: UserProfile,
  opts: NativePersonalFmOptions = {},
): Promise<Track[]> {
  const isLite = (user.authPlatform ?? 'lite') === 'lite';
  const device = getConceptDevice();
  const dateTime = Date.now();
  const appid = isLite ? KG_LITE_APPID : KG_STD_APPID;
  const clientver = isLite ? KG_LITE_CLIENTVER : KG_STD_CLIENTVER;

  const dataMap: Record<string, any> = {
    appid,
    clienttime: dateTime,
    mid: device.mid,
    action: opts.action || 'play',
    recommend_source_locked: 0,
    song_pool_id: Number(opts.songPoolId ?? 0),
    callerid: 0,
    m_type: 1,
    platform: 'ios',
    area_code: 1,
    remain_songcnt: Number(opts.remainSongcnt ?? 0),
    clientver,
    is_overplay: opts.isOverplay ? 1 : 0,
    mode: opts.mode || 'normal',
    fakem: 'ca981cfc583a4c37f28d2d49000013c16a0a',
    key: signParamsKey(dateTime, isLite),
    userid: user.userid,
    kguid: user.userid,
    token: user.token,
  };
  if (user.vipType) dataMap.vip_type = user.vipType;
  if (opts.hash) dataMap.hash = opts.hash.toLowerCase();
  if (typeof opts.playtime === 'number' && opts.playtime > 0) {
    dataMap.playtime = Math.round(opts.playtime);
  }

  const res = await sendSignedKuGouRequest({
    url: '/v2/personal_recommend',
    method: 'POST',
    data: dataMap,
    headers: { 'x-router': 'persnfm.service.kugou.com' },
    encryptType: 'android',
    isLite,
    token: user.token,
    userid: user.userid,
  });

  const rawSongs =
    res?.data?.song_list || res?.data?.info || (Array.isArray(res?.data) ? res.data : []);
  if (!Array.isArray(rawSongs) || rawSongs.length === 0) return [];
  const mapped: Track[] = [];
  for (const item of rawSongs) {
    const t = mapCloudSongRecord(item);
    if (t) mapped.push(t);
  }
  return enrichCloudTracksMetadata(mapped, user, 20);
}

export interface ArtistDetailInfo {
  authorId: number;
  name: string;
  avatar: string;
  songCount: number;
  albumCount: number;
  mvCount: number;
  fansCount: number;
  birthday: string;
  intro: string;
}

/**
 * Resolves an artist's KuGou author_id & full desktop-grade profile via /v1/search/author + /kmr/v3/author
 */
export async function fetchNativeArtistDetailByName(
  artistName: string,
  user?: UserProfile | null,
): Promise<ArtistDetailInfo | null> {
  const cleanName = artistName.trim();
  if (!cleanName) return null;
  const isLite = (user?.authPlatform ?? 'lite') === 'lite';

  let authorId = 0;
  let fallback: Partial<ArtistDetailInfo> = { name: cleanName };

  // 1. Search author to obtain exact AuthorId
  try {
    const searchRes = await sendSignedKuGouRequest({
      url: '/v1/search/author',
      method: 'GET',
      params: {
        keyword: cleanName,
        page: 1,
        pagesize: 10,
        platform: 'AndroidFilter',
        iscorrection: 1,
        privilegefilter: 0,
        area_code: 1,
        ...(isLite ? { clientver: 201 } : {}),
      },
      headers: { 'x-router': 'complexsearch.kugou.com' },
      encryptType: 'android',
      isLite,
      token: user?.token,
      userid: user?.userid,
    });

    const lists: any[] = searchRes?.data?.lists || searchRes?.data?.info || [];
    const exact =
      lists.find(
        (a) =>
          String(a.AuthorName || a.singername || '')
            .replace(/<\/?em>/g, '')
            .trim()
            .toLowerCase() === cleanName.toLowerCase(),
      ) || lists[0];

    if (exact) {
      authorId = Number(exact.AuthorId || exact.singerid || 0);
      const rawAva = String(exact.Avatar || exact.imgurl || '');
      fallback = {
        authorId,
        name: String(exact.AuthorName || exact.singername || cleanName).replace(/<\/?em>/g, '').trim(),
        avatar: rawAva
          ? rawAva.replace('{size}', '400').replace(/^http:\/\//i, 'https://')
          : '/logo.png',
        songCount: Number(exact.SongCount || exact.songcount || 0),
        albumCount: Number(exact.AlbumCount || exact.albumcount || 0),
        mvCount: Number(exact.VideoCount || exact.mvcount || 0),
        fansCount: Number(exact.FansNum || exact.fanscount || 0),
      };
    }
  } catch {
    // fallback below
  }

  if (!authorId) {
    return {
      authorId: 0,
      name: cleanName,
      avatar: '/logo.png',
      songCount: 0,
      albumCount: 0,
      mvCount: 0,
      fansCount: 0,
      birthday: '',
      intro: '',
    };
  }

  // 2. Fetch rich detail (/kmr/v3/author) for bio, birthday, exact counts & high-res avatar
  try {
    const detailRes = await sendSignedKuGouRequest({
      url: '/kmr/v3/author',
      method: 'POST',
      data: { author_id: authorId },
      headers: {
        'x-router': 'openapi.kugou.com',
        'kg-tid': '36',
      },
      encryptType: 'android',
      isLite,
      token: user?.token,
      userid: user?.userid,
    });

    const d = detailRes?.data || {};
    const rawAva = String(d.sizable_avatar || d.avatar || '');
    return {
      authorId,
      name: String(d.author_name || fallback.name || cleanName),
      avatar: rawAva
        ? rawAva.replace('{size}', '400').replace(/^http:\/\//i, 'https://')
        : fallback.avatar || '/logo.png',
      songCount: Number(d.song_count || fallback.songCount || 0),
      albumCount: Number(d.album_count || fallback.albumCount || 0),
      mvCount: Number(d.mv_count || fallback.mvCount || 0),
      fansCount: Number(d.fansnums || fallback.fansCount || 0),
      birthday: String(d.birthday || '').slice(0, 10),
      intro: String(d.intro || d.long_intro?.[0]?.content || '').trim(),
    };
  } catch {
    return {
      authorId,
      name: fallback.name || cleanName,
      avatar: fallback.avatar || '/logo.png',
      songCount: fallback.songCount || 0,
      albumCount: fallback.albumCount || 0,
      mvCount: fallback.mvCount || 0,
      fansCount: fallback.fansCount || 0,
      birthday: '',
      intro: '',
    };
  }
}

/**
 * Fetches an artist's hot or latest tracks (/kmr/v1/audio_group/author)
 */
export async function fetchNativeArtistSongs(
  authorId: number,
  sort: 'hot' | 'new' = 'hot',
  page = 1,
  user?: UserProfile | null,
): Promise<Track[]> {
  if (!authorId) return [];
  const isLite = (user?.authPlatform ?? 'lite') === 'lite';
  const device = getConceptDevice();
  const clienttime = Math.floor(Date.now() / 1000);
  const appid = isLite ? KG_LITE_APPID : KG_STD_APPID;
  const clientver = isLite ? KG_LITE_CLIENTVER : KG_STD_CLIENTVER;

  const res = await sendSignedKuGouRequest({
    baseURL: 'https://openapi.kugou.com',
    url: '/kmr/v1/audio_group/author',
    method: 'POST',
    data: {
      appid,
      clientver,
      mid: device.mid,
      clienttime,
      key: signParamsKey(clienttime, isLite),
      author_id: authorId,
      pagesize: 30,
      page,
      sort: sort === 'hot' ? 1 : 2,
      area_code: 'all',
    },
    headers: {
      'x-router': 'openapi.kugou.com',
      'kg-tid': '220',
    },
    encryptType: 'android',
    isLite,
    token: user?.token,
    userid: user?.userid,
  });

  const rawList: any[] = Array.isArray(res?.data) ? res.data : res?.data?.info || [];
  const mapped: Track[] = [];
  for (const item of rawList) {
    const hash = String(item.hash || item.audio_info?.hash || '').toLowerCase();
    if (!hash) continue;
    const rawCover = String(
      item.trans_param?.union_cover || item.sizable_cover || item.album_sizable_cover || '',
    );
    const durRaw = Number(item.timelength || item.duration || 0);
    mapped.push({
      id: hash,
      hash,
      albumId: item.album_id && String(item.album_id) !== '0' ? String(item.album_id) : undefined,
      albumAudioId:
        item.album_audio_id && String(item.album_audio_id) !== '0'
          ? String(item.album_audio_id)
          : undefined,
      title: String(item.audio_name || item.songname || item.name || '未知歌曲')
        .replace(/\.(mp3|flac|ogg|wav|m4a)$/i, '')
        .trim(),
      artist: String(item.author_name || item.singername || '').trim(),
      album: String(item.album_name || '').trim(),
      cover: rawCover
        ? rawCover.replace('{size}', '400').replace(/^http:\/\//i, 'https://')
        : '/logo.png',
      duration: durRaw > 1000 ? Math.round(durRaw / 1000) : durRaw,
      isVip: Number(item.pay_type || (item.privilege === 10 ? 3 : 0)) > 0,
      hasSq: Boolean(item.hash_flac || item.sqhash),
      hasHq: Boolean(item.hash_320 || item['320hash']),
      hasHr: Boolean(item.hash_high),
      source: 'kugou',
    });
  }
  return enrichCloudTracksMetadata(mapped, user, 30);
}

/**
 * Fetches an artist's official albums (/kmr/v1/author/albums)
 */
export async function fetchNativeArtistAlbums(
  authorId: number,
  sort: 'hot' | 'new' = 'new',
  page = 1,
  user?: UserProfile | null,
): Promise<Array<{ albumId: string; name: string; singerName: string; cover: string; publishTime: string }>> {
  if (!authorId) return [];
  const isLite = (user?.authPlatform ?? 'lite') === 'lite';

  const res = await sendSignedKuGouRequest({
    url: '/kmr/v1/author/albums',
    method: 'POST',
    data: {
      author_id: authorId,
      pagesize: 30,
      page,
      sort: sort === 'hot' ? 3 : 1,
      category: 1,
      area_code: 'all',
    },
    headers: {
      'x-router': 'openapi.kugou.com',
      'kg-tid': '36',
    },
    encryptType: 'android',
    isLite,
    token: user?.token,
    userid: user?.userid,
  });

  const rawList: any[] = Array.isArray(res?.data) ? res.data : res?.data?.info || [];
  return rawList.map((al) => {
    const rawCover = String(al.sizable_cover || al.imgurl || '');
    return {
      albumId: String(al.album_id || al.albumid || ''),
      name: String(al.album_name || al.albumname || '未知专辑'),
      singerName: String(al.author_name || al.singername || ''),
      cover: rawCover
        ? rawCover.replace('{size}', '400').replace(/^http:\/\//i, 'https://')
        : '/logo.png',
      publishTime: String(al.publish_date || al.publishtime || '').slice(0, 10),
    };
  });
}
