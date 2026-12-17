import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useEffect, useMemo, useRef, useState } from 'react';
import { Image, Pressable, ScrollView, StyleSheet, Text, View } from 'react-native';
import { useActiveTrack, useIsPlaying, useProgress } from 'react-native-track-player';

import { AppButton } from '@/components/AppButton';
import { PlaybackControls } from '@/components/PlaybackControls';
import { SeekBar } from '@/components/SeekBar';
import { StatusCard } from '@/components/StatusCard';
import { useLibrary } from '@/hooks/useLibrary';
import { useArtwork, usePlayerModes, usePlayerQueue } from '@/hooks/usePlayer';
import { toggleLike } from '@/services/libraryStore';
import {
  arePlaybackModulesAvailable,
  playAtQueueIndex,
  seekTo,
  skipToNext,
  skipToPrevious,
  togglePlayPause,
  toggleRepeatMode,
  toggleShuffle,
} from '@/services/playerService';
import { COLORS } from '@/utils/colors';

const fallbackArtwork = require('../assets/images/now-playing-cover.png');

export function NowPlayingScreen() {
  const router = useRouter();
  const library = useLibrary();
  const activeTrack = useActiveTrack();
  const { playing } = useIsPlaying();
  const { position, duration } = useProgress(500);
  const { repeatMode, isShuffleEnabled } = usePlayerModes();
  const { songs: queueSongs, currentIndex: queueIndex } = usePlayerQueue();
  const [seekingPosition, setSeekingPosition] = useState<number | null>(null);
  const seekReleaseTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const songId = activeTrack?.id ? String(activeTrack.id) : null;
  const liked = songId ? library.likedSongIds.includes(songId) : false;
  const artwork = useArtwork(songId ?? undefined, activeTrack?.path ? String(activeTrack.path) : undefined);

  useEffect(
    () => () => {
      if (seekReleaseTimer.current) clearTimeout(seekReleaseTimer.current);
    },
    [],
  );

  const effectiveDuration = duration > 0 ? duration : (activeTrack?.duration ?? 0);
  const seekPosition = seekingPosition ?? position;

  const nextUpSongs = useMemo(
    () =>
      queueSongs
        .slice(Math.max(0, queueIndex + 1), Math.max(0, queueIndex + 3))
        .map((song, offset) => ({ song, absoluteIndex: queueIndex + 1 + offset })),
    [queueSongs, queueIndex],
  );

  const handleSeekComplete = async (value: number) => {
    setSeekingPosition(value);
    try {
      await seekTo(value);
    } finally {
      // Hold the thumb briefly so it doesn't jump back before the new position arrives.
      if (seekReleaseTimer.current) clearTimeout(seekReleaseTimer.current);
      seekReleaseTimer.current = setTimeout(() => setSeekingPosition(null), 600);
    }
  };

  if (!arePlaybackModulesAvailable()) {
    return (
      <View style={styles.container}>
        <StatusCard
          title="Native Playback Unavailable"
          description="This feature requires a native development build. Run 'npx expo run:android' and open the dev client."
        />
        <AppButton title="Back to Songs" onPress={() => router.replace('/')} style={styles.backButton} />
      </View>
    );
  }

  if (!activeTrack) {
    return (
      <View style={styles.container}>
        <StatusCard title="Nothing Is Playing" description="Choose a song from the list to start offline playback." />
        <AppButton title="Back to Songs" onPress={() => router.replace('/')} style={styles.backButton} />
      </View>
    );
  }

  return (
    <ScrollView
      style={styles.scroll}
      contentContainerStyle={styles.scrollContent}
      showsVerticalScrollIndicator={false}
    >
      <View style={styles.artworkWrapper}>
        <Image source={artwork ? { uri: artwork } : fallbackArtwork} style={styles.artwork} />
      </View>

      <View style={styles.titleRow}>
        <View style={styles.titleGroup}>
          <Text numberOfLines={1} style={styles.title}>
            {activeTrack.title ?? 'Unknown Title'}
          </Text>
          <Text numberOfLines={1} style={styles.artist}>
            {activeTrack.artist ?? 'Unknown Artist'}
          </Text>
        </View>

        <Pressable
          style={styles.heartBtn}
          hitSlop={8}
          onPress={() => {
            if (songId) void toggleLike(songId);
          }}
        >
          <Ionicons
            name={liked ? 'heart' : 'heart-outline'}
            size={28}
            color={liked ? COLORS.accent : COLORS.secondaryText}
          />
        </Pressable>
      </View>

      <SeekBar
        position={seekPosition}
        duration={effectiveDuration}
        onSeekStart={() => setSeekingPosition(position)}
        onSeekValueChange={(value) => setSeekingPosition(value)}
        onSeekComplete={handleSeekComplete}
      />

      <PlaybackControls
        isPlaying={!!playing}
        repeatMode={repeatMode}
        isShuffleEnabled={isShuffleEnabled}
        onPlayPausePress={() => void togglePlayPause()}
        onNextPress={() => void skipToNext()}
        onPreviousPress={() => void skipToPrevious()}
        onShufflePress={() => void toggleShuffle()}
        onRepeatPress={() => void toggleRepeatMode()}
      />

      {nextUpSongs.length > 0 ? (
        <View style={styles.nextUpSection}>
          <Text style={styles.nextUpTitle}>Next Up</Text>
          <View style={styles.nextUpList}>
            {nextUpSongs.map(({ song, absoluteIndex }) => (
              <Pressable
                key={`${song.id}_${absoluteIndex}`}
                style={({ pressed }) => [styles.nextUpItem, pressed && { opacity: 0.75 }]}
                onPress={() => void playAtQueueIndex(absoluteIndex)}
              >
                <View style={styles.nextUpText}>
                  <Text style={styles.nextUpSongTitle} numberOfLines={1}>
                    {song.title}
                  </Text>
                  <Text style={styles.nextUpSongArtist} numberOfLines={1}>
                    {song.artist}
                  </Text>
                </View>
                <Ionicons name="play-circle-outline" size={22} color={COLORS.secondaryText} />
              </Pressable>
            ))}
          </View>
        </View>
      ) : null}
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: COLORS.background,
    flex: 1,
    paddingHorizontal: 16,
    paddingVertical: 20,
  },
  scroll: {
    backgroundColor: COLORS.background,
    flex: 1,
  },
  scrollContent: {
    flexGrow: 1,
    paddingHorizontal: 16,
    paddingVertical: 20,
  },
  artworkWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
    marginBottom: 20,
  },
  artwork: {
    borderColor: COLORS.secondaryText,
    borderRadius: 18,
    borderWidth: 1,
    height: 260,
    width: '100%',
  },
  titleRow: {
    alignItems: 'center',
    flexDirection: 'row',
    marginBottom: 4,
  },
  titleGroup: {
    flex: 1,
    marginRight: 8,
  },
  title: {
    color: COLORS.primaryText,
    fontSize: 24,
    fontWeight: '700',
  },
  artist: {
    color: COLORS.secondaryText,
    fontSize: 16,
    marginTop: 6,
  },
  heartBtn: {
    padding: 6,
  },
  nextUpSection: {
    marginTop: 24,
  },
  nextUpTitle: {
    color: COLORS.primaryText,
    fontSize: 18,
    fontWeight: '700',
    marginBottom: 10,
  },
  nextUpList: {
    gap: 8,
  },
  nextUpItem: {
    alignItems: 'center',
    backgroundColor: COLORS.background,
    borderColor: COLORS.secondaryText,
    borderRadius: 12,
    borderWidth: 1,
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: 12,
    paddingVertical: 10,
  },
  nextUpText: {
    flex: 1,
    marginRight: 10,
  },
  nextUpSongTitle: {
    color: COLORS.primaryText,
    fontSize: 14,
    fontWeight: '600',
  },
  nextUpSongArtist: {
    color: COLORS.secondaryText,
    fontSize: 12,
    marginTop: 2,
  },
  backButton: {
    marginTop: 12,
  },
});
