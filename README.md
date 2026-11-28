<div align="center">

<img src="assets/splash.png" alt="Rang" width="300" />

# Rang

**A real-time, 4-player trump card game for Android, iOS and the web.**
Two teams, one secret trump suit and a 13-round battle, with online rooms, local Wi-Fi play and an offline AI mode.

![Expo](https://img.shields.io/badge/Expo-SDK%2058-000020?logo=expo&logoColor=white)
![React Native](https://img.shields.io/badge/React%20Native-0.88-61DAFB?logo=react&logoColor=black)
![TypeScript](https://img.shields.io/badge/TypeScript-6-3178C6?logo=typescript&logoColor=white)
![Socket.io](https://img.shields.io/badge/Socket.io-4-010101?logo=socketdotio&logoColor=white)
![Firebase](https://img.shields.io/badge/Firebase-Auth%20%2B%20Firestore-FFCA28?logo=firebase&logoColor=black)
![Tests](https://img.shields.io/badge/tests-26%20passing-2ea44f)

[🎬 Gameplay video](submission/video/rang-gameplay.mp4) · [📖 Project guide](details.md) · [🖼️ All screenshots](submission/screenshots)

</div>

---

## ✨ Features

| | |
|---|---|
| 🌐 **Online rooms** | Create a room, share its 4-digit code, and play with friends anywhere through a hosted Socket.io server. |
| 📶 **Local room** | Play on the same Wi-Fi against a server running on your PC. |
| 🤖 **Against AI** | Fully offline; you and a bot partner against two bots. |
| 🃏 **Real Rang rules** | Follow suit, trump with Rang, temporary piles that pass between players, and two wins in a row to bank cards. |
| 🛡️ **Cheat-proof** | The server checks every move and sends each player only their own hand. |
| 🔁 **Robust multiplayer** | Auto-reconnect; a bot plays for anyone who leaves until they rejoin. 30-second turn timer, restart, play again. |
| 🔐 **Accounts & history** | Email sign-in with Firebase Auth; every finished game is saved to Firestore and shown with win stats. |
| 🎨 **Polished feel** | Animated splash, dealing, card throws, round pickups, Rang reveal, and synthesized sound effects. |

## 📱 Screenshots

<table>
  <tr>
    <td align="center"><img src="submission/screenshots/03-home-menu.png" width="200"/><br/><sub>Home menu</sub></td>
    <td align="center"><img src="submission/screenshots/02-sign-in.png" width="200"/><br/><sub>Email sign-in</sub></td>
    <td align="center"><img src="submission/screenshots/13-online-lobby-room-code.png" width="200"/><br/><sub>Online lobby & room code</sub></td>
    <td align="center"><img src="submission/screenshots/05-choose-rang.png" width="200"/><br/><sub>Choosing Rang</sub></td>
  </tr>
  <tr>
    <td align="center"><img src="submission/screenshots/06-your-turn-legal-cards.png" width="200"/><br/><sub>Your turn: legal cards lift</sub></td>
    <td align="center"><img src="submission/screenshots/07-illegal-move-rejected.png" width="200"/><br/><sub>Illegal move explained</sub></td>
    <td align="center"><img src="submission/screenshots/08-pair-to-team-pile.png" width="200"/><br/><sub>Pair banked to team pile</sub></td>
    <td align="center"><img src="submission/screenshots/10-game-over-result.png" width="200"/><br/><sub>Game over</sub></td>
  </tr>
</table>

> 🎬 **Watch a full game:** [submission/video/rang-gameplay.mp4](submission/video/rang-gameplay.mp4)

## 🎮 How to play

1. **Teams.** 4 players; partners sit opposite each other. Play goes clockwise.
2. **Choose Rang.** A random player gets 5 cards and picks the trump suit (**Rang**) by tapping one of the four 10s. Everyone is then dealt up to 13 cards.
3. **Play a round.** The chooser leads. You must **follow the led suit** if you can; if you have none, play **any card**: throw Rang to win, or discard.
4. **Win the round.** The highest Rang card wins; if no Rang was played, the highest card of the led suit wins. (A K Q J 10 … 2)
5. **Bank the cards.** Round cards go to the winner's **temporary pile**. If someone else wins next, that pile **passes** to them. Win **two rounds in a row** to move everything you hold to your team's **permanent pile**.
6. **Win the game.** After 13 rounds, the team with more permanent cards wins. Leftover temporary cards don't count.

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
| `npm test` | Runs 26 rules unit tests |
| `npm run server` | Starts the game server on `:3000` (for **Local room**) |
| `npx tsc --noEmit` | Type check |
| `npx expo lint` | Lint |
| `npx eas-cli@latest build -p android --profile preview` | Builds an installable **APK** |

## 🗂️ Project structure

```
App.tsx                       Root: ErrorBoundary → HomeScreen
src/
  game/rang.ts                Rules engine: deal, legal moves, round winner, piles, bots, views
  game/rang.test.ts           Unit tests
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

Expo SDK 58 · React Native 0.88 · TypeScript · React Native `Animated` · Socket.io · Node.js · Firebase Auth · Cloud Firestore · expo-audio · expo-splash-screen · EAS Build · Railway (Docker)

---

<div align="center"><sub>Built as a Mobile Application Development final project.</sub></div>
