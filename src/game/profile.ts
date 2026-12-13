import { useEffect, useState } from 'react';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { updateProfile, type User } from 'firebase/auth';
import { AVATARS } from '../components/fx';

const KEY = 'rang.avatar';
const PREFIX = 'avatar:';

const parse = (v: string | null | undefined): number | null => {
  const n = Number(String(v ?? '').replace(PREFIX, ''));
  return Number.isInteger(n) && n >= 0 && n < AVATARS.length ? n : null;
};

/**
 * The player's chosen profile logo (0–49). Signed-in players keep it on their
 * Firebase profile (photoURL "avatar:N") so it follows them to other devices;
 * guests keep it on this device.
 */
export function useAvatar(user: User | null | undefined) {
  const [stored, setStored] = useState<number | null>(null);
  const [picked, setPicked] = useState<number | null>(null);

  useEffect(() => {
    AsyncStorage.getItem(KEY)
      .then((v) => setStored(parse(v)))
      .catch(() => {});
  }, []);

  const avatar = picked ?? parse(user?.photoURL) ?? stored ?? 0;
  const choose = (id: number) => {
    setPicked(id);
    AsyncStorage.setItem(KEY, String(id)).catch(() => {});
    if (user) updateProfile(user, { photoURL: `${PREFIX}${id}` }).catch((e) => console.warn('Avatar save failed', e));
  };
  return { avatar, choose };
}
