## Group Members
- **Hassan Qureshi** — `23i3029`
- **Hamza Khan** — `23i3032`

---

<div align="center">

<img src="assets/splash.png" alt="Rang" width="300" />

# Rang

**Two real-time, 4-player card games, Rang and Thulla, for Android, iOS and the web.**
Two teams, a bid, one hidden trump card and a 13-trick battle, with online rooms, local Wi-Fi play and an offline AI mode.

![Expo](https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo&logoColor=white)
![React Native](https://img.shields.io/badge/React%20Native-0.88-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)
![Socket.io](https://img.shields.io/badge/Socket.io-4-010101?logo=socketdotio&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-Auth%20%2B%20Firestore-FFCA28?logo=firebase&logoColor=black)
![Tests](https://img.shields.io/badge/tests-28%20passing-2ea44f)

[🎬 Gameplay video](submission/video/rang-gameplay.mp4) · [📖 Project guide](details.md) · [🖼️ All screenshots](submission/screenshots)

</div>

---

## ✨ Features

| | |
|---|---|
| 🌐 **Online rooms** | Create a room, share its 4-digit code, and play with friends anywhere through a hosted Socket.io server. |
| 📶 **Same Wi-Fi** | Rooms created on your Wi-Fi show up for everyone on it. Tap to join; no IP addresses or PC server needed. |
| 🤖 **Against AI** | Fully offline, for both Rang and Thulla. |
| 🧑‍🎤 **Profile pictures** | Pick one of 50 logo badges; it shows next to your name at every table and in room lists. |
| 🃏 **Bidding Rang rules** | Bid 8–13 tricks, hide the rang face down, reveal it to trump, and win two tricks in a row to collect the middle pile. |
| ♠ **Thulla mode** | Follow suit or throw a *thulla*: the highest card picks up the whole trick. Empty your hand first; the last player holding cards loses. |
| 😂 **Emoji reactions** | Tap 😀 to send a reaction that floats over your seat for everyone. Bots react too. |
| 🎤 **Voice chat** | Hold to talk in online and Wi-Fi rooms; the clip plays for the rest of the table. |
| 🛡️ **Cheat-proof** | The server checks every move and sends each player only their own hand. |
| 🔁 **Robust multiplayer** | Auto-reconnect; a bot plays for anyone who leaves until they rejoin. 30-second turn timer, restart, play again. |
| 🔐 **Accounts & history** | Email sign-in with Firebase Auth; every finished game is saved to Firestore and shown with win stats. |
| ✨ **Wow factor at 60 fps** | Reanimated 4 + Gesture Handler 3 on the UI thread: swipe a card up to throw it, staggered deals, smooth hand reflow, a breathing gold table border on your turn, screen shake on a THULLA or rang reveal, confetti when you win, and haptics on every big moment. |
| 🎨 **Polished feel** | Animated splash, bid bubbles, card throws, trick pickups, middle-pile sweeps, Rang reveal, and synthesized sound effects. |

## 📱 Screenshots

<table>
  <tr>
    <td align="center"><img src="submission/screenshots/03-home-rang.png" width="200"/><br/><sub>Home: pick Rang or Thulla</sub></td>
    <td align="center"><img src="submission/screenshots/05-profile-pictures.png" width="200"/><br/><sub>50 profile pictures</sub></td>
    <td align="center"><img src="submission/screenshots/15-same-wifi-rooms.png" width="200"/><br/><sub>Same Wi-Fi: rooms found automatically</sub></td>
    <td align="center"><img src="submission/screenshots/16-lobby-avatars.png" width="200"/><br/><sub>Lobby with avatars</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="submission/screenshots/10-rang-bidding.png" width="200"/><br/><sub>Rang: bidding</sub></td>
    <td align="center"><img src="submission/screenshots/11-rang-hide-card.png" width="200"/><br/><sub>Rang: hide the rang card</sub></td>
    <td align="center"><img src="submission/screenshots/13-rang-revealed.png" width="200"/><br/><sub>Rang: reveal</sub></td>
    <td align="center"><img src="submission/screenshots/14-rang-result.png" width="200"/><br/><sub>Rang: result vs bid</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="submission/screenshots/06-thulla-deal.png" width="200"/><br/><sub>Thulla: Ace of Spades leads</sub></td>
    <td align="center"><img src="submission/screenshots/07-thulla-pickup.png" width="200"/><br/><sub>Thulla: THULLA! pickup</sub></td>
    <td align="center"><img src="submission/screenshots/08-thulla-result-emoji.png" width="200"/><br/><sub>Thulla: result + emoji tray</sub></td>
    <td align="center"><img src="submission/screenshots/17-online-thulla-voice-emoji.png" width="200"/><br/><sub>Online: emoji + hold to talk</sub></td>
  </tr>
</table>

> 🎬 **Watch a full game:** [submission/video/rang-gameplay.mp4](submission/video/rang-gameplay.mp4)

## 🎮 How to play

1. **Teams.** 4 players; partners sit opposite each other. Play goes clockwise. One 52-card deck, A high … 2 low, 13 tricks.
2. **Bid.** Everyone gets 5 cards. Looking only at those, each player passes or bids **8–13** tricks for their team (each bid must beat the last). The highest bidder is the **bidder**; if all pass, the first player bids 8.
3. **Hide the rang.** The bidder taps one card to place it **face down** — its suit is the **rang** (trump). Nobody else knows it, not even the partner. Everyone is then dealt up to 13.
4. **Play.** The bidder leads; **follow the led suit** if you can, otherwise play anything. While the rang is hidden, the highest card of the led suit wins.
5. **Reveal.** The bidder can reveal at any time; any player who can't follow suit can reveal on their turn. From then on **any rang beats any other suit** (even the 2 beats an Ace).
6. **Collect.** Before the reveal each trick goes straight to the winning team. After it, tricks pile up in the **middle** and are taken only when the **same player wins two tricks in a row**.
7. **Win.** The bidding team wins if it takes **at least its bid**; otherwise the defenders win.
### ♠ Thulla

1. Pick **♠ Thulla** on the home screen. 4 players, all 52 cards dealt, no teams and no trump.
2. Whoever holds the **Ace of Spades** leads it. On that first trick nobody can thulla; players without spades just discard.
3. **Follow the led suit** if you can. If everyone follows, the trick is discarded and the highest card leads next.
4. If you can't follow, throw any card: a **THULLA**. The trick stops at once, and the player with the highest card of the led suit **picks up every card on the table** and leads next.
5. Empty your hand and you're **safe**. The **last player still holding cards loses**.

## 🏗️ Architecture

```
 Expo app (Android / iOS / Web)                  Node.js + Socket.io (Railway)
 ┌──────────────────────────────┐   WebSocket   ┌───────────────────────────────┐
 │ Home → Online / Local / AI   │ ◄───────────► │ Rooms · seats · timers · bots │
 │ Animated table (RangScreen)  │  per-player   │ Validates every move with the │
 │ Offline AI (useLocalGame)    │     view      │ shared rules engine           │
 └──────────────┬───────────────┘               └───────────────────────────────┘
                │ Firebase JS SDK
                ▼
   Firebase Auth (email) · Cloud Firestore  users/{uid}/games
```

One pure TypeScript **rules engine** ([`src/game/rang.ts`](src/game/rang.ts)) powers the server, the offline AI mode and the unit tests.

## 🚀 Getting started

```bash
git clone https://github.com/hassanq2003/rang.git
cd rang
npm install
cp .env.example .env.local      # add your Firebase web config (optional; guests can still play)
npx expo start                  # press a (Android), i (iOS) or w (web)
```

| Command | What it does |
|---|---|
| `npm test` | Runs 28 rules unit tests |
| `npm run server` | Starts the game server on `:3000` (for local development) |
| `npx tsc --noEmit` | Type check |
| `npx expo lint` | Lint |
| `npx eas-cli@latest build -p android --profile preview` | Builds an installable **APK** |

## 🗂️ Project structure

```
App.tsx                       Root: ErrorBoundary → HomeScreen
src/
  game/rang.ts                Rules engine: deal, bidding, hidden rang, reveal, tricks, bots, views
  game/rang.test.ts           Unit tests
  game/thulla.ts              Thulla rules engine and bots (thulla.test.ts: tests)
  game/voice.ts               Push-to-talk recording and playback
  game/haptics.ts · profile.ts  Vibrations · saved profile picture
  components/fx.tsx           Reanimated effects: swipe cards, confetti, shake, glow, avatars
  screens/AvatarPicker.tsx    Choose one of 50 profile logos
  game/useLocalGame.ts        Offline vs-AI game loop
  game/history.ts             Save and load game history (Firestore)
  game/sounds.ts              Sound effects
  screens/HomeScreen.tsx      Splash, sign-in check, mode menu
  screens/AuthScreen.tsx      Email sign-in / sign-up / reset
  screens/RangScreen.tsx      Room forms, lobby, animated game table
  screens/HistoryScreen.tsx   Stats and past games
  components/ErrorBoundary.tsx
  firebase.ts · theme.tsx
server/index.ts               Socket.io game server
firestore.rules               Per-user security rules
```

See **[details.md](details.md)** for a file-by-file walkthrough and explanations of the key code.

## 🧰 Tech stack

Expo SDK 58 · React Native 0.88 · TypeScript · Reanimated 4 · Gesture Handler 3 · expo-haptics · React Native `Animated` · Socket.io · Node.js · Firebase Auth · Cloud Firestore · expo-audio · expo-splash-screen · EAS Build · Railway (Docker)

---

<div align="center"><sub>Built as a Mobile Application Development final project.</sub></div>
