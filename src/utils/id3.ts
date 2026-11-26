/**
 * Lightweight browser/WebView ID3v2.3 & ID3v2.4 metadata parser for local audio files.
 * Extracts title, artist, album, and embedded APIC cover art without Node fs dependencies.
 */
export interface ParsedAudioMeta {
  title: string;
  artist: string;
  album: string;
  coverUrl: string;
}

function decodeId3Text(bytes: Uint8Array, encoding: number): string {
  try {
    if (encoding === 0) {
      // ISO-8859-1 / GBK fallback
      return new TextDecoder('gbk', { fatal: false }).decode(bytes).replace(/\0/g, '').trim();
    }
    if (encoding === 1) {
      return new TextDecoder('utf-16').decode(bytes).replace(/\0/g, '').trim();
    }
    if (encoding === 2) {
      return new TextDecoder('utf-16be').decode(bytes).replace(/\0/g, '').trim();
    }
    return new TextDecoder('utf-8').decode(bytes).replace(/\0/g, '').trim();
  } catch {
    return new TextDecoder('utf-8').decode(bytes).replace(/\0/g, '').trim();
  }
}

export async function parseLocalAudioMetadata(file: File): Promise<ParsedAudioMeta> {
  const cleanName = file.name.replace(/\.[^.]+$/, '');
  const dashSplit = cleanName.split(/\s*-\s*/);
  const fallbackArtist = dashSplit.length > 1 ? dashSplit[0].trim() : '本地音乐人';
  const fallbackTitle =
    dashSplit.length > 1 ? dashSplit.slice(1).join(' - ').trim() : cleanName.trim();

  const meta: ParsedAudioMeta = {
    title: fallbackTitle || file.name,
    artist: fallbackArtist,
    album: '本地音频库',
    coverUrl: '',
  };

  try {
    // Read up to first 512KB for ID3v2 header & cover art
    const slice = file.slice(0, Math.min(file.size, 512 * 1024));
    const buf = await slice.arrayBuffer();
    const view = new DataView(buf);
    const bytes = new Uint8Array(buf);

    if (
      bytes.length < 10 ||
      bytes[0] !== 0x49 || // 'I'
      bytes[1] !== 0x44 || // 'D'
      bytes[2] !== 0x33 // '3'
    ) {
      return meta;
    }

    const version = bytes[3]; // 3 or 4
    const tagSize =
      ((bytes[6] & 0x7f) << 21) |
      ((bytes[7] & 0x7f) << 14) |
      ((bytes[8] & 0x7f) << 7) |
      (bytes[9] & 0x7f);

    const limit = Math.min(bytes.length, 10 + tagSize);
    let offset = 10;

    while (offset + 10 <= limit) {
      const frameId = String.fromCharCode(
        bytes[offset],
        bytes[offset + 1],
        bytes[offset + 2],
        bytes[offset + 3],
      );
      if (!/^[A-Z0-9]{4}$/.test(frameId)) break;

      const frameSize =
        version === 4
          ? ((bytes[offset + 4] & 0x7f) << 21) |
            ((bytes[offset + 5] & 0x7f) << 14) |
            ((bytes[offset + 6] & 0x7f) << 7) |
            (bytes[offset + 7] & 0x7f)
          : view.getUint32(offset + 4);

      if (frameSize <= 0 || offset + 10 + frameSize > limit) break;

      const frameData = bytes.subarray(offset + 10, offset + 10 + frameSize);
      if (frameId === 'TIT2' && frameData.length > 1) {
        const val = decodeId3Text(frameData.subarray(1), frameData[0]);
        if (val) meta.title = val;
      } else if (frameId === 'TPE1' && frameData.length > 1) {
        const val = decodeId3Text(frameData.subarray(1), frameData[0]);
        if (val) meta.artist = val;
      } else if (frameId === 'TALB' && frameData.length > 1) {
        const val = decodeId3Text(frameData.subarray(1), frameData[0]);
        if (val) meta.album = val;
      } else if (frameId === 'APIC' && frameData.length > 16 && !meta.coverUrl) {
        // Locate JPEG (FF D8 FF) or PNG (89 50 4E 47) start inside APIC frame
        for (let i = 1; i < Math.min(frameData.length - 4, 128); i++) {
          const isJpeg =
            frameData[i] === 0xff && frameData[i + 1] === 0xd8 && frameData[i + 2] === 0xff;
          const isPng =
            frameData[i] === 0x89 &&
            frameData[i + 1] === 0x50 &&
            frameData[i + 2] === 0x4e &&
            frameData[i + 3] === 0x47;
          if (isJpeg || isPng) {
            const imgBlob = new Blob([frameData.subarray(i)], {
              type: isPng ? 'image/png' : 'image/jpeg',
            });
            meta.coverUrl = URL.createObjectURL(imgBlob);
            break;
          }
        }
      }

      offset += 10 + frameSize;
    }
  } catch {
    // Graceful fallback to filename parsing
  }

  return meta;
}
