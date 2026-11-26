import pako from 'pako';
import type { LyricLine, LyricWord } from '@/types/music';

const KRC_XOR_KEY = [64, 71, 97, 119, 94, 50, 116, 71, 81, 54, 49, 45, 206, 210, 110, 105];

function base64ToUint8Array(b64: string): Uint8Array {
  const clean = b64.replace(/\s+/g, '');
  const binary = atob(clean);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function decodeBase64Utf8(b64: string): string {
  try {
    return new TextDecoder('utf-8').decode(base64ToUint8Array(b64));
  } catch {
    return '';
  }
}

/**
 * Decodes KuGou KRC encrypted base64 payload (header 'krc1' + 16-byte XOR + zlib inflate)
 */
export function decodeKrcBase64(base64Content: string): string {
  try {
    const raw = base64ToUint8Array(base64Content);
    // Check 'krc1' magic bytes (107, 114, 99, 49)
    if (raw.length > 4 && raw[0] === 107 && raw[1] === 114 && raw[2] === 99 && raw[3] === 49) {
      const payload = new Uint8Array(raw.length - 4);
      for (let i = 0; i < payload.length; i++) {
        payload[i] = raw[i + 4] ^ KRC_XOR_KEY[i % 16];
      }
      const inflated = pako.inflate(payload);
      return new TextDecoder('utf-8').decode(inflated);
    }
    // Otherwise plain UTF-8 base64 LRC
    return new TextDecoder('utf-8').decode(raw);
  } catch {
    return decodeBase64Utf8(base64Content);
  }
}

/**
 * Parses KRC word-by-word lyric content (including embedded [language:base64] translations)
 */
export function parseKrc(krcText: string): LyricLine[] {
  const lines: LyricLine[] = [];
  let translations: string[][] = [];

  const langMatch = krcText.match(/\[language:([^\]]+)\]/);
  if (langMatch?.[1]) {
    try {
      const langJson = JSON.parse(decodeBase64Utf8(langMatch[1]));
      const transItem = langJson?.content?.find((c: { type?: number }) => c.type === 1);
      if (Array.isArray(transItem?.lyricContent)) {
        translations = transItem.lyricContent;
      }
    } catch {
      // ignore invalid translation block
    }
  }

  const rawLines = krcText.split(/\r?\n/);
  let lyricLineIdx = 0;

  for (const rawLine of rawLines) {
    const lineMatch = rawLine.match(/^\[(\d+),(\d+)\](.*)$/);
    if (!lineMatch) continue;

    const timeMs = Number(lineMatch[1]);
    const durationMs = Number(lineMatch[2]);
    const body = lineMatch[3];

    const words: LyricWord[] = [];
    const wordRegex = /<(\d+),(\d+),\d+>([^<]*)/g;
    let m: RegExpExecArray | null;
    let plainText = '';

    while ((m = wordRegex.exec(body)) !== null) {
      const offsetMs = Number(m[1]);
      const wordDur = Number(m[2]);
      const wordText = m[3];
      plainText += wordText;
      words.push({
        text: wordText,
        startMs: timeMs + offsetMs,
        durationMs: Math.max(wordDur, 40),
      });
    }

    if (!plainText.trim()) {
      plainText = body.replace(/<[^>]+>/g, '').trim();
    }

    const transArr = translations[lyricLineIdx];
    const translation = Array.isArray(transArr) ? transArr.join('').trim() : undefined;
    lyricLineIdx++;

    if (plainText) {
      lines.push({
        timeMs,
        durationMs: Math.max(durationMs, 500),
        text: plainText,
        translation: translation && translation !== '//' ? translation : undefined,
        words: words.length > 0 ? words : undefined,
      });
    }
  }

  return lines.sort((a, b) => a.timeMs - b.timeMs);
}

/**
 * Parses standard LRC lyrics ([mm:ss.xx] text)
 */
export function parseLrc(lrcText: string): LyricLine[] {
  const rawLines = lrcText.split(/\r?\n/);
  const tempMap = new Map<number, string[]>();

  for (const raw of rawLines) {
    const timeTags = [...raw.matchAll(/\[(\d{1,3}):(\d{2})(?:\.(\d{1,3}))?\]/g)];
    if (timeTags.length === 0) continue;
    const content = raw.replace(/\[[^\]]+\]/g, '').trim();
    if (!content) continue;

    for (const tag of timeTags) {
      const min = Number(tag[1]);
      const sec = Number(tag[2]);
      const fracRaw = tag[3] || '0';
      const ms =
        fracRaw.length === 1
          ? Number(fracRaw) * 100
          : fracRaw.length === 2
            ? Number(fracRaw) * 10
            : Number(fracRaw);
      const totalMs = min * 60_000 + sec * 1000 + ms;
      const existing = tempMap.get(totalMs) || [];
      existing.push(content);
      tempMap.set(totalMs, existing);
    }
  }

  const sortedTimes = [...tempMap.keys()].sort((a, b) => a - b);
  const result: LyricLine[] = [];

  for (let i = 0; i < sortedTimes.length; i++) {
    const t = sortedTimes[i];
    const nextT = sortedTimes[i + 1] ?? t + 4000;
    const parts = tempMap.get(t)!;
    result.push({
      timeMs: t,
      durationMs: Math.max(nextT - t, 500),
      text: parts[0],
      translation: parts.length > 1 ? parts.slice(1).join(' / ') : undefined,
    });
  }

  return result;
}

/**
 * Unified entry point for KRC or LRC text/base64
 */
export function parseAnyLyrics(input: string, isBase64 = false): LyricLine[] {
  if (!input) return [];
  const decoded = isBase64 ? decodeKrcBase64(input) : input;
  if (/^\[\d+,\d+\]/m.test(decoded)) {
    const krcLines = parseKrc(decoded);
    if (krcLines.length > 0) return krcLines;
  }
  return parseLrc(decoded);
}
