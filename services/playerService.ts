/**
 * playerService.ts
 * Thin wrapper around react-native-track-player.
 *
 * Playback runs inside a native foreground service with an Android media
 * session. That gives us:
 *  - auto-advance to the next song while the app is in the background
 *  - a media notification / lock-screen player
 *  - headset & Bluetooth media buttons
 */
import TrackPlayer, {
  AppKilledPlaybackBehavior,
  Capability,
  RepeatMode as TPRepeatMode,
  State,
  Track,
} from 'react-native-track-player';

import { Song } from '@/types/song';
import { isExpoGoRuntime } from '@/utils/runtime';

export function arePlaybackModulesAvailable(): boolean {
  return !isExpoGoRuntime();
}

export type RepeatMode = 'off' | 'all' | 'one';

let setupPromise: Promise<void> | null = null;
let repeatMode: RepeatMode = 'off';
let isShuffleEnabled = false;
/** The un-shuffled order of the current queue, used to restore order when shuffle is turned off. */
let originalOrder: Song[] = [];

// ─── UI subscriptions (repeat / shuffle / queue edits) ────────────────────────

const listeners = new Set<() => void>();

export function subscribePlayerState(fn: () => void): () => void {
  listeners.add(fn);
  return () => {
    listeners.delete(fn);
  };
}

function notify() {
  listeners.forEach((fn) => fn());
}

// ─── Track <-> Song conversion ────────────────────────────────────────────────

/** Build a URI the native player can open, escaping characters like `#`, `?`, `%` and spaces. */
export function toPlayableUrl(path: string): string {
  if (/^(content|https?):\/\//.test(path)) {
    return path;
  }
  const rawPath = path.startsWith('file://') ? path.slice(7) : path;
  return `file://${rawPath.split('/').map(encodeURIComponent).join('/')}`;
}

export function songToTrack(song: Song): Track {
  return {
    id: song.id,
    url: toPlayableUrl(song.path),
    path: song.path,
    title: song.title,
    artist: song.artist,
    album: song.album,
    duration: song.duration,
    artwork: song.artwork,
  };
}

export function trackToSong(track: Track): Song {
  return {
    id: String(track.id ?? track.url),
    title: track.title ?? 'Unknown Title',
    artist: track.artist ?? 'Unknown Artist',
    album: track.album,
    path: String(track.path ?? track.url),
    duration: track.duration,
    artwork: typeof track.artwork === 'string' ? track.artwork : undefined,
  };
}

/** Unbiased Fisher–Yates shuffle. */
function shuffleArray<T>(items: T[]): T[] {
  const result = [...items];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

// ─── Setup ────────────────────────────────────────────────────────────────────

export function setupPlayer(): Promise<void> {
  if (!setupPromise) {
    setupPromise = (async () => {
      try {
        await TrackPlayer.setupPlayer({ autoHandleInterruptions: true });
      } catch (error: any) {
        // The service may already be running (e.g. the UI was reopened while
        // music kept playing in the background). That's fine.
        const message = String(error?.message ?? error);
        if (!message.includes('already been initialized') && error?.code !== 'player_already_initialized') {
          setupPromise = null;
          throw error;
        }
      }

      await TrackPlayer.updateOptions({
        android: {
          appKilledPlaybackBehavior: AppKilledPlaybackBehavior.ContinuePlayback,
        },
        capabilities: [
          Capability.Play,
          Capability.Pause,
          Capability.SkipToNext,
          Capability.SkipToPrevious,
          Capability.SeekTo,
          Capability.Stop,
        ],
        notificationCapabilities: [
          Capability.Play,
          Capability.Pause,
          Capability.SkipToNext,
          Capability.SkipToPrevious,
          Capability.SeekTo,
        ],
        compactCapabilities: [Capability.SkipToPrevious, Capability.Play, Capability.Pause, Capability.SkipToNext],
        progressUpdateEventInterval: 1,
      });

      // Restore the native repeat mode in case the service outlived the UI.
      const nativeRepeat = await TrackPlayer.getRepeatMode().catch(() => TPRepeatMode.Off);
      repeatMode = nativeRepeat === TPRepeatMode.Track ? 'one' : nativeRepeat === TPRepeatMode.Queue ? 'all' : 'off';
      notify();
    })();
  }
  return setupPromise;
}

// ─── Queue control ────────────────────────────────────────────────────────────

export async function loadQueueAndPlay(songs: Song[], startIndex: number): Promise<void> {
  if (songs.length === 0) return;
  await setupPlayer();

  const safeIndex = Math.max(0, Math.min(startIndex, songs.length - 1));
  originalOrder = [...songs];

  let ordered = songs;
  let start = safeIndex;
  if (isShuffleEnabled) {
    const startSong = songs[safeIndex];
    ordered = [startSong, ...shuffleArray(songs.filter((_, i) => i !== safeIndex))];
    start = 0;
  }

  await TrackPlayer.reset();
  await TrackPlayer.add(ordered.map(songToTrack));
  await TrackPlayer.skip(start);
  await TrackPlayer.play();
  notify();
}

/**
 * Play, restarting the current song if the queue already finished.
 * Used by the in-app button and by notification / lock-screen / headset "play".
 */
export async function resumePlayback(): Promise<void> {
  const { state } = await TrackPlayer.getPlaybackState();
  if (state === State.Ended || state === State.Stopped) {
    // Queue finished (repeat off) – plain play() would do nothing here.
    await TrackPlayer.seekTo(0);
  }
  await TrackPlayer.play();
}

export async function togglePlayPause(): Promise<void> {
  await setupPlayer();
  const { state } = await TrackPlayer.getPlaybackState();

  if (state === State.Playing || state === State.Buffering || state === State.Loading) {
    await TrackPlayer.pause();
    return;
  }

  await resumePlayback();
}

export async function skipToNext(): Promise<void> {
  const [queue, index] = await Promise.all([TrackPlayer.getQueue(), TrackPlayer.getActiveTrackIndex()]);
  if (index === undefined || queue.length === 0) return;

  if (index + 1 < queue.length) {
    await TrackPlayer.skipToNext();
  } else if (repeatMode === 'all') {
    await TrackPlayer.skip(0);
  } else {
    return;
  }
  await TrackPlayer.play();
}

export async function skipToPrevious(): Promise<void> {
  const [queue, index, position] = await Promise.all([
    TrackPlayer.getQueue(),
    TrackPlayer.getActiveTrackIndex(),
    TrackPlayer.getPosition(),
  ]);
  if (index === undefined || queue.length === 0) return;

  // More than 3 seconds in → restart the current song.
  if (position > 3) {
    await TrackPlayer.seekTo(0);
    return;
  }

  if (index > 0) {
    await TrackPlayer.skipToPrevious();
  } else if (repeatMode === 'all') {
    await TrackPlayer.skip(queue.length - 1);
  } else {
    await TrackPlayer.seekTo(0);
    return;
  }
  await TrackPlayer.play();
}

export async function seekTo(position: number): Promise<void> {
  await TrackPlayer.seekTo(Math.max(0, position));
}

export async function playAtQueueIndex(index: number): Promise<void> {
  const queue = await TrackPlayer.getQueue();
  if (index < 0 || index >= queue.length) return;
  await TrackPlayer.skip(index);
  await TrackPlayer.play();
}

function insertIntoOriginalOrderAfterCurrent(song: Song, currentId: string | undefined) {
  const pos = currentId ? originalOrder.findIndex((s) => s.id === currentId) : -1;
  originalOrder.splice(pos + 1, 0, song);
}

export async function playNow(song: Song): Promise<void> {
  await setupPlayer();
  const index = await TrackPlayer.getActiveTrackIndex();
  if (index === undefined) {
    await loadQueueAndPlay([song], 0);
    return;
  }

  const active = await TrackPlayer.getActiveTrack();
  insertIntoOriginalOrderAfterCurrent(song, active?.id);
  await TrackPlayer.add(songToTrack(song), index + 1);
  await TrackPlayer.skip(index + 1);
  await TrackPlayer.play();
  notify();
}

export async function playNext(song: Song): Promise<void> {
  await setupPlayer();
  const index = await TrackPlayer.getActiveTrackIndex();
  if (index === undefined) {
    await loadQueueAndPlay([song], 0);
    return;
  }

  const active = await TrackPlayer.getActiveTrack();
  insertIntoOriginalOrderAfterCurrent(song, active?.id);
  await TrackPlayer.add(songToTrack(song), index + 1);
  notify();
}

export async function addToQueue(song: Song): Promise<void> {
  await setupPlayer();
  const index = await TrackPlayer.getActiveTrackIndex();
  if (index === undefined) {
    await loadQueueAndPlay([song], 0);
    return;
  }

  originalOrder.push(song);
  await TrackPlayer.add(songToTrack(song));
  notify();
}

// ─── Repeat / shuffle ─────────────────────────────────────────────────────────

export async function toggleRepeatMode(): Promise<RepeatMode> {
  const modes: RepeatMode[] = ['off', 'all', 'one'];
  repeatMode = modes[(modes.indexOf(repeatMode) + 1) % modes.length];

  const nativeMode =
    repeatMode === 'one' ? TPRepeatMode.Track : repeatMode === 'all' ? TPRepeatMode.Queue : TPRepeatMode.Off;
  await TrackPlayer.setRepeatMode(nativeMode).catch(() => {});

  notify();
  return repeatMode;
}

export function getRepeatMode(): RepeatMode {
  return repeatMode;
}

export async function toggleShuffle(): Promise<boolean> {
  isShuffleEnabled = !isShuffleEnabled;
  notify();

  const [queue, index] = await Promise.all([
    TrackPlayer.getQueue().catch(() => [] as Track[]),
    TrackPlayer.getActiveTrackIndex().catch(() => undefined),
  ]);
  if (index === undefined || queue.length === 0) return isShuffleEnabled;

  const current = queue[index];

  // Keep only the current track in the native queue, then rebuild around it.
  await TrackPlayer.removeUpcomingTracks();
  if (index > 0) {
    await TrackPlayer.remove(Array.from({ length: index }, (_, i) => i));
  }

  if (isShuffleEnabled) {
    const others = queue.filter((_, i) => i !== index);
    await TrackPlayer.add(shuffleArray(others));
  } else {
    const base = originalOrder.length > 0 ? originalOrder.map(songToTrack) : queue;
    const pos = base.findIndex((t) => t.id === current.id);
    const before = pos >= 0 ? base.slice(0, pos) : [];
    const after = pos >= 0 ? base.slice(pos + 1) : base.filter((t) => t.id !== current.id);
    if (before.length > 0) await TrackPlayer.add(before, 0);
    if (after.length > 0) await TrackPlayer.add(after);
  }

  notify();
  return isShuffleEnabled;
}

export function getShuffleMode(): boolean {
  return isShuffleEnabled;
}

// ─── Snapshots ────────────────────────────────────────────────────────────────

export async function getCurrentSongId(): Promise<string | null> {
  try {
    const track = await TrackPlayer.getActiveTrack();
    return track?.id ? String(track.id) : null;
  } catch {
    return null;
  }
}

export async function getQueueSnapshot(): Promise<{ songs: Song[]; currentIndex: number }> {
  try {
    const [queue, index] = await Promise.all([TrackPlayer.getQueue(), TrackPlayer.getActiveTrackIndex()]);
    return { songs: queue.map(trackToSong), currentIndex: index ?? -1 };
  } catch {
    return { songs: [], currentIndex: -1 };
  }
}
