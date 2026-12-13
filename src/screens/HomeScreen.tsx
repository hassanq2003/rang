import React, { useCallback, useState } from 'react';
import { Animated, Pressable, StyleSheet, Text, TextInput, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { StatusBar } from 'expo-status-bar';
import { useLocalGame, type GameType } from '../game/useLocalGame';
import { playSound } from '../game/sounds';
import { C, IntroSplash, ThemedBackground, themed } from '../theme';
import { Game, NetworkPlay, ONLINE_SERVER_URL } from './RangScreen';
import { signOut } from 'firebase/auth';
import { auth } from '../firebase';
import AuthScreen, { useAuthUser } from './AuthScreen';
import HistoryScreen from './HistoryScreen';
import AvatarPicker from './AvatarPicker';
import Reanimated, { useAnimatedStyle, useSharedValue, withSpring } from 'react-native-reanimated';
import { Avatar, staggerIn } from '../components/fx';
import { useAvatar } from '../game/profile';
import { haptic } from '../game/haptics';

type Mode = 'home' | 'online' | 'local' | 'ai' | 'history' | 'avatar';
const GAME_NAME: Record<GameType, string> = { rang: 'Rang', thulla: 'Thulla' };

export default function HomeScreen() {
  const [intro, setIntro] = useState(true);
  const [mode, setMode] = useState<Mode>('home');
  const user = useAuthUser();
  const [guest, setGuest] = useState(false);
  const displayName = user?.displayName ?? '';
  const [aiName, setAiName] = useState('');
  const [aiStarted, setAiStarted] = useState(false);
  const [gameType, setGameType] = useState<GameType>('rang');
  const { avatar, choose } = useAvatar(user);
  const endIntro = useCallback(() => setIntro(false), []);
  const home = () => {
    setMode('home');
    setAiStarted(false);
  };
  const go = (m: Mode) => {
    playSound('play');
    setMode(m);
  };

  let screen: React.ReactNode;
  if (intro || user === undefined) screen = <IntroSplash onDone={endIntro} />;
  else if (!user && !guest) screen = <AuthScreen onGuest={() => setGuest(true)} />;
  else if (mode === 'history' && user) screen = <HistoryScreen uid={user.uid} onBack={home} />;
  else if (mode === 'avatar') screen = <AvatarPicker value={avatar} onChoose={choose} onBack={home} />;
  else if (mode === 'online') screen = <NetworkPlay key="online" title={`Online · ${GAME_NAME[gameType]}`} gameType={gameType} avatar={avatar} mode="online" defaultName={displayName} initialUrl={ONLINE_SERVER_URL} editableUrl={false} onBack={home} />;
  else if (mode === 'local') screen = <NetworkPlay key="local" title={`Same Wi-Fi · ${GAME_NAME[gameType]}`} gameType={gameType} avatar={avatar} wifi mode="local" defaultName={displayName} initialUrl={ONLINE_SERVER_URL} editableUrl={false} onBack={home} />;
  else if (mode === 'ai' && aiStarted) screen = <AiGame name={aiName || displayName} gameType={gameType} avatar={avatar} onLeave={home} />;
  else
    screen = (
      <ThemedBackground dim={0.2}>
        <SafeAreaView style={styles.flex}>
          <View style={styles.account}>
            <Pressable onPress={() => go('avatar')} accessibilityLabel="Change profile picture" hitSlop={6}>
              <Avatar id={avatar} size={34} />
              <Text style={styles.editBadge}>✎</Text>
            </Pressable>
            <Text style={styles.accountText} numberOfLines={1}>{user ? `👤 ${displayName || user.email}` : '👤 Guest'}</Text>
            {user ? (
              <Pressable onPress={() => auth && signOut(auth)}><Text style={styles.accountLink}>Sign out</Text></Pressable>
            ) : (
              <Pressable onPress={() => setGuest(false)}><Text style={styles.accountLink}>Sign in</Text></Pressable>
            )}
          </View>
          <View style={styles.bottom}>
            <FadeUp>
              <View style={themed.panel}>
                {mode === 'ai' ? (
                  <View style={styles.gap}>
                    <Text style={styles.heading}>Against AI · {GAME_NAME[gameType]}</Text>
                    <Text style={styles.hint}>{gameType === 'thulla' ? 'You vs three bots. Get rid of your cards first. Works offline.' : 'You and a bot partner vs two bots. Works offline.'}</Text>
                    <TextInput style={themed.input} value={aiName} onChangeText={setAiName} placeholder={displayName || 'Your name'} placeholderTextColor={C.muted} />
                    <Pressable style={themed.button} onPress={() => setAiStarted(true)}>
                      <Text style={themed.buttonText}>DEAL THE CARDS</Text>
                    </Pressable>
                    <Pressable onPress={home}><Text style={styles.back}>← Back</Text></Pressable>
                  </View>
                ) : (
                  <View style={styles.gap}>
                    <GamePicker value={gameType} onChange={setGameType} />
                    <Text style={[styles.hint, styles.center]}>{gameType === 'thulla' ? 'Thulla: follow suit, dodge the pickup, empty your hand first.' : 'Rang: bid, hide the trump, win the tricks.'}</Text>
                    <ModeButton i={0} icon="🌐" label="Online" hint="Create or join a room with friends anywhere" onPress={() => go('online')} />
                    <ModeButton i={1} icon="📶" label="Same Wi-Fi" hint="See and join rooms on your Wi-Fi — no setup" onPress={() => go('local')} />
                    <ModeButton i={2} icon="🤖" label="Against AI" hint="Offline practice with bots" onPress={() => go('ai')} />
                    {user ? (
                      <ModeButton i={3} icon="📜" label="History" hint="Your past games and scores" onPress={() => go('history')} />
                    ) : (
                      <Text style={styles.hint}>Sign in to save your game history.</Text>
                    )}
                  </View>
                )}
              </View>
            </FadeUp>
          </View>
        </SafeAreaView>
      </ThemedBackground>
    );

  return (
    <View style={[styles.flex, { backgroundColor: C.bg }]}>
      <StatusBar style="light" />
      {screen}
    </View>
  );
}

function FadeUp({ children }: { children: React.ReactNode }) {
  const [v] = useState(() => new Animated.Value(0));
  React.useEffect(() => {
    Animated.spring(v, { toValue: 1, friction: 7, useNativeDriver: false }).start();
  }, [v]);
  return (
    <Animated.View style={{ opacity: v, transform: [{ translateY: v.interpolate({ inputRange: [0, 1], outputRange: [60, 0] }) }] }}>
      {children}
    </Animated.View>
  );
}

/** Rang / Thulla switch with a gold pill that springs to the selected side. */
function GamePicker({ value, onChange }: { value: GameType; onChange: (g: GameType) => void }) {
  const [w, setW] = useState(0);
  const x = useSharedValue(value === 'thulla' ? 1 : 0);
  React.useEffect(() => {
    x.value = withSpring(value === 'thulla' ? 1 : 0, { damping: 15, stiffness: 160 });
  }, [value, x]);
  const pill = useAnimatedStyle(() => ({ width: (w - 8) / 2, transform: [{ translateX: (x.value * (w - 8)) / 2 }] }));
  return (
    <View style={styles.picker} onLayout={(e) => setW(e.nativeEvent.layout.width)}>
      {w > 0 && <Reanimated.View style={[styles.pickPill, pill]} />}
      {(['rang', 'thulla'] as GameType[]).map((g) => (
        <Pressable key={g} style={styles.pick} onPress={() => { haptic('tap'); onChange(g); }} accessibilityLabel={`Play ${GAME_NAME[g]}`}>
          <Text style={[styles.pickText, value === g && styles.pickTextOn]}>{g === 'rang' ? '♥ Rang' : '♠ Thulla'}</Text>
        </Pressable>
      ))}
    </View>
  );
}

function ModeButton({ i, icon, label, hint, onPress }: { i: number; icon: string; label: string; hint: string; onPress: () => void }) {
  return (
    <Reanimated.View entering={staggerIn(i)}>
    <Pressable style={({ pressed }) => [styles.mode, pressed && styles.modePressed]} onPress={onPress}>
      <View style={styles.iconBadge}><Text style={styles.modeIcon}>{icon}</Text></View>
      <View style={styles.flex}>
        <Text style={styles.modeLabel}>{label}</Text>
        <Text style={styles.hint}>{hint}</Text>
      </View>
      <Text style={styles.chevron}>›</Text>
    </Pressable>
    </Reanimated.View>
  );
}

function AiGame({ name, gameType, avatar, onLeave }: { name: string; gameType: GameType; avatar: number; onLeave: () => void }) {
  const { room, message, emit, reactions } = useLocalGame(name, gameType, avatar);
  return (
    <SafeAreaView style={[styles.flex, { backgroundColor: C.bg }]}>
      <Game room={room} message={message} emit={emit} onLeave={onLeave} mode="ai" reactions={reactions} />
    </SafeAreaView>
  );
}

const styles = StyleSheet.create({
  flex: { flex: 1 },
  bottom: { flex: 1, justifyContent: 'flex-end', padding: 16, paddingBottom: 28, maxWidth: 460, width: '100%', alignSelf: 'center' },
  gap: { gap: 10 },
  heading: { color: C.goldLight, fontSize: 22, fontWeight: '900', textAlign: 'center' },
  mode: {
    flexDirection: 'row', alignItems: 'center', gap: 12, backgroundColor: 'rgba(0,0,0,0.5)', borderColor: 'rgba(212,175,55,0.6)',
    borderWidth: 1, borderRadius: 12, padding: 12,
  },
  modePressed: { transform: [{ scale: 0.97 }], backgroundColor: C.ember, borderColor: C.goldLight },
  iconBadge: { width: 44, height: 44, borderRadius: 22, backgroundColor: C.crimson, alignItems: 'center', justifyContent: 'center', borderWidth: 1.5, borderColor: C.goldLight },
  modeIcon: { fontSize: 22 },
  modeLabel: { color: C.cream, fontSize: 18, fontWeight: '900', letterSpacing: 0.5 },
  hint: { color: C.muted, fontSize: 12, marginTop: 2 },
  chevron: { color: C.gold, fontSize: 30, fontWeight: '300' },
  back: { color: C.gold, textAlign: 'center', marginTop: 4 },
  account: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center', margin: 12, paddingHorizontal: 12, paddingVertical: 8,
    backgroundColor: 'rgba(0,0,0,0.55)', borderRadius: 20, borderWidth: 1, borderColor: 'rgba(212,175,55,0.5)',
  },
  accountText: { color: C.cream, flex: 1, marginHorizontal: 10 },
  accountLink: { color: C.gold, fontWeight: '700' },
  picker: { flexDirection: 'row', gap: 8, backgroundColor: 'rgba(0,0,0,0.5)', borderRadius: 14, padding: 4, borderWidth: 1, borderColor: 'rgba(212,175,55,0.5)' },
  pick: { flex: 1, paddingVertical: 10, borderRadius: 10, alignItems: 'center' },
  pickPill: { position: 'absolute', left: 4, top: 4, bottom: 4, borderRadius: 10, backgroundColor: C.crimson, borderWidth: 1.5, borderColor: C.goldLight },
  editBadge: { position: 'absolute', right: -4, bottom: -4, fontSize: 10, color: C.bg, backgroundColor: C.goldLight, borderRadius: 7, width: 14, height: 14, textAlign: 'center', overflow: 'hidden' },
  pickText: { color: C.muted, fontWeight: '800', fontSize: 16 },
  pickTextOn: { color: C.cream },
  center: { textAlign: 'center' },
});
