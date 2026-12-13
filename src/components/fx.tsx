// Visual effects built on Reanimated 4 and Gesture Handler 3. Animations run on
// the UI thread, so they stay smooth even while React is busy re-rendering.
import React, { useEffect, useMemo } from 'react';
import { Image, StyleSheet, Text, View, useWindowDimensions, type ImageSourcePropType, type ViewStyle } from 'react-native';
import Animated, {
  Easing,
  FadeInDown,
  LinearTransition,
  cancelAnimation,
  interpolate,
  interpolateColor,
  useAnimatedStyle,
  useSharedValue,
  withDelay,
  withRepeat,
  withSequence,
  withSpring,
  withTiming,
} from 'react-native-reanimated';
import { scheduleOnRN } from 'react-native-worklets';
import { GestureDetector, usePanGesture, useTapGesture, useExclusiveGestures } from 'react-native-gesture-handler';
import { haptic } from '../game/haptics';

// ------------------------------------------------------------ hand cards

const THROW_AT = -46; // drag up this far (px) and let go to play the card

/**
 * A card in your hand: deals in with a staggered flip, reflows smoothly when a
 * neighbour leaves, lifts when playable, and can be tapped or swiped up to play.
 */
export function SwipeCard({ image, index, legal, myTurn, onPlay, label }: { image: ImageSourcePropType | undefined; index: number; legal: boolean; myTurn: boolean; onPlay: () => void; label: string }) {
  const lift = useSharedValue(0);
  const dragX = useSharedValue(0);
  const dragY = useSharedValue(0);
  const press = useSharedValue(1);
  const dim = useSharedValue(1);
  const active = myTurn && legal;

  useEffect(() => {
    lift.value = withSpring(active ? -12 : 0, { damping: 12, stiffness: 180 });
    dim.value = withTiming(myTurn && !legal ? 0.45 : 1, { duration: 200 });
  }, [active, myTurn, legal, lift, dim]);

  const play = () => {
    haptic('play');
    onPlay();
  };

  const pan = usePanGesture({
    activeOffsetY: [-10, 10],
    failOffsetX: [-18, 18], // horizontal drags scroll the hand instead
    onActivate: () => {
      'worklet';
      press.value = withSpring(1.08);
    },
    onUpdate: (e) => {
      'worklet';
      dragX.value = e.translationX * 0.5;
      dragY.value = Math.min(0, e.translationY);
    },
    onDeactivate: (e) => {
      'worklet';
      if (e.translationY < THROW_AT) scheduleOnRN(play);
      dragX.value = withSpring(0);
      dragY.value = withSpring(0, { damping: 14 });
      press.value = withSpring(1);
    },
  });
  const tap = useTapGesture({
    onBegin: () => {
      'worklet';
      press.value = withSpring(0.92);
    },
    onActivate: () => {
      'worklet';
      scheduleOnRN(play);
    },
    onFinalize: () => {
      'worklet';
      press.value = withSpring(1);
    },
  });
  const gesture = useExclusiveGestures(pan, tap);

  const style = useAnimatedStyle(() => ({
    transform: [
      { translateX: dragX.value },
      { translateY: lift.value + dragY.value },
      { rotate: `${interpolate(dragY.value, [THROW_AT * 2, 0], [-1, 0]) * dragX.value * 0.25}deg` },
      { scale: press.value },
    ],
    opacity: dim.value * interpolate(dragY.value, [THROW_AT * 2, THROW_AT, 0], [0.7, 0.95, 1], 'clamp'),
  }));

  return (
    <GestureDetector gesture={gesture}>
      <Animated.View
        entering={FadeInDown.delay(index * 40).springify().damping(13)}
        layout={LinearTransition.springify().damping(16)}
        accessibilityRole="button"
        accessibilityLabel={label}
        style={[styles.handCard, active && styles.legal, style]}
      >
        <Image source={image} style={styles.handImage} resizeMode="contain" />
      </Animated.View>
    </GestureDetector>
  );
}

// ------------------------------------------------------------- confetti

const CONFETTI_COLORS = ['#d4af37', '#ffd98a', '#c4161f', '#f3e9dc', '#ff6b6b', '#ffe48a'];

function Piece({ i, w, h }: { i: number; w: number; h: number }) {
  const t = useSharedValue(0);
  const seed = useMemo(() => {
    const r = (n: number) => ((Math.sin(i * 9301 + n * 49297) + 1) / 2) % 1;
    return { x: r(1) * w, drift: (r(2) - 0.5) * 160, spin: (r(3) - 0.5) * 1440, delay: r(4) * 500, size: 6 + r(5) * 8, dur: 2200 + r(6) * 1200, round: r(7) > 0.6 };
  }, [i, w]);
  useEffect(() => {
    t.value = withDelay(seed.delay, withTiming(1, { duration: seed.dur, easing: Easing.out(Easing.quad) }));
    return () => cancelAnimation(t);
  }, [t, seed]);
  const style = useAnimatedStyle(() => ({
    opacity: interpolate(t.value, [0, 0.05, 0.8, 1], [0, 1, 1, 0]),
    transform: [
      { translateX: seed.x + seed.drift * t.value + Math.sin(t.value * 12) * 12 },
      { translateY: -30 + (h + 60) * t.value },
      { rotate: `${seed.spin * t.value}deg` },
      { scaleX: Math.cos(t.value * 20) },
    ],
  }));
  return (
    <Animated.View
      style={[styles.piece, { width: seed.size, height: seed.round ? seed.size : seed.size * 1.6, borderRadius: seed.round ? seed.size / 2 : 2, backgroundColor: CONFETTI_COLORS[i % CONFETTI_COLORS.length] }, style]}
    />
  );
}

/** A one-off burst of falling confetti over the whole screen. */
export function Confetti({ count = 60 }: { count?: number }) {
  const { width, height } = useWindowDimensions();
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      {Array.from({ length: count }, (_, i) => (
        <Piece key={i} i={i} w={width} h={height} />
      ))}
    </View>
  );
}

// ---------------------------------------------------- shake + turn glow

/**
 * The game table: its gold border breathes while it's your turn, and the whole
 * table shakes whenever `shakeKey` changes (a thulla, a rang reveal).
 */
export function FxTable({ children, glow, shakeKey, style, onLayout }: { children: React.ReactNode; glow: boolean; shakeKey: string | number | null; style?: ViewStyle | ViewStyle[]; onLayout?: React.ComponentProps<typeof View>['onLayout'] }) {
  const shake = useSharedValue(0);
  const pulse = useSharedValue(0);

  useEffect(() => {
    if (shakeKey === null) return;
    shake.value = withSequence(...[14, -12, 9, -7, 4, -2, 0].map((v) => withTiming(v, { duration: 55 })));
  }, [shakeKey, shake]);
  useEffect(() => {
    if (glow) pulse.value = withRepeat(withTiming(1, { duration: 900, easing: Easing.inOut(Easing.sin) }), -1, true);
    else {
      cancelAnimation(pulse);
      pulse.value = withTiming(0, { duration: 250 });
    }
  }, [glow, pulse]);

  const animated = useAnimatedStyle(() => ({
    transform: [{ translateX: shake.value }, { rotate: `${shake.value * 0.08}deg` }],
    borderColor: interpolateColor(pulse.value, [0, 1], ['#7a5a1c', '#ffd98a']),
    shadowOpacity: 0.5 + pulse.value * 0.5,
    shadowRadius: 18 + pulse.value * 14,
  }));
  return (
    <Animated.View style={[style, animated]} onLayout={onLayout}>
      {children}
    </Animated.View>
  );
}

// ------------------------------------------------------------ avatars

/** 50 logo-style profile pictures: a symbol on a coloured badge with a gold ring. */
export const AVATARS: { icon: string; bg: string }[] = [
  ['🦁', '#7a1016'], ['🐯', '#a3470e'], ['🦅', '#2d3e66'], ['🐺', '#3b3f48'], ['🦊', '#b5521b'],
  ['🐉', '#14532d'], ['🦂', '#5b2a0b'], ['🐍', '#1f4d1a'], ['🦈', '#1b3a5c'], ['🐙', '#5a1d5c'],
  ['👑', '#6b4e00'], ['💎', '#0e4f63'], ['⚔️', '#4a1414'], ['🛡️', '#2b3a4a'], ['🔥', '#8a1c0b'],
  ['⚡', '#4a3a00'], ['🌙', '#1d1f4a'], ['☀️', '#8a5a00'], ['⭐', '#3d2a6b'], ['🍀', '#0f5132'],
  ['🎯', '#701a1a'], ['🎲', '#26324a'], ['🃏', '#4b0f2e'], ['♠️', '#111827'], ['♥️', '#7f1d1d'],
  ['♦️', '#9a3412'], ['♣️', '#14361f'], ['🏆', '#6b4e00'], ['🚀', '#1e2a5a'], ['🎸', '#5c1a33'],
  ['🎩', '#1c1c1c'], ['🦉', '#4a3520'], ['🐼', '#2f2f2f'], ['🐲', '#5b0f0f'], ['🦄', '#5a2a6b'],
  ['🌹', '#5a0d1a'], ['🗡️', '#363b45'], ['🏹', '#3f4a1d'], ['🎭', '#4a1d4a'], ['💀', '#202020'],
  ['👻', '#2c3e50'], ['🤖', '#1f3b4d'], ['👽', '#1d4a2a'], ['🦖', '#2d5016'], ['🐬', '#0b4a6b'],
  ['🦋', '#3b1d6b'], ['🌊', '#0b3a5c'], ['🌋', '#6b1d0b'], ['❄️', '#1d3f5a'], ['🥷', '#151515'],
].map(([icon, bg]) => ({ icon, bg }));

export const avatarFor = (id: number | null | undefined) => AVATARS[((id ?? 0) % AVATARS.length + AVATARS.length) % AVATARS.length];

export function Avatar({ id, size = 36, ring = true }: { id: number | null | undefined; size?: number; ring?: boolean }) {
  const a = avatarFor(id);
  return (
    <View style={[styles.avatar, { width: size, height: size, borderRadius: size / 2, backgroundColor: a.bg, borderWidth: ring ? Math.max(1.5, size / 18) : 0 }]}>
      <Text style={{ fontSize: size * 0.55, lineHeight: size * 0.72 }}>{a.icon}</Text>
    </View>
  );
}

/** Entrance used for menu items: a quick spring up, staggered by index. */
export const staggerIn = (i: number) => FadeInDown.delay(120 + i * 90).springify().damping(14);

const styles = StyleSheet.create({
  handCard: { borderRadius: 6, borderWidth: 2, borderColor: 'transparent' },
  legal: { borderColor: '#d4af37' },
  handImage: { width: 64, height: 92 },
  piece: { position: 'absolute', left: 0, top: 0 },
  avatar: { alignItems: 'center', justifyContent: 'center', borderColor: '#d4af37', overflow: 'hidden' },
});
