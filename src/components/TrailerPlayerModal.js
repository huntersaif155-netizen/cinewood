import React, { useState, useEffect } from 'react';
import { Modal, View, Text, ActivityIndicator, TouchableOpacity, Linking, StyleSheet } from 'react-native';
import { WebView } from 'react-native-webview';
import * as ScreenOrientation from 'expo-screen-orientation';
import { X, Youtube } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { TYPOGRAPHY } from '../theme/tokens';

// Plays a trailer inside the app via YouTube's iframe embed — no API key,
// no quota, same free embed mechanism as the youtube.com/embed/<id> URL
// you'd get from copy-pasting into any website.
//
// Three things had to be right together:
//   1. Genuinely embedded (an <iframe> inside an HTML page), not a
//      WebView navigating straight to the embed URL as a top-level
//      request.
//   2. A real `baseUrl` on the HTML source, so the WebView has an actual
//      origin instead of null/about:blank — YouTube's embed player
//      refuses to play without one.
//   3. That origin must NOT be youtube.com itself. Real embeds use the
//      embedding site's own domain; claiming to *be* youtube.com is what
//      caused "Video unavailable" (a stricter rejection than 153) once
//      baseUrl was set to youtube.com — YouTube's backend treats a
//      same-origin embed of itself as suspicious and blocks it outright.
//      APP_ORIGIN below doesn't need to resolve to anything real; the
//      WebView never makes a network request to it, it's only used to
//      construct the Origin header for the iframe's playback request.
const APP_ORIGIN = 'https://app.cinewood.local';

function buildEmbedHtml(trailerKey) {
  return `<!DOCTYPE html>
<html>
<head>
<meta name="viewport" content="width=device-width, initial-scale=1, maximum-scale=1, user-scalable=no">
<style>html,body{margin:0;padding:0;background:#000;height:100%;overflow:hidden}
.wrap{position:relative;width:100%;height:100%}
iframe{position:absolute;top:0;left:0;width:100%;height:100%;border:0}</style>
</head>
<body>
<div class="wrap">
<iframe
  src="https://www.youtube.com/embed/${trailerKey}?autoplay=1&playsinline=1&modestbranding=1&rel=0&origin=${APP_ORIGIN}"
  allow="autoplay; encrypted-media; picture-in-picture"
  allowfullscreen
></iframe>
</div>
</body>
</html>`;
}

// `autoplay=1` needs `mediaPlaybackRequiresUserAction={false}` below to
// actually take effect on both platforms; `playsinline=1` keeps it inside
// this view on iOS instead of forcing the OS fullscreen player immediately.
export default function TrailerPlayerModal({ visible, trailerKey, onClose }) {
  const [loading, setLoading] = useState(true);
  const [errored, setErrored] = useState(false);

  // Was locked to whatever orientation the rest of the app uses (portrait),
  // so physically rotating the phone while a trailer played did nothing —
  // the video stayed portrait-sized no matter what. Unlocking while this
  // modal is open lets the OS actually rotate to landscape when the user
  // turns their phone, filling the screen with the video the way YouTube
  // itself would; locking back to portrait on close restores the rest of
  // the app to how it was before this screen touched orientation at all.
  useEffect(() => {
    if (visible) {
      ScreenOrientation.unlockAsync().catch(() => {});
      return () => {
        ScreenOrientation.lockAsync(ScreenOrientation.OrientationLock.PORTRAIT_UP).catch(() => {});
      };
    }
  }, [visible]);

  const handleClose = () => {
    Haptics.selectionAsync();
    setLoading(true); // reset so the next open shows the spinner again, not a stale frame
    setErrored(false);
    onClose();
  };

  const openInYoutube = () => {
    Haptics.selectionAsync();
    Linking.openURL(`https://www.youtube.com/watch?v=${trailerKey}`);
  };

  if (!trailerKey) return null;

  return (
    <Modal visible={visible} animationType="slide" onRequestClose={handleClose} presentationStyle="fullScreen">
      <View style={styles.container}>
        {!errored && (
          <WebView
            key={trailerKey}
            originWhitelist={['*']}
            source={{ html: buildEmbedHtml(trailerKey), baseUrl: APP_ORIGIN }}
            style={styles.webview}
            allowsFullscreenVideo
            allowsInlineMediaPlayback
            mediaPlaybackRequiresUserAction={false}
            javaScriptEnabled
            domStorageEnabled
            mixedContentMode="always"
            onLoadEnd={() => setLoading(false)}
            onError={() => { setLoading(false); setErrored(true); }}
            onHttpError={() => { setLoading(false); setErrored(true); }}
            startInLoadingState={false}
          />
        )}
        {loading && !errored && (
          <View style={styles.loadingOverlay} pointerEvents="none">
            <ActivityIndicator size="large" color="#fff" />
          </View>
        )}
        {errored && (
          // The in-app player can't win every case — some trailers are
          // embed-restricted by their uploader, which no client-side fix
          // works around, and that's a real (if less common) situation
          // distinct from the origin-header bugs fixed above. Rather than
          // a stuck black screen, hand off to the YouTube app/browser,
          // same as the old standalone "Watch Trailer" button used to.
          <View style={styles.errorOverlay}>
            <Youtube size={40} color="#fff" style={{ opacity: 0.8 }} />
            <Text style={styles.errorText}>This trailer can't play in-app.</Text>
            <TouchableOpacity onPress={openInYoutube} style={styles.errorBtn}>
              <Text style={styles.errorBtnText}>Watch on YouTube</Text>
            </TouchableOpacity>
          </View>
        )}
        <TouchableOpacity style={styles.closeBtn} onPress={handleClose} hitSlop={{ top: 12, bottom: 12, left: 12, right: 12 }}>
          <X size={22} color="#fff" />
        </TouchableOpacity>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: '#000', justifyContent: 'center' },
  webview: { flex: 1, backgroundColor: '#000' },
  loadingOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center', justifyContent: 'center', backgroundColor: '#000',
  },
  errorOverlay: {
    ...StyleSheet.absoluteFillObject,
    alignItems: 'center', justifyContent: 'center', backgroundColor: '#000', gap: 14, paddingHorizontal: 32,
  },
  errorText: { color: '#fff', ...TYPOGRAPHY.bodyBold, textAlign: 'center' },
  errorBtn: {
    backgroundColor: '#fff', borderRadius: 999, paddingVertical: 12, paddingHorizontal: 24, marginTop: 6,
  },
  errorBtnText: { color: '#000', ...TYPOGRAPHY.bodySmallBold },
  closeBtn: {
    position: 'absolute', top: 48, right: 16,
    width: 36, height: 36, borderRadius: 18,
    alignItems: 'center', justifyContent: 'center',
    backgroundColor: 'rgba(0,0,0,0.55)',
  },
});
