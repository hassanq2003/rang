import React from 'react';
import { Pressable, StyleSheet, Text, View } from 'react-native';
import { C, themed } from '../theme';

interface State {
  error: Error | null;
}

/** Catches unexpected render errors and shows a recovery screen instead of a blank app. */
export default class ErrorBoundary extends React.Component<{ children: React.ReactNode }, State> {
  state: State = { error: null };

  static getDerivedStateFromError(error: Error): State {
    return { error };
  }

  componentDidCatch(error: Error, info: React.ErrorInfo) {
    console.error('Rang crashed:', error, info.componentStack);
  }

  render() {
    if (!this.state.error) return this.props.children;
    return (
      <View style={styles.root}>
        <Text style={styles.icon}>🃏</Text>
        <Text style={styles.title}>Something went wrong</Text>
        <Text style={styles.body}>The game hit an unexpected error. Your account and history are safe.</Text>
        <Text style={styles.detail} numberOfLines={3}>{this.state.error.message}</Text>
        <Pressable style={[themed.button, styles.button]} onPress={() => this.setState({ error: null })}>
          <Text style={themed.buttonText}>BACK TO GAME</Text>
        </Pressable>
      </View>
    );
  }
}

const styles = StyleSheet.create({
  root: { flex: 1, backgroundColor: C.bg, alignItems: 'center', justifyContent: 'center', padding: 24, gap: 10 },
  icon: { fontSize: 56 },
  title: { color: C.goldLight, fontSize: 22, fontWeight: '900' },
  body: { color: C.cream, textAlign: 'center' },
  detail: { color: C.muted, fontSize: 12, textAlign: 'center' },
  button: { alignSelf: 'stretch', marginTop: 10 },
});
