// Push-to-talk voice chat: hold the mic button to record a short clip, release
// to send it through the game server; other players' clips play one after another.
import { useCallback, useEffect, useRef, useState } from 'react';
import { Platform } from 'react-native';
import { createAudioPlayer, requestRecordingPermissionsAsync, setAudioModeAsync, useAudioRecorder, RecordingPresets, type RecordingOptions } from 'expo-audio';
import { File, Paths } from 'expo-file-system';

export interface VoiceClip {
  seat: number;
  data: string; // base64
  mime: string;
  id: string;
}

/** Mono AAC (.m4a) at a speech bitrate: small enough to relay and plays on Android, iOS and web. */
const OPTIONS: RecordingOptions = { ...RecordingPresets.HIGH_QUALITY, numberOfChannels: 1, sampleRate: 22050, bitRate: 32000 };
const MAX_MS = 15_000;
const MIN_MS = 400;

export type TalkState = 'idle' | 'recording' | 'sending' | 'denied';

async function toBase64(uri: string): Promise<{ data: string; mime: string }> {
  if (Platform.OS === 'web') {
    const blob = await (await fetch(uri)).blob();
    const url = await new Promise<string>((resolve, reject) => {
      const r = new FileReader();
      r.onload = () => resolve(String(r.result));
      r.onerror = () => reject(r.error);
      r.readAsDataURL(blob);
    });
    return { data: url.slice(url.indexOf(',') + 1), mime: blob.type || 'audio/webm' };
  }
  return { data: await new File(uri).base64(), mime: 'audio/mp4' };
}

/** Recorder for the hold-to-talk button. `send` receives the finished clip. */
export function usePushToTalk(send: (clip: { data: string; mime: string }) => void) {
  const recorder = useAudioRecorder(OPTIONS);
  const [state, setState] = useState<TalkState>('idle');
  const recording = useRef(false);
  const startedAt = useRef(0);
  const limit = useRef<ReturnType<typeof setTimeout> | null>(null);

  const stop = useCallback(async () => {
    if (!recording.current) return;
    recording.current = false;
    if (limit.current) clearTimeout(limit.current);
    try {
      await recorder.stop();
      await setAudioModeAsync({ allowsRecording: false, playsInSilentMode: true });
      const uri = recorder.uri;
      if (!uri || Date.now() - startedAt.current < MIN_MS) return setState('idle');
      setState('sending');
      send(await toBase64(uri));
    } catch (e) {
      console.warn('Voice clip failed', e);
    }
    setState('idle');
  }, [recorder, send]);

  const start = useCallback(async () => {
    if (recording.current) return;
    try {
      const perm = await requestRecordingPermissionsAsync();
      if (!perm.granted) return setState('denied');
      await setAudioModeAsync({ allowsRecording: true, playsInSilentMode: true });
      await recorder.prepareToRecordAsync();
      recorder.record();
      recording.current = true;
      startedAt.current = Date.now();
      setState('recording');
      limit.current = setTimeout(() => void stop(), MAX_MS);
    } catch (e) {
      console.warn('Microphone unavailable', e);
      setState('denied');
    }
  }, [recorder, stop]);

  useEffect(() => () => void (recording.current && recorder.stop().catch(() => {})), [recorder]);
  return { state, start, stop };
}

/** A queue that plays clips one after another and reports the seat that is talking. */
function createPlayback(onSpeaking: (seat: number | null) => void) {
  const queue: VoiceClip[] = [];
  let busy = false;
  const next = () => {
    const clip = queue.shift();
    if (!clip) {
      busy = false;
      onSpeaking(null);
      return;
    }
    busy = true;
    onSpeaking(clip.seat);
    let uri = `data:${clip.mime};base64,${clip.data}`;
    try {
      if (Platform.OS !== 'web') {
        const f = new File(Paths.cache, `voice-${clip.id}.m4a`);
        f.write(clip.data, { encoding: 'base64' });
        uri = f.uri;
      }
      const player = createAudioPlayer({ uri });
      let finished = false;
      const done = () => {
        if (finished) return;
        finished = true;
        clearTimeout(safety);
        player.remove();
        next();
      };
      const safety = setTimeout(done, MAX_MS + 2000);
      player.addListener('playbackStatusUpdate', (s) => s.didJustFinish && done());
      player.play();
    } catch (e) {
      console.warn('Voice playback failed', e);
      next();
    }
  };
  return (clip: VoiceClip) => {
    queue.push(clip);
    if (!busy) next();
  };
}

/** Plays incoming clips in order and reports whose clip is playing. */
export function useVoicePlayback() {
  const [speaking, setSpeaking] = useState<number | null>(null);
  const [play] = useState(() => createPlayback(setSpeaking));
  return { speaking, play };
}
