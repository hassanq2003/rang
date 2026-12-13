# Rang — Project Guide & Viva Notes

Rang is a 4-player, 2-team trick-taking card game built with **Expo (React Native) + TypeScript**. It runs on Android, iOS and the web, and has three modes: **Online**, **Local room** and **Against AI**. Players can sign in with email (Firebase Authentication), and their game results are saved to **Cloud Firestore** and shown on a History screen.

- GitHub: https://github.com/hassanq2003/rang
- Online game server: https://rang-server-production.up.railway.app (Railway)
- Submission media: `submission/screenshots/`, `submission/video/`

---

## 1. How to play

**Teams.** 4 players sit around the table. Players opposite each other are partners (seats 1 & 3 vs 2 & 4). Play goes clockwise.

**Dealing and bidding.**
1. The dealer gives each player **5 cards**.
2. Looking only at those 5, each player (clockwise from the dealer's left) **passes** or **bids 8–13** tricks for their team; each bid must beat the last. Everyone bids once.
3. The highest bidder is the **bidder** (bidding team vs defending team). If all four pass, the first player becomes the bidder with **8**.

**Choosing the rang.** The bidder taps one of their cards to place it **face down**; its suit is the **rang** (trump). Nobody else knows it, not even the partner. The rest of the deck is dealt so everyone holds 13. The rang can't be changed.

**Card ranking.** A K Q J 10 9 8 7 6 5 4 3 2.

**Playing a trick.**
- The bidder leads first; the winner of each trick leads the next. You **must follow the led suit** if you can; otherwise play any card.
- **While the rang is hidden** the highest card of the led suit wins — other suits never win.

**Revealing the rang.**
- The **bidder** can reveal at any time. **Any player who can't follow the led suit** can reveal on their turn. (A bidder down to only the hidden card must reveal.)
- After the reveal the hidden card goes back to the bidder's hand and **every rang card beats every other suit** (even the 2 beats an Ace); the highest rang wins.

**Collecting tricks.**
- **Before the reveal** each trick goes straight to the winning team.
- **After the reveal** won tricks pile up in the **middle**. They are collected only when the **same player wins two tricks in a row** — that player's team takes every trick in the middle. Tricks left in the middle at the end count for nobody.

**Winning.** The bidding team wins if its tricks are **at least its bid**; otherwise the defenders win.

**Tips.** Bid 8 only with two high cards in one suit; defenders should force a reveal; count the trumps played.
**Thulla mode (`src/game/thulla.ts`).** 4 players, no teams. All cards are dealt and the Ace of Spades leads (no thulla on that first trick). Follow suit; if everyone follows, the trick is discarded and the highest card leads. A player who can't follow throws any card, a **thulla**: the trick stops and the highest card of the led suit picks up all the cards and leads. Empty hands are safe; the last player holding cards loses. Each room has one game type, chosen when it is created.

**Emojis and voice.** 😀 opens 12 reactions; the server relays `emoji` to the room and each one floats over the sender's seat. In online and local rooms, **Hold to talk** records a short mono AAC clip (`expo-audio` recorder, max 15 s). The server relays it as base64 (`voice`) to the other players, whose clips play one after another while a 🔊 badge marks the speaker.

**Same Wi-Fi rooms.** No IP addresses or PC server. A room created in Same Wi-Fi mode is tagged with the creator's public network: the first `x-forwarded-for` address behind Railway's proxy, using the whole IPv4 address or the IPv6 /64 prefix. Phones on the same Wi-Fi share that address, so the server's `listRooms` reply (polled every 3 s) shows each player only the rooms on their own network.

**Profile pictures.** 50 logo badges (`AVATARS` in `components/fx.tsx`). A signed-in player's choice is saved on their Firebase profile (`photoURL = "avatar:N"`), and a guest's in AsyncStorage. It is sent when joining a room and shown at the table and in room lists.

**Effects at 60 fps.** `components/fx.tsx` uses Reanimated 4 shared values and Gesture Handler 3 hooks, so animations run on the UI thread:
- `SwipeCard`: tap, or drag up past 46 px, to play. Cards deal in with a stagger and reflow with `LinearTransition`.
- `FxTable`: the gold border breathes on your turn, and the table shakes on a thulla or rang reveal.
- `Confetti`: 60 particles when you win.

`game/haptics.ts` vibrates alongside every sound effect.

**Safe areas.** The app is wrapped in `SafeAreaProvider`, and every screen uses `SafeAreaView` from `react-native-safe-area-context`, so no button sits under the camera notch, the status bar or the gesture bar.

**Other features:** 30-second turn timer (the server auto-plays a legal card), Restart (two-tap confirm), Play again (the deal rotates), bots fill empty seats, and a bot plays for anyone who leaves until they rejoin with the same name.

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
- **The server is the only judge.** The client only sends intentions (`bid`, `chooseRang`, `reveal`, `playCard`); the server checks them and sends each player a filtered **view** (`viewFor`) with only their own hand, and the rang only if they are the bidder or it has been revealed, so a modified app cannot cheat or peek.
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
| `src/game/rang.ts` | **Rules engine** — deck, shuffle, dealing, `placeBid`, `chooseRang` (hide a card), `reveal`/`canReveal`, `validatePlay`, `trickWinner`, `playCard` (team tricks / middle pile / streaks), `computeResult`, bots (`botStep`), `viewFor`. No UI code. |
| `src/game/rang.test.ts` | 28 unit tests (`npm test`, Node's built-in test runner). |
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

**Who wins a trick — `cardStrength` / `trickWinner`**: rang = 200 + rank (only once revealed — before that `rang` is passed as `null`), led suit = 100 + rank, anything else = 0; the highest strength wins.

**Collecting — `playCard`**: before the reveal, `teamTricks[team] += 1`. After it, `pot += 1` and the winner's streak grows (or restarts at 1 for a new winner); on every 2nd consecutive win the whole `pot` moves to that team.

**Bidding — `placeBid`**: one round of 4 bids, each 8–13 and higher than the last, or pass; all-pass → first player bids 8.

**Hidden information — `viewFor`**: builds what one seat may see (own hand, legal card ids, hand counts, bids, trick counts, the rang only for the bidder until revealed, and `canReveal`).

**Server loop — `apply` + `schedule` (`server/index.ts`)**: apply a move with the rules engine → if invalid, emit `rejected` with the reason; if valid, save state, arm the next timer (human 30 s, bot/away 0.8 s), and broadcast each player's view.

**Animations — `MovingCard` (`RangScreen.tsx`)**: `Animated.ValueXY` springs a card from the player's side to the centre; after the round, cards wait, then fly to the winning team's pile, or to the middle pile after the reveal; a second win in a row sweeps the middle pile to the team. Pile stacks update only after the cards land (`useDelayed`).

**History — `Game` effect + `saveGame`**: when this client sees the phase change to `finished`, it writes `{outcome, ourScore, theirScore (tricks), bid, weBid, mode, rang, partner, opponents, playedAt}` to `users/{uid}/games`.

---

## 5. Error handling & edge cases

- Illegal moves (wrong turn, not following suit, card not in hand, bidding too low or out of turn, hiding the rang when not the bidder, revealing when you can follow suit, game over) are rejected with a clear message; the message shakes and an error sound plays.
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
npm test                    # 28 rules unit tests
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
- **Can there be a draw?** No — the bidding team either makes its bid or the defenders win.
- **How is the rang kept secret online?** The server keeps it; `viewFor` sends `rang: null` to everyone but the bidder until it is revealed.
