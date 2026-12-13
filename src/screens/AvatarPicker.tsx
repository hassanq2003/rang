import React from 'react';
import { FlatList, Pressable, StyleSheet, Text, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import Animated, { ZoomIn } from 'react-native-reanimated';
import { AVATARS, Avatar } from '../components/fx';
import { haptic } from '../game/haptics';
import { C, ThemedBackground, themed } from '../theme';

/** Grid of the 50 profile logos; the current one is ringed in gold. */
export default function AvatarPicker({ value, onChoose, onBack }: { value: number; onChoose: (id: number) => void; onBack: () => void }) {
  return (
    <ThemedBackground dim={0.8} blur={3}>
      <SafeAreaView style={styles.flex}>
        <View style={styles.header}>
          <Pressable onPress={onBack} hitSlop={10}><Text style={styles.back}>← Back</Text></Pressable>
          <Text style={styles.title}>Profile picture</Text>
          <Avatar id={value} size={40} />
        </View>
        <Text style={styles.hint}>Tap a logo. Other players see it next to your name.</Text>
        <FlatList
          data={AVATARS.map((_, i) => i)}
          numColumns={5}
          keyExtractor={(i) => String(i)}
          contentContainerStyle={styles.grid}
          columnWrapperStyle={styles.row}
          renderItem={({ item }) => (
            <Animated.View entering={ZoomIn.delay(Math.min(item, 30) * 18).springify().damping(12)}>
              <Pressable
                onPress={() => {
                  haptic('tap');
                  onChoose(item);
                }}
                style={({ pressed }) => [styles.cell, item === value && styles.selected, pressed && styles.pressed]}
                accessibilityLabel={`Profile picture ${item + 1}`}
              >
                <Avatar id={item} size={52} ring={item === value} />
              </Pressable>
            </Animated.View>
          )}
        />
        <View style={styles.footer}>
          <Pressable style={themed.button} onPress={onBack}>
            <Text style={themed.buttonText}>DONE</Text>
          </Pressable>
        </View>
      </SafeAreaView>
    </ThemedBackground>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  header: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', padding: 16 },
  back: { color: C.gold, fontSize: 16 },
  title: { color: C.goldLight, fontSize: 20, fontWeight: '900' },
  hint: { color: C.muted, textAlign: 'center', marginBottom: 8 },
  grid: { paddingHorizontal: 12, paddingBottom: 16, gap: 12, maxWidth: 460, width: '100%', alignSelf: 'center' },
  row: { justifyContent: 'space-between' },
  cell: { padding: 4, borderRadius: 34, borderWidth: 2, borderColor: 'transparent' },
  selected: { borderColor: C.goldLight, backgroundColor: 'rgba(212,175,55,0.2)' },
  pressed: { transform: [{ scale: 0.9 }] },
  footer: { padding: 16, maxWidth: 460, width: '100%', alignSelf: 'center' },
});
