import { Platform } from 'react-native';
import * as Haptics from 'expo-haptics';

export type HapticKind = 'tap' | 'play' | 'turn' | 'big' | 'win' | 'lose' | 'error';

/** Short vibrations for key moments. Silent on web, and never throws. */
export function haptic(kind: HapticKind) {
  if (Platform.OS === 'web') return;
  const run = (): Promise<void> => {
    switch (kind) {
      case 'tap':
        return Haptics.selectionAsync();
      case 'play':
        return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
      case 'turn':
        return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
      case 'big':
        return Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Heavy);
      case 'win':
        return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      case 'lose':
        return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Warning);
      case 'error':
        return Haptics.notificationAsync(Haptics.NotificationFeedbackType.Error);
    }
  };
  run().catch(() => {});
}
