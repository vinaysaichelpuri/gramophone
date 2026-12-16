/**
 * artworkService.ts
 * Lazily extracts embedded cover art for a song and caches it as an image file,
 * so it can be shown in the UI and in the media notification.
 */
import { getAudioMetadata } from '@missingcore/audio-metadata';
import RNFS from 'react-native-fs';

const ARTWORK_DIR = `${RNFS.CachesDirectoryPath}/artwork`;

/** songId -> file:// uri, or null when the file has no embedded artwork. */
const memoryCache = new Map<string, string | null>();
const inFlight = new Map<string, Promise<string | null>>();

function hashString(value: string): string {
  let hash = 5381;
  for (let i = 0; i < value.length; i++) {
    hash = ((hash << 5) + hash + value.charCodeAt(i)) | 0;
  }
  return (hash >>> 0).toString(36);
}

async function extractArtwork(songId: string, path: string): Promise<string | null> {
  const filePath = `${ARTWORK_DIR}/${hashString(songId)}.img`;
  const fileUri = `file://${filePath}`;

  if (await RNFS.exists(filePath)) {
    return fileUri;
  }

  // Only plain file paths can be read by the metadata parser.
  if (/^(content|https?):\/\//.test(path)) {
    return null;
  }

  const rawPath = path.startsWith('file://') ? path.slice(7) : path;
  const { metadata } = await getAudioMetadata(encodeURI(`file://${rawPath}`), ['artwork'] as const);
  const dataUri = metadata?.artwork;
  if (!dataUri) return null;

  const base64 = dataUri.slice(dataUri.indexOf(',') + 1);
  if (!base64) return null;

  await RNFS.mkdir(ARTWORK_DIR);
  await RNFS.writeFile(filePath, base64, 'base64');
  return fileUri;
}

export function getArtworkUri(songId: string, path: string): Promise<string | null> {
  if (memoryCache.has(songId)) {
    return Promise.resolve(memoryCache.get(songId) ?? null);
  }

  let pending = inFlight.get(songId);
  if (!pending) {
    pending = extractArtwork(songId, path)
      .catch(() => null)
      .then((uri) => {
        memoryCache.set(songId, uri);
        inFlight.delete(songId);
        return uri;
      });
    inFlight.set(songId, pending);
  }
  return pending;
}
