import { Ionicons } from '@expo/vector-icons';
import { usePathname, useRouter } from 'expo-router';
import { Image, Pressable, StyleSheet, Text, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { useActiveTrack, useIsPlaying, useProgress } from 'react-native-track-player';

import { useArtwork } from '@/hooks/usePlayer';
import { skipToNext, togglePlayPause } from '@/services/playerService';
import { COLORS } from '@/utils/colors';

const fallbackArtwork = require('../assets/images/now-playing-cover.png');

/**
 * Rendered once in the root layout (not per screen), so there is a single
 * progress listener and the bar spans the full screen width.
 */
export function MiniPlayer() {
  const router = useRouter();
  const pathname = usePathname();
  const insets = useSafeAreaInsets();
  const activeTrack = useActiveTrack();
  const { playing } = useIsPlaying();
  const { position, duration } = useProgress(1000);
  const artwork = useArtwork(
    activeTrack?.id ? String(activeTrack.id) : undefined,
    activeTrack?.path ? String(activeTrack.path) : undefined,
  );

  if (!activeTrack || pathname === '/now-playing') return null;

  const progressPercent = duration > 0 ? Math.min(100, (position / duration) * 100) : 0;

  return (
    <Pressable
      style={[styles.container, { paddingBottom: Math.max(insets.bottom, 8) }]}
      onPress={() => router.push('/now-playing')}
    >
      <View style={styles.progressRail}>
        <View style={[styles.progressFill, { width: `${progressPercent}%` }]} />
      </View>

      <View style={styles.inner}>
        <Image source={artwork ? { uri: artwork } : fallbackArtwork} style={styles.artwork} />

        <View style={styles.info}>
          <Text style={styles.title} numberOfLines={1}>
            {activeTrack.title ?? 'Unknown Title'}
          </Text>
          <Text style={styles.artist} numberOfLines={1}>
            {activeTrack.artist ?? 'Unknown Artist'}
          </Text>
        </View>

        <Pressable
          hitSlop={12}
          onPress={(e) => {
            e.stopPropagation();
            void togglePlayPause();
          }}
          style={styles.btn}
        >
          <Ionicons name={playing ? 'pause-circle' : 'play-circle'} size={38} color={COLORS.primaryText} />
        </Pressable>

        <Pressable
          hitSlop={12}
          onPress={(e) => {
            e.stopPropagation();
            void skipToNext();
          }}
          style={styles.btn}
        >
          <Ionicons name="play-skip-forward" size={24} color={COLORS.secondaryText} />
        </Pressable>
      </View>
    </Pressable>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: '#F0EEE9',
    borderTopColor: '#DDD',
    borderTopWidth: StyleSheet.hairlineWidth,
    overflow: 'hidden',
  },
  progressRail: {
    backgroundColor: '#E0DDD8',
    height: 3,
    width: '100%',
  },
  progressFill: {
    backgroundColor: COLORS.button,
    height: '100%',
  },
  inner: {
    alignItems: 'center',
    flexDirection: 'row',
    paddingHorizontal: 14,
    paddingVertical: 10,
  },
  artwork: {
    borderRadius: 8,
    height: 46,
    marginRight: 12,
    width: 46,
  },
  info: {
    flex: 1,
    marginRight: 8,
  },
  title: {
    color: COLORS.primaryText,
    fontSize: 14,
    fontWeight: '600',
  },
  artist: {
    color: COLORS.secondaryText,
    fontSize: 12,
    marginTop: 2,
  },
  btn: {
    marginLeft: 6,
    padding: 4,
  },
});
