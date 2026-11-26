import { Capacitor } from '@capacitor/core';
import { Directory, Encoding, Filesystem } from '@capacitor/filesystem';
import { getTrackLyrics, resolveTrackPlayUrl } from '@/services/kugouApi';
import type { LyricLine, SoundQuality, Track } from '@/types/music';

export interface DownloadFormatChoice {
  id: string;
  label: string;
  sublabel: string;
  badge: string;
  quality: SoundQuality;
  preferMp3: boolean;
  defaultExt: 'mp3' | 'ogg' | 'flac';
}

export const DOWNLOAD_FORMATS: DownloadFormatChoice[] = [
  {
    id: 'mp3_320',
    label: '高品质 MP3',
    sublabel: '320kbps · 手机/车机/电脑全兼容（推荐）',
    badge: 'MP3 320k',
    quality: '320',
    preferMp3: true,
    defaultExt: 'mp3',
  },
  {
    id: 'mp3_128',
    label: '标准 MP3',
    sublabel: '128kbps · 体积小巧，节省流量与空间',
    badge: 'MP3 128k',
    quality: '128',
    preferMp3: true,
    defaultExt: 'mp3',
  },
  {
    id: 'ogg_320',
    label: '概念版 OGG',
    sublabel: '320kbps OGG · 概念版高压缩比原声流',
    badge: 'OGG 320k',
    quality: '320',
    preferMp3: false,
    defaultExt: 'ogg',
  },
  {
    id: 'flac_sq',
    label: '无损 FLAC',
    sublabel: '16-bit CD 级无损音质（需概念 VIP）',
    badge: 'FLAC SQ',
    quality: 'flac',
    preferMp3: false,
    defaultExt: 'flac',
  },
  {
    id: 'flac_hr',
    label: 'Hi-Res FLAC',
    sublabel: '24-bit 母带级高解析无损（需概念 VIP）',
    badge: 'FLAC HR',
    quality: 'high',
    preferMp3: false,
    defaultExt: 'flac',
  },
];

export interface DownloadResult {
  filename: string;
  savedPath: string;
  nativeUri?: string;
  blob?: Blob;
  totalBytes: number;
}

export function sanitizeFilename(name: string): string {
  return name.replace(/[\\/:*?"<>|]/g, '_').replace(/\s+/g, ' ').trim();
}

function detectExtension(url: string, contentType: string, fallback: string): string {
  const pathPart = url.split('?')[0].toLowerCase();
  const match = pathPart.match(/\.(mp3|flac|ogg|m4a|wav|aac)$/);
  if (match?.[1]) return match[1];
  if (contentType.includes('flac')) return 'flac';
  if (contentType.includes('ogg')) return 'ogg';
  if (contentType.includes('mpeg') || contentType.includes('mp3')) return 'mp3';
  return fallback;
}

function formatLrcFile(lines: LyricLine[], track: Track): string {
  const header = `[ti:${track.title}]\n[ar:${track.artist}]\n[al:${track.album || ''}]\n[by:EchoMusic Android]\n\n`;
  const body = lines
    .map((line) => {
      const totalSec = Math.max(0, line.timeMs / 1000);
      const min = Math.floor(totalSec / 60);
      const sec = Math.floor(totalSec % 60);
      const cs = Math.floor((totalSec * 100) % 100);
      const ts = `[${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}.${String(cs).padStart(2, '0')}]`;
      return line.translation ? `${ts}${line.text}\n${ts}${line.translation}` : `${ts}${line.text}`;
    })
    .join('\n');
  return header + body;
}

export function triggerBrowserBlobDownload(blob: Blob, filename: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
}

export async function downloadTrackWithFormat(
  track: Track,
  format: DownloadFormatChoice,
  options: {
    includeLyrics?: boolean;
    onProgress?: (percent: number, stage: string, receivedBytes?: number, totalBytes?: number) => void;
  } = {},
): Promise<DownloadResult> {
  options.onProgress?.(5, '正在解析目标格式音源...', 0, 0);

  const resolved = await resolveTrackPlayUrl(track, format.quality, true, format.preferMp3);
  if (!resolved.urls || resolved.urls.length === 0) {
    throw new Error('未能获取到可下载的音频流地址');
  }

  const rawUrl = resolved.urls.find((u) => !u.startsWith('/__kg_proxy__')) || resolved.urls[0];
  const fetchUrl = Capacitor.isNativePlatform()
    ? rawUrl
    : resolved.urls.find((u) => u.startsWith('/__kg_proxy__')) ||
      `/__kg_proxy__?url=${encodeURIComponent(rawUrl)}`;

  options.onProgress?.(10, '正在连接高速音频节点...', 0, 0);

  const baseName = sanitizeFilename(`${track.artist} - ${track.title}`);

  if (Capacitor.isNativePlatform()) {
    const ext = detectExtension(rawUrl, '', format.defaultExt);
    const filename = `${baseName}.${ext}`;
    const relPath = `EchoMusic/${filename}`;

    await Filesystem.mkdir({
      path: 'EchoMusic',
      directory: Directory.Documents,
      recursive: true,
    }).catch(() => {});

    let lastTotal = 0;
    let listenerHandle: { remove: () => Promise<void> } | null = null;
    try {
      listenerHandle = await Filesystem.addListener('progress', (p) => {
        if (p.url !== rawUrl) return;
        const total = p.contentLength || 0;
        const loaded = p.bytes || 0;
        lastTotal = Math.max(lastTotal, total || loaded);
        if (total > 0) {
          const pct = Math.min(92, Math.round(12 + (loaded / total) * 80));
          options.onProgress?.(
            pct,
            `正在下载 ${(loaded / 1024 / 1024).toFixed(1)}M / ${(total / 1024 / 1024).toFixed(1)}M`,
            loaded,
            total,
          );
        } else {
          options.onProgress?.(
            45,
            `正在下载 ${(loaded / 1024 / 1024).toFixed(1)}M...`,
            loaded,
            0,
          );
        }
      });
    } catch {
      // ignore if progress listener unsupported
    }

    try {
      options.onProgress?.(15, '正在后台写入 Documents/EchoMusic/ ...', 0, 0);
      await Filesystem.downloadFile({
        url: rawUrl,
        path: relPath,
        directory: Directory.Documents,
        progress: true,
      });
    } finally {
      if (listenerHandle) {
        await listenerHandle.remove().catch(() => {});
      }
    }

    let nativeUri = '';
    try {
      const uriRes = await Filesystem.getUri({
        path: relPath,
        directory: Directory.Documents,
      });
      nativeUri = uriRes.uri || '';
    } catch {
      // ignore
    }

    if (options.includeLyrics) {
      options.onProgress?.(95, '正在保存同步歌词 .lrc ...', lastTotal, lastTotal);
      try {
        const lines = await getTrackLyrics(track);
        if (lines.length > 0) {
          await Filesystem.writeFile({
            path: `EchoMusic/${baseName}.lrc`,
            data: formatLrcFile(lines, track),
            directory: Directory.Documents,
            encoding: Encoding.UTF8,
          });
        }
      } catch {
        // ignore lyric save error
      }
    }

    options.onProgress?.(100, '下载完成', lastTotal, lastTotal);
    return {
      filename,
      savedPath: `内部存储/Documents/${relPath}`,
      nativeUri,
      totalBytes: lastTotal,
    };
  }

  // Web Browser streaming download with real progress reporting
  const res = await fetch(fetchUrl);
  if (!res.ok) {
    throw new Error(`下载失败 (HTTP ${res.status})`);
  }

  const contentType = res.headers.get('content-type') || '';
  const totalBytes = Number(res.headers.get('content-length') || 0);
  const ext = detectExtension(rawUrl, contentType, format.defaultExt);
  const filename = `${baseName}.${ext}`;

  let blob: Blob;
  let received = 0;
  if (res.body) {
    const reader = res.body.getReader();
    const chunks: Uint8Array[] = [];

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      if (value) {
        chunks.push(value);
        received += value.length;
        if (totalBytes > 0) {
          const pct = Math.min(95, Math.round(12 + (received / totalBytes) * 83));
          options.onProgress?.(
            pct,
            `正在下载 ${(received / 1024 / 1024).toFixed(1)}M / ${(totalBytes / 1024 / 1024).toFixed(1)}M`,
            received,
            totalBytes,
          );
        } else {
          options.onProgress?.(
            55,
            `已接收 ${(received / 1024 / 1024).toFixed(1)}M...`,
            received,
            0,
          );
        }
      }
    }
    blob = new Blob(chunks as BlobPart[], { type: contentType || 'application/octet-stream' });
  } else {
    blob = await res.blob();
    received = blob.size;
  }

  triggerBrowserBlobDownload(blob, filename);

  if (options.includeLyrics) {
    options.onProgress?.(98, '正在导出 .lrc 歌词...', received, totalBytes || received);
    try {
      const lines = await getTrackLyrics(track);
      if (lines.length > 0) {
        const lrcBlob = new Blob([formatLrcFile(lines, track)], {
          type: 'text/plain;charset=utf-8',
        });
        triggerBrowserBlobDownload(lrcBlob, `${baseName}.lrc`);
      }
    } catch {
      // ignore
    }
  }

  const finalBytes = totalBytes || received || blob.size;
  options.onProgress?.(100, '下载完成', finalBytes, finalBytes);
  return {
    filename,
    savedPath: `浏览器下载目录/${filename}`,
    blob,
    totalBytes: finalBytes,
  };
}
