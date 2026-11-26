import CryptoJS from 'crypto-js';
import { md5 } from '@/utils/md5';

/**
 * KuGou Concept Edition (Lite) & Standard Constants (ported from MakcRe/KuGouMusicApi)
 */
export const KG_LITE_APPID = 3116;
export const KG_LITE_CLIENTVER = 11440;
export const KG_STD_APPID = 1005;
export const KG_STD_CLIENTVER = 20489;
export const KG_SRC_APPID = 2919;

const LITE_SIGN_SALT = 'LnT6xpN3khm36zse0QzvmgTZ3waWdRSA';
const STD_SIGN_SALT = 'OIlwieks28dk2k092lksi2UIkp';
const WEB_SIGN_SALT = 'NVPh5oo715z5DIWAeQlhMDsWXXQV4hwt';
const LITE_SIGNKEY_SALT = '185672dd44712f60bb1736df5a377e82';
const STD_SIGNKEY_SALT = '57ae12eb6890223e355ccfcb74edf70d';

// Pre-extracted 1024-bit RSA Public Key Modulus (n) & Exponent (e = 65537)
const RSA_LITE_N = BigInt(
  '0xc40a2d0da76511f3bb1cc2bbd3afbd8bea83b4d6b05b6c13eb8920c53f1af7679b32ba0d0edb843240ef1b836efed3ee240734c14c1399fd6594d16af22f52525d14d72e0155c6dcc8638d4f7bb94f3a0b1f4c29f991972f2a160a25eb0a9e724336be7f69bbd319ffab1c6dd8470b021dc434f3faba89f4a2a01b33bdbdd08b',
);
const RSA_STD_N = BigInt(
  '0xc8006ed03842d2628209bd314984ca5ed6cfe06e30c95f9d4704d9c49791d7a935ba950ecb0bc8ebf5f5994f0bac927a7eb151b3c1de343303fa539c83136eccfd7d7e511e2dbce18eaa9f784c9b50d443e75865979e0a5e216e46c684066a8d6b998580bbaa22d73f5790286bb14742e83244e44db6d707ffe162c5c7002d45',
);
const RSA_E = 65537n;
const RSA_KEY_BYTES = 128;

export interface VirtualConceptDevice {
  guid: string;
  mid: string;
  dfid: string;
  dev: string;
  mac: string;
}

const DEVICE_STORAGE_KEY = 'echo_kg_concept_device_v1';

export function randomAlphaNum(len = 16): string {
  const chars = '1234567890ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  let out = '';
  for (let i = 0; i < len; i++) {
    out += chars[Math.floor(Math.random() * chars.length)];
  }
  return out;
}

function generateUuidV4(): string {
  const seg = () => (((1 + Math.random()) * 0x10000) | 0).toString(16).substring(1);
  return `${seg()}${seg()}-${seg()}-4${seg().slice(1)}-a${seg().slice(1)}-${seg()}${seg()}${seg()}`;
}

export function calculateMidFromGuid(guid: string): string {
  const hex = md5(guid);
  return BigInt(`0x${hex}`).toString(10);
}

/**
 * Loads or initializes a persistent virtual Android Concept Edition device identity
 */
export function getConceptDevice(): VirtualConceptDevice {
  try {
    const raw = localStorage.getItem(DEVICE_STORAGE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw) as VirtualConceptDevice;
      if (parsed.guid && parsed.mid && parsed.dev) return parsed;
    }
  } catch {
    // ignore
  }

  const guid = generateUuidV4();
  const device: VirtualConceptDevice = {
    guid,
    mid: calculateMidFromGuid(guid),
    dfid: randomAlphaNum(24).toLowerCase(),
    dev: randomAlphaNum(10),
    mac: '02:00:00:00:00:00',
  };

  try {
    localStorage.setItem(DEVICE_STORAGE_KEY, JSON.stringify(device));
  } catch {
    // ignore
  }
  return device;
}

export function updateConceptDeviceDfid(dfid: string) {
  if (!dfid || dfid === '-') return;
  const dev = getConceptDevice();
  dev.dfid = dfid;
  try {
    localStorage.setItem(DEVICE_STORAGE_KEY, JSON.stringify(dev));
  } catch {
    // ignore
  }
}

/**
 * Fast BigInt modular exponentiation: (base ^ exp) % mod
 */
function modPow(base: bigint, exp: bigint, mod: bigint): bigint {
  let result = 1n;
  let b = base % mod;
  let e = exp;
  while (e > 0n) {
    if (e & 1n) {
      result = (result * b) % mod;
    }
    e >>= 1n;
    b = (b * b) % mod;
  }
  return result;
}

function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Raw zero-padded RSA encryption (port of KuGouMusicApi cryptoRSAEncrypt)
 */
export function kgRsaEncryptRaw(payload: string | Record<string, unknown>, isLite = true): string {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const rawBytes = new TextEncoder().encode(text);
  if (rawBytes.length > RSA_KEY_BYTES) {
    throw new Error('RSA payload exceeds 128 bytes');
  }
  const padded = new Uint8Array(RSA_KEY_BYTES);
  padded.set(rawBytes, 0); // trailing zero-padded just like util/crypto.js!
  const msgInt = BigInt(`0x${bytesToHex(padded)}`);
  const encrypted = modPow(msgInt, RSA_E, isLite ? RSA_LITE_N : RSA_STD_N);
  return encrypted.toString(16).padStart(RSA_KEY_BYTES * 2, '0');
}

/**
 * PKCS#1 v1.5 RSA encryption (port of KuGouMusicApi rsaEncrypt2)
 */
export function kgRsaEncryptPkcs1(payload: string | Record<string, unknown>, isLite = true): string {
  const text = typeof payload === 'string' ? payload : JSON.stringify(payload);
  const rawBytes = new TextEncoder().encode(text);
  if (rawBytes.length > RSA_KEY_BYTES - 11) {
    throw new Error('PKCS1 payload too long');
  }
  const padLen = RSA_KEY_BYTES - 3 - rawBytes.length;
  const block = new Uint8Array(RSA_KEY_BYTES);
  block[0] = 0x00;
  block[1] = 0x02;
  for (let i = 0; i < padLen; i++) {
    block[2 + i] = Math.floor(Math.random() * 254) + 1; // non-zero random byte
  }
  block[2 + padLen] = 0x00;
  block.set(rawBytes, 3 + padLen);

  const msgInt = BigInt(`0x${bytesToHex(block)}`);
  const encrypted = modPow(msgInt, RSA_E, isLite ? RSA_LITE_N : RSA_STD_N);
  return encrypted.toString(16).padStart(RSA_KEY_BYTES * 2, '0');
}

/**
 * AES-CBC Encrypt (port of KuGouMusicApi cryptoAesEncrypt)
 */
export function kgAesEncrypt(
  data: string | Record<string, unknown>,
  opt?: { key?: string; iv?: string },
): { str: string; key: string } | string {
  const plain = typeof data === 'string' ? data : JSON.stringify(data);
  let key: string;
  let iv: string;
  let tempKey = '';

  if (opt?.key && opt?.iv) {
    key = opt.key;
    iv = opt.iv;
  } else {
    tempKey = opt?.key || randomAlphaNum(16).toLowerCase();
    key = md5(tempKey).substring(0, 32);
    iv = key.substring(key.length - 16);
  }

  const encrypted = CryptoJS.AES.encrypt(
    CryptoJS.enc.Utf8.parse(plain),
    CryptoJS.enc.Utf8.parse(key),
    {
      iv: CryptoJS.enc.Utf8.parse(iv),
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7,
    },
  );
  const hex = CryptoJS.enc.Hex.stringify(encrypted.ciphertext);
  if (opt?.key && opt?.iv) return hex;
  return { str: hex, key: tempKey };
}

/**
 * AES-CBC Decrypt (port of KuGouMusicApi cryptoAesDecrypt)
 */
export function kgAesDecrypt(cipherHex: string, rawKey: string, rawIv?: string): any {
  const key = rawIv ? rawKey : md5(rawKey).substring(0, 32);
  const iv = rawIv || key.substring(key.length - 16);
  const cipherParams = CryptoJS.lib.CipherParams.create({
    ciphertext: CryptoJS.enc.Hex.parse(cipherHex),
  });
  const decrypted = CryptoJS.AES.decrypt(cipherParams, CryptoJS.enc.Utf8.parse(key), {
    iv: CryptoJS.enc.Utf8.parse(iv),
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7,
  });
  const text = decrypted.toString(CryptoJS.enc.Utf8);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * Playlist / Device Registration AES-CBC Base64 Encrypt & Decrypt
 */
export function kgPlaylistAesEncrypt(data: Record<string, unknown>): { key: string; str: string } {
  const plain = JSON.stringify(data);
  const key = randomAlphaNum(6).toLowerCase();
  const encKey = md5(key).substring(0, 16);
  const iv = md5(key).substring(16, 32);
  const encrypted = CryptoJS.AES.encrypt(
    CryptoJS.enc.Utf8.parse(plain),
    CryptoJS.enc.Utf8.parse(encKey),
    {
      iv: CryptoJS.enc.Utf8.parse(iv),
      mode: CryptoJS.mode.CBC,
      padding: CryptoJS.pad.Pkcs7,
    },
  );
  return {
    key,
    str: CryptoJS.enc.Base64.stringify(encrypted.ciphertext),
  };
}

export function kgPlaylistAesDecrypt(base64Str: string, key: string): any {
  const encKey = md5(key).substring(0, 16);
  const iv = md5(key).substring(16, 32);
  const cipherParams = CryptoJS.lib.CipherParams.create({
    ciphertext: CryptoJS.enc.Base64.parse(base64Str),
  });
  const decrypted = CryptoJS.AES.decrypt(cipherParams, CryptoJS.enc.Utf8.parse(encKey), {
    iv: CryptoJS.enc.Utf8.parse(iv),
    mode: CryptoJS.mode.CBC,
    padding: CryptoJS.pad.Pkcs7,
  });
  const text = decrypted.toString(CryptoJS.enc.Utf8);
  try {
    return JSON.parse(text);
  } catch {
    return text;
  }
}

/**
 * Signature Helpers (Web, Android Lite/Standard, SignKey, SignParamsKey)
 */
export function signatureWebParams(params: Record<string, any>, bodyStr = ''): string {
  const sorted = Object.keys(params)
    .map((k) => `${k}=${params[k]}`)
    .sort()
    .join('');
  return md5(`${WEB_SIGN_SALT}${sorted}${bodyStr}${WEB_SIGN_SALT}`);
}

export function signatureAndroidParams(
  params: Record<string, any>,
  bodyStr = '',
  isLite = true,
): string {
  const salt = isLite ? LITE_SIGN_SALT : STD_SIGN_SALT;
  const sorted = Object.keys(params)
    .sort()
    .map((k) => `${k}=${typeof params[k] === 'object' ? JSON.stringify(params[k]) : params[k]}`)
    .join('');
  return md5(`${salt}${sorted}${bodyStr}${salt}`);
}

export function signKey(
  hash: string,
  mid: string,
  userid: string | number = 0,
  isLite = true,
): string {
  const salt = isLite ? LITE_SIGNKEY_SALT : STD_SIGNKEY_SALT;
  const appid = isLite ? KG_LITE_APPID : KG_STD_APPID;
  return md5(`${hash}${salt}${appid}${mid}${userid || 0}`);
}

export function signParamsKey(data: string | number, isLite = true): string {
  const salt = isLite ? LITE_SIGN_SALT : STD_SIGN_SALT;
  const appid = isLite ? KG_LITE_APPID : KG_STD_APPID;
  const clientver = isLite ? KG_LITE_CLIENTVER : KG_STD_CLIENTVER;
  return md5(`${appid}${salt}${clientver}${data}`);
}
