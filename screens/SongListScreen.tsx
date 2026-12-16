import { Ionicons } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import { useCallback, useEffect, useMemo, useState } from 'react';
import {
  ActivityIndicator,
  FlatList,
  Pressable,
  ScrollView,
  StyleSheet,
  Text,
  TextInput,
  View,
} from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';

import { AppButton } from '@/components/AppButton';
import { SongListItem } from '@/components/SongListItem';
import { SongOptionsMenu } from '@/components/SongOptionsMenu';
import { StatusCard } from '@/components/StatusCard';
import { useLibrary } from '@/hooks/useLibrary';
import { getLocalSongs, isMusicLibraryModuleAvailable, subscribeToLibraryUpdates } from '@/services/musicLibraryService';
import { arePlaybackModulesAvailable, getCurrentSongId, loadQueueAndPlay } from '@/services/playerService';
import { getSystemAlbums, loadLibraryStore, toggleLike } from '@/services/libraryStore';
import {
  AudioPermissionState,
  openPermissionSettings,
  requestAudioPermission,
} from '@/services/permissionService';
import { Song } from '@/types/song';
import { COLORS } from '@/utils/colors';

export function SongListScreen() {
  const router = useRouter();
  const [songs, setSongs] = useState<Song[]>([]);
  const [searchQuery, setSearchQuery] = useState('');
  const [sortAscending, setSortAscending] = useState(true);
  const [isLoading, setIsLoading] = useState(true);
  const [isRefreshing, setIsRefreshing] = useState(false);
  const [isSearchVisible, setIsSearchVisible] = useState(false);
  const [activeTab, setActiveTab] = useState<'all' | 'liked' | string>('all');
  const [permissionState, setPermissionState] = useState<AudioPermissionState>('denied');
  const [errorMessage, setErrorMessage] = useState<string | null>(null);
  const [selectedSong, setSelectedSong] = useState<Song | null>(null);
  const [isMenuVisible, setIsMenuVisible] = useState(false);
  const library = useLibrary(); // re-renders when likes/albums change
  const hasNativeModuleSupport = isMusicLibraryModuleAvailable() && arePlaybackModulesAvailable();
  const systemAlbums = useMemo(() => getSystemAlbums(songs), [songs]);
  const allTabAlbums = useMemo(
    () => [...library.albums, ...systemAlbums.filter((album) => album.id !== 'sys_all_songs')],
    [library.albums, systemAlbums],
  );
  const likedIds = useMemo(() => new Set(library.likedSongIds), [library.likedSongIds]);

  // If the selected album chip disappears (e.g. the album was deleted), fall back to "All Songs".
  useEffect(() => {
    if (activeTab !== 'all' && activeTab !== 'liked' && !allTabAlbums.some((a) => a.id === activeTab)) {
      setActiveTab('all');
    }
  }, [activeTab, allTabAlbums]);

  const visibleSongs = useMemo(() => {
    let filtered = songs;

    // Filter by Tab
    if (activeTab === 'liked') {
      filtered = filtered.filter((s) => likedIds.has(s.id));
    } else if (activeTab !== 'all') {
      const album = allTabAlbums.find((a) => a.id === activeTab);
      if (album) {
        const albumIds = new Set(album.songIds);
        filtered = filtered.filter((s) => albumIds.has(s.id));
      }
    }

    const normalizedQuery = searchQuery.trim().toLowerCase();
    const isSearching = normalizedQuery.length > 0;
    if (isSearching) {
      const searchTerms = normalizedQuery.split(/\s+/);
      
      const scoredFiltered = filtered
        .map((song) => {
          const title = (song.title || '').toLowerCase();
          const artist = (song.artist || '').toLowerCase();
          const album = (song.album || '').toLowerCase();
          const combined = `${title} ${artist} ${album}`;
          
          // Check if every word in the search query matches somewhere in the song metadata
          const isMatch = searchTerms.every((term) => combined.includes(term));
          if (!isMatch) return null;

          // Assign a relevance score based on match quality
          let score = 0;
          
          // Title matches
          if (title === normalizedQuery) score += 100;
          else if (title.startsWith(normalizedQuery)) score += 80;
          else if (searchTerms.some(term => title.split(/\s+/).some(word => word.startsWith(term)))) score += 60;
          else if (title.includes(normalizedQuery)) score += 40;

          // Artist matches
          if (artist === normalizedQuery) score += 30;
          else if (artist.startsWith(normalizedQuery)) score += 20;
          else if (artist.includes(normalizedQuery)) score += 10;

          // Album matches
          if (album === normalizedQuery) score += 15;
          else if (album.includes(normalizedQuery)) score += 5;

          return { song, score };
        })
        .filter((item): item is { song: Song; score: number } => item !== null);

      // Sort by highest score first
      scoredFiltered.sort((a, b) => b.score - a.score);
      filtered = scoredFiltered.map((item) => item.song);
    }

    // Search results stay in relevance order; the A–Z / Z–A toggle applies to browsing.
    const result = sortAscending || isSearching ? filtered : [...filtered].reverse();
    
    // Final fail-safe: ensure absolute uniqueness of IDs for FlatList keys
    const seenIds = new Set<string>();
    return result.filter(song => {
      if (seenIds.has(song.id)) return false;
      seenIds.add(song.id);
      return true;
    });
  }, [searchQuery, songs, sortAscending, activeTab, likedIds, allTabAlbums]);

  const loadLibrary = useCallback(async (forceRefresh = false, isPullToRefresh = false) => {
    // Pull-to-refresh keeps the list on screen; only the first load shows the full-screen spinner.
    if (isPullToRefresh) setIsRefreshing(true);
    else setIsLoading(true);
    setErrorMessage(null);

    try {
      if (!hasNativeModuleSupport) {
        setPermissionState('unavailable');
        setSongs([]);
        return;
      }

      const permissionResult = await requestAudioPermission();
      setPermissionState(permissionResult.status);

      if (permissionResult.status !== 'granted') {
        setSongs([]);
        return;
      }

      await loadLibraryStore(); // load liked + albums from disk
      const discoveredSongs = await getLocalSongs(forceRefresh);
      setSongs(discoveredSongs);
    } catch {
      setErrorMessage('Unable to load local songs right now. Please try again.');
    } finally {
      setIsLoading(false);
      setIsRefreshing(false);
    }
  }, [hasNativeModuleSupport]);

  const onRefresh = useCallback(async () => {
    await loadLibrary(true, true);
  }, [loadLibrary]);

  useEffect(() => {
    void loadLibrary();
    const unsub = subscribeToLibraryUpdates((updatedSongs) => {
      setSongs(updatedSongs);
    });
    return unsub;
  }, [loadLibrary]);

  const handlePlaySong = useCallback(
    async (songIndex: number) => {
      try {
        const tappedSong = visibleSongs[songIndex];
        if (!tappedSong) return;

        if ((await getCurrentSongId()) === tappedSong.id) {
          router.push('/now-playing');
          return;
        }

        await loadQueueAndPlay(visibleSongs, songIndex);
      } catch {
        setErrorMessage('Playback could not start. Please try a different file.');
      }
    },
    [router, visibleSongs],
  );

  const renderBody = () => {
    if (isLoading) {
      return (
        <View style={styles.centeredState}>
          <ActivityIndicator color={COLORS.button} />
          <Text style={styles.secondaryText}>Scanning your local audio files...</Text>
        </View>
      );
    }

    if (permissionState !== 'granted') {
      const isBlocked = permissionState === 'blocked';
      const isUnavailable = permissionState === 'unavailable';
      const title = isUnavailable
        ? 'Native Modules Unavailable'
        : isBlocked
          ? 'Permission Blocked'
          : 'Permission Required';
      const description = isUnavailable
        ? "This app needs a native development build. Run 'npx expo run:android' and open the dev client."
        : isBlocked
          ? 'Music access is blocked. Open settings to allow local audio access.'
          : 'Allow local audio access so the app can list songs on your device.';

      return (
        <View style={styles.gap}>
          <StatusCard title={title} description={description} />
          {isUnavailable ? null : (
            <AppButton
              title={isBlocked ? 'Open Settings' : 'Grant Permission'}
              onPress={isBlocked ? () => void openPermissionSettings() : () => void loadLibrary()}
            />
          )}
        </View>
      );
    }

    if (songs.length === 0) {
      return (
        <View style={styles.gap}>
          <StatusCard
            title="No Local Songs Found"
            description="No supported audio files were detected in Music or Download folders."
          />
          <AppButton title="Scan Again" onPress={() => void loadLibrary(true)} />
        </View>
      );
    }

    return (
      <FlatList
        data={visibleSongs}
        keyExtractor={(item) => item.id}
        renderItem={({ item, index }) => (
          <SongListItem
            song={item}
            onPress={() => void handlePlaySong(index)}
            onLongPress={() => {
              setSelectedSong(item);
              setIsMenuVisible(true);
            }}
            isLiked={likedIds.has(item.id)}
            onLikePress={() => void toggleLike(item.id)}
          />
        )}
        contentContainerStyle={styles.listContent}
        showsVerticalScrollIndicator={false}
        onRefresh={onRefresh}
        refreshing={isRefreshing}
        ListEmptyComponent={
          <StatusCard
            title="No Results"
            description="No songs found"
          />
        }
        keyboardShouldPersistTaps="handled"
      />
    );
  };

  return (
    <SafeAreaView edges={['top', 'left', 'right']} style={styles.container}>
      <View style={styles.headerRow}>
        <View style={styles.headerText}>
          <Text style={styles.title}>Gramophone</Text>
          <Text style={styles.subtitle}>Your local music library</Text>
        </View>
        <View style={styles.headerActions}>
          <Pressable onPress={() => setIsSearchVisible(!isSearchVisible)} style={styles.iconBtn}>
            <Ionicons name="search" size={24} color={COLORS.primaryText} />
          </Pressable>
          <Pressable
            onPress={() => setSortAscending((prev) => !prev)}
            style={styles.iconBtn}
          >
            <Ionicons
              name={sortAscending ? 'arrow-down' : 'arrow-up'}
              size={24}
              color={COLORS.primaryText}
            />
          </Pressable>
        </View>
      </View>

      {isSearchVisible && (
        <View style={styles.searchWrapper}>
          <TextInput
            autoFocus
            value={searchQuery}
            onChangeText={setSearchQuery}
            placeholder="Search songs..."
            placeholderTextColor={COLORS.secondaryText}
            style={styles.headerSearchInput}
          />
          <Pressable onPress={() => {
            setSearchQuery('');
            setIsSearchVisible(false);
          }}>
            <Ionicons name="close" size={20} color={COLORS.secondaryText} />
          </Pressable>
        </View>
      )}

      <View style={styles.tabsContainer}>
        <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={styles.tabsScroll}>
          <Pressable
            style={[styles.tabBtn, activeTab === 'all' && styles.activeTabBtn]}
            onPress={() => setActiveTab('all')}
          >
            <Text style={[styles.tabText, activeTab === 'all' && styles.activeTabText]}>All Songs</Text>
          </Pressable>
          <Pressable
            style={[styles.tabBtn, activeTab === 'liked' && styles.activeTabBtn]}
            onPress={() => setActiveTab('liked')}
          >
            <Text style={[styles.tabText, activeTab === 'liked' && styles.activeTabText]}>Liked</Text>
          </Pressable>
          {allTabAlbums.map((album) => (
            <Pressable
              key={album.id}
              style={[styles.tabBtn, activeTab === album.id && styles.activeTabBtn]}
              onPress={() => setActiveTab(album.id)}
            >
              <Text style={[styles.tabText, activeTab === album.id && styles.activeTabText]}>{album.name}</Text>
            </Pressable>
          ))}
          <Pressable style={styles.manageAlbumsBtn} onPress={() => router.push('/albums' as any)}>
            <Ionicons name="settings-outline" size={16} color={COLORS.secondaryText} />
            <Text style={styles.manageText}>Edit Albums</Text>
          </Pressable>
        </ScrollView>
      </View>

      {errorMessage ? <Text style={styles.errorText}>{errorMessage}</Text> : null}

      <View style={styles.body}>{renderBody()}</View>

      <SongOptionsMenu
        visible={isMenuVisible}
        song={selectedSong}
        onClose={() => setIsMenuVisible(false)}
      />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  container: {
    backgroundColor: COLORS.background,
    flex: 1,
    paddingHorizontal: 16,
    paddingTop: 20,
  },
  headerRow: {
    alignItems: 'center',
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: 8,
  },
  headerText: {
    flex: 1,
  },
  headerActions: {
    flexDirection: 'row',
    gap: 12,
  },
  iconBtn: {
    padding: 4,
  },
  searchWrapper: {
    alignItems: 'center',
    backgroundColor: '#F0F0F0',
    borderRadius: 10,
    flexDirection: 'row',
    marginBottom: 16,
    paddingHorizontal: 12,
  },
  headerSearchInput: {
    color: COLORS.primaryText,
    flex: 1,
    fontSize: 15,
    height: 40,
  },
  tabsContainer: {
    marginBottom: 16,
    marginHorizontal: -16,
  },
  tabsScroll: {
    gap: 8,
    paddingHorizontal: 16,
  },
  activeTabBtn: {
    backgroundColor: COLORS.button,
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  activeTabText: {
    color: COLORS.buttonText,
    fontSize: 14,
    fontWeight: '600',
  },
  tabBtn: {
    backgroundColor: '#EAE8E3',
    borderRadius: 20,
    paddingHorizontal: 16,
    paddingVertical: 8,
  },
  tabText: {
    color: '#555',
    fontSize: 14,
    fontWeight: '600',
  },
  manageAlbumsBtn: {
    alignItems: 'center',
    flexDirection: 'row',
    gap: 4,
    paddingHorizontal: 8,
    paddingVertical: 8,
  },
  manageText: {
    color: COLORS.secondaryText,
    fontSize: 13,
    fontWeight: '500',
  },
  title: {
    color: COLORS.primaryText,
    fontSize: 28,
    fontWeight: '700',
  },
  subtitle: {
    color: COLORS.secondaryText,
    fontSize: 14,
    marginTop: 2,
  },
  errorText: {
    color: COLORS.secondaryText,
    fontSize: 13,
    marginTop: 10,
  },
  body: {
    flex: 1,
    marginTop: 14,
  },
  listContent: {
    paddingBottom: 12,
  },
  centeredState: {
    alignItems: 'center',
    flex: 1,
    justifyContent: 'center',
  },
  secondaryText: {
    color: COLORS.secondaryText,
    fontSize: 14,
    marginTop: 10,
  },
  gap: {
    gap: 12,
  },
});
