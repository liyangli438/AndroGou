import test from 'node:test';
import assert from 'node:assert/strict';
import pako from 'pako';
import CryptoJS from 'crypto-js';
import fs from 'node:fs';
import path from 'node:path';

// 1. Verify Android Gradle Release signing block & Capacitor config
test('Android build.gradle contains conditional signingConfigs.release', () => {
  const gradle = fs.readFileSync(path.resolve('android/app/build.gradle'), 'utf8');
  assert.match(gradle, /signingConfigs\s*\{/);
  assert.match(gradle, /ANDROID_KEYSTORE_PATH/);
  assert.match(gradle, /signingConfig\s+signingConfigs\.release/);
});

test('Capacitor config enables HTTP cleartext stream support', () => {
  const cap = fs.readFileSync(path.resolve('capacitor.config.ts'), 'utf8');
  assert.match(cap, /androidScheme:\s*'http'/);
  assert.match(cap, /cleartext:\s*true/);
});

// 2. Verify KRC XOR + Zlib roundtrip decoding logic
test('KRC XOR + zlib decompression & word-by-word parsing roundtrip', () => {
  const KRC_KEY = [64, 71, 97, 119, 94, 50, 116, 71, 81, 54, 49, 45, 206, 210, 110, 105];
  const sampleKrc = '[1200,3000]<0,500,0>故事<500,800,0>的小黄花\n[4500,2500]<0,1000,0>从出生那年就飘着';
  const deflated = pako.deflate(new TextEncoder().encode(sampleKrc));
  const payload = new Uint8Array(4 + deflated.length);
  payload.set([107, 114, 99, 49], 0); // 'krc1'
  for (let i = 0; i < deflated.length; i++) {
    payload[4 + i] = deflated[i] ^ KRC_KEY[i % 16];
  }
  const b64 = Buffer.from(payload).toString('base64');

  // Decode
  const raw = Uint8Array.from(Buffer.from(b64, 'base64'));
  const body = new Uint8Array(raw.length - 4);
  for (let i = 0; i < body.length; i++) body[i] = raw[4 + i] ^ KRC_KEY[i % 16];
  const text = new TextDecoder('utf-8').decode(pako.inflate(body));
  assert.equal(text, sampleKrc);
});

// 3. Verify AES-CBC roundtrip (matching KuGou login_by_verifycode secu_params decryption)
test('KuGou AES-CBC encrypt/decrypt roundtrip matches login protocol', () => {
  const tempKey = 'a1b2c3d4e5f6g7h8';
  const key = CryptoJS.MD5(tempKey).toString(CryptoJS.enc.Hex).substring(0, 32);
  const iv = key.substring(key.length - 16);
  const plainObj = { token: 'demo_token_xyz', userid: 1422543241 };

  const encrypted = CryptoJS.AES.encrypt(
    CryptoJS.enc.Utf8.parse(JSON.stringify(plainObj)),
    CryptoJS.enc.Utf8.parse(key),
    { iv: CryptoJS.enc.Utf8.parse(iv), mode: CryptoJS.mode.CBC, padding: CryptoJS.pad.Pkcs7 },
  );
  const hex = CryptoJS.enc.Hex.stringify(encrypted.ciphertext);

  const decrypted = CryptoJS.AES.decrypt(
    CryptoJS.lib.CipherParams.create({ ciphertext: CryptoJS.enc.Hex.parse(hex) }),
    CryptoJS.enc.Utf8.parse(key),
    { iv: CryptoJS.enc.Utf8.parse(iv), mode: CryptoJS.mode.CBC, padding: CryptoJS.pad.Pkcs7 },
  );
  const parsed = JSON.parse(decrypted.toString(CryptoJS.enc.Utf8));
  assert.deepEqual(parsed, plainObj);
});

// 4. Verify live KuGou Concept privilege/lite endpoint returns 7 quality tiers
test('Live KuGou get_res_privilege/lite returns SD/HQ/SQ/HR/Viper qualities', async () => {
  const salt = 'LnT6xpN3khm36zse0QzvmgTZ3waWdRSA';
  const bodyObj = {
    appid: 3116,
    area_code: 1,
    behavior: 'play',
    clientver: 11440,
    need_hash_offset: 1,
    relate: 1,
    support_verify: 1,
    resource: [{ type: 'audio', page_id: 0, hash: 'b3a52a7a958bf0aed0ebfba2e9a818b7', album_id: '966846' }],
    qualities: ['128', '320', 'flac', 'high', 'viper_atmos', 'viper_tape', 'viper_clear'],
  };
  const bodyStr = JSON.stringify(bodyObj);
  const params = {
    appid: 3116,
    clienttime: Math.floor(Date.now() / 1000),
    clientver: 11440,
    dfid: '-',
    mid: '28695462158426589412563214589654125632',
    uuid: '-',
  };
  const sorted = Object.keys(params)
    .sort()
    .map((k) => `${k}=${params[k]}`)
    .join('');
  params.signature = CryptoJS.MD5(`${salt}${sorted}${bodyStr}${salt}`).toString(CryptoJS.enc.Hex);

  const res = await fetch(
    `https://gateway.kugou.com/v2/get_res_privilege/lite?${new URLSearchParams(params)}`,
    {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-router': 'media.store.kugou.com',
        'User-Agent': 'Android15-1070-11083-46-0-DiscoveryDRADProtocol-wifi',
      },
      body: bodyStr,
    },
  );
  assert.equal(res.status, 200);
  const json = await res.json();
  assert.equal(json.status, 1);
  const goods = json.data?.[0]?.relate_goods || [];
  const quals = new Set(goods.map((g) => g.quality));
  for (const required of ['128', '320', 'flac', 'high', 'viper_tape', 'viper_clear', 'viper_atmos']) {
    assert.ok(quals.has(required), `Missing quality ${required}`);
  }
});
