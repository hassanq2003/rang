import { useEffect, useState } from 'react';
import {
  botStep,
  chooseRang,
  nextSeat,
  placeBid,
  playCard,
  reveal,
  startGame,
  viewFor,
  type BidValue,
  type GameState,
  type Result,
  type Seat,
} from './rang';

const BOT_MS = 800;
const AFTER_TRICK_MS = 1800;
const ME: Seat = 0;

/** Offline game against 3 bots, run entirely on the device. Mirrors the server's room payload. */
export function useLocalGame(name: string) {
  const [game, setGame] = useState<GameState>(() => startGame());
  const [message, setMessage] = useState<string | null>(null);

  const apply = (move: (g: GameState) => Result<GameState>) =>
    setGame((g) => {
      const r = move(g);
      if (!r.ok) {
        setMessage(r.error);
        return g;
      }
      setMessage(null);
      return r.value;
    });

  // Bots act when it's their turn (bidding, hiding the rang, or playing).
  useEffect(() => {
    if (game.phase === 'finished' || game.turn === ME) return;
    const pause = game.trick.length === 0 && game.lastTrick ? AFTER_TRICK_MS : 0;
    const t = setTimeout(() => apply(botStep), BOT_MS + pause);
    return () => clearTimeout(t);
  }, [game]);

  const emit = (event: string, payload: object = {}) => {
    const p = payload as { bid?: BidValue; cardId?: string };
    if (event === 'bid') apply((g) => placeBid(g, ME, p.bid === 'pass' ? 'pass' : Number(p.bid)));
    else if (event === 'chooseRang') apply((g) => chooseRang(g, ME, String(p.cardId)));
    else if (event === 'reveal') apply((g) => reveal(g, ME));
    else if (event === 'playCard') apply((g) => playCard(g, ME, String(p.cardId)));
    else if (event === 'playAgain' || event === 'restart') setGame((g) => startGame(Math.random, nextSeat(g.dealer)));
  };

  const room = {
    roomId: 'vs AI',
    seat: ME,
    players: [name || 'You', 'Bot West', 'Bot Partner', 'Bot East'].map((n, i) => ({ name: n, connected: true, bot: i > 0 })),
    game: viewFor(game, ME),
    turnMsLeft: null,
    deadlineAt: null,
  };
  return { room, message, emit };
}
