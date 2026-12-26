# Lottie animations

Used with the app's existing `lottie-react-native` install — see each
screen for how it's wired in (no new animation library added).

- `man-and-robot-workspace.json` — Cfinder's "thinking" overlay
  (`components/CfinderThinkingOverlay.js`), loops while a search runs.
- `deep-search.json` — IMDb/TMDb import screen's "importing" step
  (`screens/ImdbImportScreen.js`), loops while metadata is being fetched.

Both are self-contained vector animations — no external image or font
assets, verified before integrating.
