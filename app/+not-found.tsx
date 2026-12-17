import * as Linking from 'expo-linking';
import { Link, Stack, useRouter } from 'expo-router';
import { useEffect, useState } from 'react';
import { ActivityIndicator, StyleSheet, Text, View } from 'react-native';
import RNFS from 'react-native-fs';

import { playNow } from '@/services/playerService';
import { COLORS } from '@/utils/colors';
import { titleFromFilePath } from '@/utils/formatters';

/** URLs we've already started playing, so a remount doesn't replay the launch intent. */
const handledUrls = new Set<string>();

function isAudioUrl(url: string | null): url is string {
  return !!url && (url.startsWith('file://') || url.startsWith('content://'));
}

function safeDecode(value: string): string {
  try {
    return decodeURIComponent(value);
  } catch {
    return value;
  }
}

/**
 * Android "Open with → GramoPhone" for audio files lands here, because
 * file:// and content:// URLs don't match any app route.
 */
export default function NotFoundScreen() {
  const router = useRouter();
  const [isOpeningFile, setIsOpeningFile] = useState(false);

  useEffect(() => {
    let unmounted = false;

    const handleUrl = async (url: string | null) => {
      if (!isAudioUrl(url) || unmounted || handledUrls.has(url)) return;
      handledUrls.add(url);
      setIsOpeningFile(true);

      try {
        // content:// URIs must be passed through exactly as received: decoding them
        // (e.g. "raw%3A%2Fstorage…") produces a different, unopenable URI.
        // file:// URLs are decoded to a plain filesystem path.
        const path = url.startsWith('file://') ? safeDecode(url.slice(7)) : url;

        let title = titleFromFilePath(safeDecode(url));
        try {
          const stat = await RNFS.stat(url);
          if (stat?.originalFilepath) {
            title = titleFromFilePath(stat.originalFilepath);
          } else if (stat?.path && stat.path !== url) {
            title = titleFromFilePath(stat.path);
          }
        } catch {
          // Use the fallback title.
        }

        await playNow({ id: path, title, artist: 'Unknown Artist', path });
        if (!unmounted) router.replace('/now-playing');
      } catch (err) {
        console.error('Failed to handle intent URL:', err);
        if (!unmounted) setIsOpeningFile(false);
      }
    };

    Linking.getInitialURL().then(handleUrl);
    const subscription = Linking.addEventListener('url', ({ url }) => {
      void handleUrl(url);
    });

    return () => {
      unmounted = true;
      subscription.remove();
    };
  }, [router]);

  if (isOpeningFile) {
    return (
      <>
        <Stack.Screen options={{ headerShown: false }} />
        <View style={styles.container}>
          <ActivityIndicator color={COLORS.button} />
          <Text style={styles.subtitle}>Opening audio file…</Text>
        </View>
      </>
    );
  }

  return (
    <>
      <Stack.Screen options={{ title: 'Oops!', headerStyle: { backgroundColor: COLORS.background } }} />
      <View style={styles.container}>
        <Text style={styles.title}>This screen doesn&apos;t exist.</Text>
        <Link href="/" style={styles.link}>
          <Text style={styles.linkText}>Go to home screen</Text>
        </Link>
      </View>
    </>
  );
}

const styles = StyleSheet.create({
  container: {
    alignItems: 'center',
    backgroundColor: COLORS.background,
    flex: 1,
    justifyContent: 'center',
    padding: 20,
  },
  title: {
    color: COLORS.primaryText,
    fontSize: 20,
    fontWeight: 'bold',
  },
  subtitle: {
    color: COLORS.secondaryText,
    fontSize: 14,
    marginTop: 10,
  },
  link: {
    marginTop: 15,
    paddingVertical: 15,
  },
  linkText: {
    color: COLORS.accent,
    fontSize: 14,
  },
});
