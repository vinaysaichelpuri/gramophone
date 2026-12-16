import { useEffect, useState } from 'react';
import TrackPlayer, { Event } from 'react-native-track-player';

import { getArtworkUri } from '@/services/artworkService';
import {
  getQueueSnapshot,
  getRepeatMode,
  getShuffleMode,
  RepeatMode,
  subscribePlayerState,
} from '@/services/playerService';
import { Song } from '@/types/song';

/** Repeat / shuffle state, kept in sync with the player service. */
export function usePlayerModes(): { repeatMode: RepeatMode; isShuffleEnabled: boolean } {
  const [modes, setModes] = useState(() => ({
    repeatMode: getRepeatMode(),
    isShuffleEnabled: getShuffleMode(),
  }));

  useEffect(
    () =>
      subscribePlayerState(() => {
        setModes({ repeatMode: getRepeatMode(), isShuffleEnabled: getShuffleMode() });
      }),
    [],
  );

  return modes;
}

/** The current queue and active index; refreshes on track changes and queue edits. */
export function usePlayerQueue(): { songs: Song[]; currentIndex: number } {
  const [snapshot, setSnapshot] = useState<{ songs: Song[]; currentIndex: number }>({
    songs: [],
    currentIndex: -1,
  });

  useEffect(() => {
    let alive = true;
    const refresh = async () => {
      const next = await getQueueSnapshot();
      if (alive) setSnapshot(next);
    };

    void refresh();
    const subscription = TrackPlayer.addEventListener(Event.PlaybackActiveTrackChanged, () => void refresh());
    const unsubscribe = subscribePlayerState(() => void refresh());

    return () => {
      alive = false;
      subscription.remove();
      unsubscribe();
    };
  }, []);

  return snapshot;
}

/** Embedded cover art for a song (file uri), or null. */
export function useArtwork(songId?: string, path?: string): string | null {
  const [artwork, setArtwork] = useState<string | null>(null);

  useEffect(() => {
    let alive = true;
    setArtwork(null);
    if (songId && path) {
      void getArtworkUri(songId, path).then((uri) => {
        if (alive) setArtwork(uri);
      });
    }
    return () => {
      alive = false;
    };
  }, [songId, path]);

  return artwork;
}
