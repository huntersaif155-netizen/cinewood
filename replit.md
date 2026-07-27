# Cinehood

A friend-group movie & TV rating app built with React Native + Expo.

## Stack
- **React Native 0.76 / Expo SDK 54** — mobile app (iOS & Android)
- **Firebase** — Auth (email/password) + Firestore (data)
- **Cloudinary** — thumbnail image hosting (free tier)
- **React Navigation** — bottom tabs + native stack

## How to run
The "Start application" workflow runs:
```
npx expo start --tunnel -c
```
This starts Expo with an ngrok tunnel so friends can connect from anywhere.

### Preview on your phone
1. Install **Expo Go** from the App Store / Play Store.
2. Watch the console for the `exp://...` tunnel URL (takes ~30–60 s on first run while Metro builds).
3. In Expo Go → "Enter URL manually" → paste the `exp://` link.

### Share with friends
Paste the same `exp://...` URL to anyone who has Expo Go installed — it works as long as the Repl is running.

## Secrets
| Secret | Purpose |
|---|---|
| `NGROK_AUTHTOKEN` | Your personal ngrok token — keeps the tunnel stable |

## Pre-configured services
- **Firebase** config is in `src/services/firebase.js` (already filled in)
- **Cloudinary** cloud name + upload preset are in `src/services/db.js` (already filled in)

## Project structure
```
App.js                  Entry point
src/
  screens/              HomeScreen, LoginScreen, SignupScreen,
                        AddContentScreen, ContentDetailScreen, ProfileScreen
  components/           RateModal, StarRating, GenreChips
  navigation/           RootNavigator (tabs + auth stack)
  services/             firebase.js, db.js (Cloudinary upload)
  theme/                theme.js (dark blue palette)
  data/                 genres.js
```

## User preferences
- Use ngrok tunnel (NGROK_AUTHTOKEN secret) for reliable sharing
