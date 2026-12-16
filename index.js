import 'expo-router/entry';
import TrackPlayer from 'react-native-track-player';

import { PlaybackService } from './services/playbackService';

// Must be registered at startup so the background service can handle
// notification, lock-screen and headset button events.
TrackPlayer.registerPlaybackService(() => PlaybackService);
