/**
 * playbackService.ts
 * Registered with react-native-track-player from the app entry (index.js).
 * Runs in the background, even when the UI is closed, and handles the
 * notification / lock-screen / headset button events.
 */
import TrackPlayer, { Event } from 'react-native-track-player';

import { getArtworkUri } from '@/services/artworkService';
import { resumePlayback, skipToNext, skipToPrevious } from '@/services/playerService';

export async function PlaybackService() {
  TrackPlayer.addEventListener(Event.RemotePlay, () => {
    void resumePlayback();
  });

  TrackPlayer.addEventListener(Event.RemotePause, () => {
    void TrackPlayer.pause();
  });

  TrackPlayer.addEventListener(Event.RemoteStop, () => {
    void TrackPlayer.pause();
  });

  TrackPlayer.addEventListener(Event.RemoteNext, () => {
    void skipToNext();
  });

  TrackPlayer.addEventListener(Event.RemotePrevious, () => {
    void skipToPrevious();
  });

  TrackPlayer.addEventListener(Event.RemoteSeek, (event) => {
    void TrackPlayer.seekTo(event.position);
  });

  // A file that can't be decoded shouldn't stop the whole queue.
  TrackPlayer.addEventListener(Event.PlaybackError, (event) => {
    console.warn('Playback error, skipping track:', event.message);
    void skipToNext();
  });

  // Fill in cover art for the notification / lock screen as tracks change.
  TrackPlayer.addEventListener(Event.PlaybackActiveTrackChanged, async (event) => {
    const track = event.track;
    if (event.index === undefined || !track || track.artwork || !track.id) return;

    const artwork = await getArtworkUri(String(track.id), String(track.path ?? track.url));
    if (!artwork) return;

    const activeIndex = await TrackPlayer.getActiveTrackIndex();
    if (activeIndex === event.index) {
      await TrackPlayer.updateMetadataForTrack(event.index, { artwork }).catch(() => {});
    }
  });
}
