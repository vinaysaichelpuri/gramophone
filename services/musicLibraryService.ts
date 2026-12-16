import { Song } from '@/types/song';
import { titleFromFilePath } from '@/utils/formatters';
import { isAudioFile, sortSongsByTitle } from '@/utils/music';
import { isExpoGoRuntime } from '@/utils/runtime';
import { getAudioMetadata } from '@missingcore/audio-metadata';

const MAX_SCAN_DEPTH = 6;
type ReactNativeFsModule = {
  [key: string]: any;
};
type ReadDirEntry = {
  isDirectory: () => boolean;
  isFile: () => boolean;
  path: string;
};

let cachedRNFSModule: ReactNativeFsModule | null | undefined;
let songCache: Song[] | null = null;
let scanInFlight: Promise<Song[]> | null = null;
/** Bumped on every scan so a stale metadata pass stops instead of writing into the new list. */
let scanGeneration = 0;
/** Songs whose tags were already read (keyed by id), kept across rescans. */
const metadataById = new Map<string, Partial<Song>>();

// --- Subscriptions ---
const libraryListeners = new Set<(songs: Song[]) => void>();

export function subscribeToLibraryUpdates(fn: (songs: Song[]) => void): () => void {
  libraryListeners.add(fn);
  return () => {
    libraryListeners.delete(fn);
  };
}

function publish(songs: Song[]) {
  songCache = sortSongsByTitle(songs);
  const snapshot = songCache;
  libraryListeners.forEach((fn) => fn(snapshot));
}

function withKnownMetadata(song: Song): Song {
  const known = metadataById.get(song.id);
  return known ? { ...song, ...known } : song;
}

async function extractMetadataForSongs(generation: number) {
  const wantedTags = ['artist', 'album', 'albumArtist', 'name', 'year'] as const;
  let pendingUpdates = 0;

  const isStale = () => generation !== scanGeneration || !songCache;

  for (const original of [...(songCache ?? [])]) {
    if (isStale()) return;
    if (metadataById.has(original.id)) continue;

    let found: Partial<Song> = {};
    try {
      // Encode special characters (spaces, brackets, etc.) so metadata reads
      // don't fail on valid filesystem paths.
      const { metadata: meta } = await getAudioMetadata(encodeURI(`file://${original.path}`), wantedTags);
      const bestArtist = meta?.artist ?? meta?.albumArtist;
      if (bestArtist?.trim()) found.artist = bestArtist.trim();
      if (meta?.album?.trim()) found.album = meta.album.trim();
      if (meta?.name?.trim()) found.title = meta.name.trim();
      if (meta?.year) found.year = String(meta.year);
    } catch {
      found = {};
    }

    // Remember the result (even when empty) so the file isn't re-read on every scan.
    metadataById.set(original.id, found);
    if (Object.keys(found).length === 0 || isStale()) continue;

    songCache = songCache!.map((song) => (song.id === original.id ? { ...song, ...found } : song));
    pendingUpdates++;
    if (pendingUpdates >= 10) {
      publish(songCache);
      pendingUpdates = 0;
    }
  }

  if (pendingUpdates > 0 && !isStale()) {
    publish(songCache!);
  }
}

function getRNFSModule(): ReactNativeFsModule | null {
  if (cachedRNFSModule !== undefined) {
    return cachedRNFSModule;
  }

  if (isExpoGoRuntime()) {
    cachedRNFSModule = null;
    return cachedRNFSModule;
  }

  try {
    const moduleValue = require('react-native-fs') as ReactNativeFsModule & {
      default?: ReactNativeFsModule;
    };
    cachedRNFSModule = Object.assign(moduleValue.default ?? {}, moduleValue);
  } catch {
    cachedRNFSModule = null;
  }

  return cachedRNFSModule;
}

export function isMusicLibraryModuleAvailable(): boolean {
  return getRNFSModule() !== null;
}

function normalizePath(filePath: string): string {
  return filePath.startsWith('file://') ? filePath.slice(7) : filePath;
}

function toSong(filePath: string): Song {
  return {
    id: normalizePath(filePath),
    title: titleFromFilePath(filePath),
    artist: 'Unknown Artist',
    duration: undefined,
    path: normalizePath(filePath),
  };
}

async function scanDirectory(
  rnfs: ReactNativeFsModule,
  directoryPath: string,
  depth: number,
  collector: Set<string>
) {
  if (depth > MAX_SCAN_DEPTH) {
    return;
  }

  let entries: ReadDirEntry[] = [];

  try {
    entries = await rnfs.readDir(directoryPath);
  } catch {
    return;
  }

  for (const entry of entries) {
    if (entry.isDirectory()) {
      await scanDirectory(rnfs, entry.path, depth + 1, collector);
      continue;
    }

    if (entry.isFile() && isAudioFile(entry.path)) {
      collector.add(normalizePath(entry.path));
    }
  }
}

export async function getLocalSongs(forceRefresh = false): Promise<Song[]> {
  if (songCache && !forceRefresh) {
    return songCache;
  }
  if (scanInFlight) {
    return scanInFlight;
  }

  scanInFlight = scanLibrary().finally(() => {
    scanInFlight = null;
  });
  return scanInFlight;
}

async function scanLibrary(): Promise<Song[]> {
  const rnfs = getRNFSModule();
  if (!rnfs) {
    throw new Error(
      'Filesystem module is unavailable. Use a native development build (expo run:android), not Expo Go.'
    );
  }

  const scanRoots = Array.from(
    new Set(
      [
        rnfs.ExternalStorageDirectoryPath && `${rnfs.ExternalStorageDirectoryPath}/Music`,
        rnfs.ExternalStorageDirectoryPath && `${rnfs.ExternalStorageDirectoryPath}/Download`,
        rnfs.DownloadDirectoryPath,
      ].filter((root): root is string => typeof root === 'string' && root.length > 0)
    )
  );

  const existingRoots: string[] = [];
  for (const rootPath of scanRoots) {
    try {
      const normalizedRoot = normalizePath(rootPath);
      if ((await rnfs.exists(normalizedRoot)) && !existingRoots.includes(normalizedRoot)) {
        existingRoots.push(normalizedRoot);
      }
    } catch {
      // Ignore inaccessible paths
    }
  }

  const discoveredFiles = new Set<string>();
  for (const rootPath of existingRoots) {
    await scanDirectory(rnfs, rootPath, 0, discoveredFiles);
  }

  const songs = Array.from(discoveredFiles, (file) => withKnownMetadata(toSong(file)));

  scanGeneration++;
  publish(songs);

  // Read tags in the background for files we haven't seen yet.
  void extractMetadataForSongs(scanGeneration);

  return songCache!;
}
