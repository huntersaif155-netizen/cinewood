import { Audio } from 'expo-av';

// Cache loaded sounds so we only download once per session
const _cache = {};

async function _play(key, uri) {
  try {
    if (!_cache[key]) {
      const { sound } = await Audio.Sound.createAsync({ uri }, { shouldPlay: false, volume: 0.6 });
      _cache[key] = sound;
    }
    await _cache[key].setPositionAsync(0);
    await _cache[key].playAsync();
  } catch {
    // Silent fail — haptics still fire even if sound is unavailable
  }
}

// Short UI pop — used when liking a comment
export function playLikeSound() {
  _play('like', 'https://assets.mixkit.co/sfx/preview/mixkit-light-button-2583.mp3');
}

// Positive chime — used when confirming a rating
export function playConfirmSound() {
  _play('confirm', 'https://assets.mixkit.co/sfx/preview/mixkit-achievement-bell-600.mp3');
}
