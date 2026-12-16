import { DefaultTheme, ThemeProvider } from '@react-navigation/native';
import * as NavigationBar from 'expo-navigation-bar';
import { Stack } from 'expo-router';
import { StatusBar } from 'expo-status-bar';
import { useEffect } from 'react';
import { Platform, StyleSheet, View } from 'react-native';
import 'react-native-reanimated';

import { MiniPlayer } from '@/components/MiniPlayer';
import { setupPlayer } from '@/services/playerService';
import { COLORS } from '@/utils/colors';

const navigationTheme = {
  ...DefaultTheme,
  colors: {
    ...DefaultTheme.colors,
    background: COLORS.background,
    border: COLORS.secondaryText,
    card: COLORS.background,
    primary: COLORS.primaryText,
    text: COLORS.primaryText,
  },
};

export default function RootLayout() {
  useEffect(() => {
    if (Platform.OS === 'android') {
      NavigationBar.setVisibilityAsync('visible').catch(() => {});
    }
    setupPlayer().catch((error) => console.warn('Player setup failed', error));
  }, []);

  return (
    <ThemeProvider value={navigationTheme}>
      <View style={styles.root}>
        <Stack>
          <Stack.Screen name="index" options={{ headerShown: false }} />
          <Stack.Screen
            name="now-playing"
            options={{
              headerStyle: { backgroundColor: COLORS.background },
              headerTintColor: COLORS.primaryText,
              title: 'Now Playing',
            }}
          />
          <Stack.Screen name="albums" options={{ headerShown: false }} />
          <Stack.Screen name="album-detail" options={{ headerShown: false }} />
        </Stack>
        <MiniPlayer />
      </View>
      <StatusBar style="dark" />
    </ThemeProvider>
  );
}

const styles = StyleSheet.create({
  root: {
    backgroundColor: COLORS.background,
    flex: 1,
  },
});
