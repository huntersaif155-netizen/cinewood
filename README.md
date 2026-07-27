# Cinehood — friend group movie rating app

## What's already built
- Dark blue theme, 10-star rating (blue = earned, red = lost)
- Email/password sign up & login (Firebase Auth)
- Add content: name, thumbnail, year, tappable genre chips
- Thumbnails upload to Cloudinary so every friend can see them (Firebase Storage requires a paid Blaze plan now, so we use Cloudinary's free tier instead)
- Rate flow: stars → one-word / recommend choice / 250-word review, all skippable
- One rating per user per title, editable review afterward
- Reviews list per title + comments per review (social layer)
- Activity feed on the home screen ("Zara rated X 8/10")

## Already configured for you
- Firebase project "Cinehood" config is already filled in `src/services/firebase.js`
- Cloudinary cloud name + unsigned upload preset already filled in `src/services/db.js`

## Steps to run in Replit (no PC needed)

### 1. Import this zip into Replit
- Create a **blank/plain Repl** (Node.js template — NOT the AI "Agent" flow)
- Use "Import from zip" / upload option, and upload this entire zip

### 2. Install dependencies
In the Replit shell:
```
npm install
```
If it asks to install Replit's Node tools, type `y`.

### 3. Start the app with a tunnel
```
npx expo start --tunnel -c
```
- If asked to install `@expo/ngrok`, type `y`.
- If the tunnel fails or is unreliable, get your own free ngrok account at ngrok.com, copy your Authtoken, and add it as a Replit **Secret** named `NGROK_AUTHTOKEN` — this routes around Expo's shared, often-overloaded tunnel.

### 4. Preview on your phone
- Install **Expo Go** from the Play Store / App Store.
- Since you're likely on the same phone as Replit, use **"Enter URL manually"** in Expo Go and paste the `exp://...` link shown in the terminal (instead of scanning the QR).

### 5. Get your friends in
- Share the same running tunnel link while your Repl is live, or
- Later, create a real installable build with `eas build` so it doesn't depend on Replit staying open — ask when you're ready for that step.

## Known follow-ups worth doing next
1. **Firestore security rules** — currently in test mode (open read/write). Worth locking down before wider sharing.
2. **Restrict signup** to your friend group only (invite code or email allow-list).
3. **Loading indicators** on screens that fetch data.
4. **Prevent duplicate content entries.**
5. **Search/filter** on the home screen as the library grows.
