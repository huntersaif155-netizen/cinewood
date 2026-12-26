import { useEffect } from 'react';
import * as WebBrowser from 'expo-web-browser';
import * as Google from 'expo-auth-session/providers/google';
import { GoogleAuthProvider, signInWithCredential } from 'firebase/auth';
import { auth } from './firebase';

WebBrowser.maybeCompleteAuthSession();

const GOOGLE_WEB_CLIENT_ID = '1023364407522-qcn2b454n4kg7jt7rfb5rh9681i3lfqv.apps.googleusercontent.com';
const GOOGLE_ANDROID_CLIENT_ID = '1023364407522-vfku7kc5jesho1bdhd8d0p5gg2hrm6q6.apps.googleusercontent.com';

export function useGoogleSignIn(onError, onSuccess) {
  const [request, response, promptAsync] = Google.useAuthRequest({
    webClientId: GOOGLE_WEB_CLIENT_ID,
    androidClientId: GOOGLE_ANDROID_CLIENT_ID,
  });

  useEffect(() => {
    if (response?.type === 'success') {
      const { id_token } = response.params;
      const credential = GoogleAuthProvider.credential(id_token);
      signInWithCredential(auth, credential)
        .then((result) => onSuccess?.(result))
        .catch((err) => onError?.(err));
    } else if (response?.type === 'error') {
      onError?.(new Error('Google sign-in was cancelled or failed.'));
    }
  }, [response]);

  return { request, promptAsync };
}
