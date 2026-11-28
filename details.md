# Rang — Project Guide & Viva Notes

Rang is a 4-player, 2-team trick-taking card game built with **Expo (React Native) + TypeScript**. It runs on Android, iOS and the web, and has three modes: **Online**, **Local room** and **Against AI**. Players can sign in with email (Firebase Authentication), and their game results are saved to **Cloud Firestore** and shown on a History screen.

- GitHub: https://github.com/hassanq2003/rang
- Online game server: https://rang-server-production.up.railway.app (Railway)
- Submission media: `submission/screenshots/`, `submission/video/`

---

## 1. How to play

**Teams.** 4 players sit around the table. Players opposite each other are partners (seats 1 & 3 vs 2 & 4). Play goes clockwise.

**Dealing and choosing Rang.**
1. One player is picked at random as the **Rang chooser** and gets 5 cards first.
2. Looking at those 5 cards, the chooser picks the **Rang** (trump) suit by tapping one of the four 10s.
3. The rest of the deck is dealt so everyone has 13 cards.

**Card ranking.** A K Q J 10 9 8 7 6 5 4 3 2. Any Rang card beats every non-Rang card.

**Playing a round.**
- The Rang chooser leads the first round; the winner of each round leads the next. The leader may lead any card.
- You **must follow the led suit** if you have it. (If Rang was led, that means you must play Rang if you have it.)
- If you have **none** of the led suit, you may play **any card** — Rang to try to win, or anything else.
- **Winner:** the highest Rang card if any Rang was played; otherwise the highest card of the led suit. Other suits can never win.

**Scoring — temporary and permanent piles.**
- The round's cards go to the winner's **temporary pile**.
- If a **different player** (even a teammate) wins the next round, the previous player's whole temporary pile **passes** to the new winner.
- When the **same player wins two rounds in a row**, their whole temporary pile plus that round go to their team's **permanent pile**. Then the count starts again (wins 3 and 4 make the next pair, and so on).
- At the end (13 rounds), only **permanent piles** count; leftover temporary cards are discarded. The team with more permanent cards wins; equal counts are a **draw**.
- Each team sees only its **own** piles (as face-down stacks, no numbers) until the game ends.

**Other features:** 30-second turn timer (the server auto-plays a legal card), Restart (two-tap confirm), Play again (Rang chooser rotates), bots fill empty seats, and a bot plays for anyone who leaves until they rejoin with the same name.

---

## 2. Architecture

```
 Phone / web app (Expo)                       Server (Node + Socket.io, Railway)
 ┌───────────────────────────┐   WebSocket   ┌────────────────────────────────┐
 │ HomeScreen → modes        │ ◄───────────► │ rooms, seats, timers, bots      │
 │ RangScreen (table UI)     │  'room' view  │ validates EVERY move with       │
 │ useLocalGame (offline AI) │  per player   │ src/game/rang.ts (same rules)   │
 └─────────┬─────────────────┘               └────────────────────────────────┘
           │ Firebase JS SDK
           ▼
 Firebase Auth (email/password) + Firestore users/{uid}/games
```

- **One rules engine** (`src/game/rang.ts`) is shared by the server, the offline AI mode and the unit tests.
- **The server is the only judge.** The client only sends intentions (`playCard`, `chooseRang`); the server checks them and sends each player a filtered **view** (`viewFor`) with only their own hand and their own team's piles, so a modified app cannot cheat or peek.
- **State is immutable:** every move returns a new `GameState` (`Result<GameState>` = ok or an error message), which makes reset/replay and testing simple.

---

## 3. Files

| File | Purpose |
|---|---|
| `App.tsx` | Root component: `ErrorBoundary` around `HomeScreen`. |
| `index.ts` | Registers `App` with Expo. |
| `app.json` | Expo config: name, Android package, dark UI, splash screen (`expo-splash-screen`), `expo-audio` plugin, EAS project id. |
| `eas.json` | EAS Build profiles; `preview` builds an **APK**. Sets server URL and Firebase config env vars. |
| `package.json` | Dependencies and scripts: `test`, `server`, `web`, … |
| `cards.ts` | Typed list of card images with static `require()` (Metro needs static asset paths). |
| `src/game/rang.ts` | **Rules engine** — deck, shuffle, dealing, `chooseRang`, `validatePlay`, `trickWinner`, `recordTrickWin` (piles/streaks), `computeResult`, bots, `viewFor`. No UI code. |
| `src/game/rang.test.ts` | 26 unit tests (`npm test`, Node's built-in test runner). |
| `src/game/useLocalGame.ts` | Offline vs-AI mode: runs the rules engine on the phone and drives the bots with timers. |
| `src/game/sounds.ts` | Sound effects (`expo-audio`) triggered by game-state changes. |
| `src/game/history.ts` | Builds a result record, saves it to Firestore, live-loads history. |
| `src/firebase.ts` | Firebase initialisation (Auth with persistent login, Firestore). |
| `src/theme.tsx` | Colours, themed panels/buttons, poster background, animated intro splash. |
| `src/components/ErrorBoundary.tsx` | Shows a recovery screen instead of a blank app if something crashes. |
| `src/screens/HomeScreen.tsx` | Splash → sign-in → mode menu (Online, Local room, Against AI, History). |
| `src/screens/AuthScreen.tsx` | Email sign-in, sign-up, password reset, guest mode. |
| `src/screens/RangScreen.tsx` | Network create/join form, lobby, and the animated game table (`Game`). |
| `src/screens/HistoryScreen.tsx` | Stats (played, wins, losses, draws, win %) and list of past games. |
| `server/index.ts` | Socket.io game server: rooms, joining/rejoining, bots, turn timer, restart, health check. |
| `Dockerfile`, `render.yaml` | Server deployment (Railway uses the Dockerfile). |
| `firestore.rules` | Security rules: users can only read/add their own games. |
| `scripts/make-sounds.mjs` | Generates the WAV sound effects. |
| `assets/` | Icons, poster, splash image, sounds. `Playing Cards/` holds the card art. |

---

## 4. Key code to explain

**Legal move check — `validatePlay` (`rang.ts`)**
```ts
if (ledSuit === null) return ok(true);              // leader: any card
const hasLed = hand.some((c) => c.suit === ledSuit);
if (hasLed && card.suit !== ledSuit) return fail('You must follow suit…');
return ok(true);                                    // void: any card
```

**Who wins a round — `cardStrength` / `trickWinner`**: Rang = 200 + rank, led suit = 100 + rank, anything else = 0; the highest strength wins.

**Piles — `recordTrickWin`**: if the winner changed, move the old streak player's temporary pile to the winner; on every 2nd consecutive win, move the winner's whole temporary pile plus this trick to the team's permanent pile.

**Hidden information — `viewFor`**: builds what one seat may see (own hand, legal card ids, hand counts, own team's pile counts; opponents' counts are `null` until the game ends).

**Server loop — `apply` + `schedule` (`server/index.ts`)**: apply a move with the rules engine → if invalid, emit `rejected` with the reason; if valid, save state, arm the next timer (human 30 s, bot/away 0.8 s), and broadcast each player's view.

**Animations — `MovingCard` (`RangScreen.tsx`)**: `Animated.ValueXY` springs a card from the player's side to the centre; after the round, cards wait, then fly to the winner's pile or the team pile. Pile stacks update only after the cards land (`useDelayed`).

**History — `Game` effect + `saveGame`**: when this client sees the phase change to `finished`, it writes `{outcome, ourScore, theirScore, mode, rang, partner, opponents, playedAt}` to `users/{uid}/games`.

---

## 5. Error handling & edge cases

- Illegal moves (wrong turn, not following suit, card not in hand, choosing Rang when not the chooser, game over) are rejected with a clear message; the message shakes and an error sound plays.
- Server unreachable → retry with a message; connection lost mid-game → "reconnecting" banner and automatic rejoin of the same seat.
- Duplicate name in a room, room full, invalid room number, not enough players → rejected with reasons.
- A player leaves → a bot plays for them until they rejoin; empty rooms are cleaned up after 2 minutes.
- Idle player → the 30 s timer auto-plays a legal card so the game never stalls.
- Firebase errors are shown in plain words (wrong password, email in use, weak password, no internet); guests can still play.
- Unexpected crash → `ErrorBoundary` recovery screen.

---

## 6. Commands

```bash
npm install                 # app dependencies
npx expo start              # run the app (Expo Go / web)
npm test                    # 26 rules unit tests
npm run server              # local game server on :3000 (Local room mode)
npx tsc --noEmit            # type check
npx expo lint               # lint
npx eas-cli@latest build -p android --profile preview   # build APK
```

---

## 7. Likely viva questions

- **Why a server instead of peer-to-peer?** One authoritative place to validate moves and hide hands; clients can't cheat.
- **How do players only see their own cards?** The server never sends full state — only `viewFor(state, seat)`.
- **How is the same logic used offline?** `useLocalGame` calls the same `rang.ts` functions on the device.
- **Why `require()` for card images?** Metro bundles only statically referenced assets.
- **How is state updated?** Pure functions return new state objects; React re-renders from the received view.
- **How is history secured?** Firestore rules allow each user to read/create only `users/{their uid}/games`, and saved games can't be edited.
- **What happens on a tie?** Equal permanent-pile counts → draw.
