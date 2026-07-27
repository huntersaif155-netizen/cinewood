// 1. Go to https://console.firebase.google.com -> create a project (free).
// 2. In the project, add a "Web app" (even though this is mobile, Expo uses the web SDK).
// 3. Copy the config object Firebase gives you and paste it below.
// 4. In Firebase console: enable Authentication -> Email/Password sign-in method.
// 5. In Firebase console: create a Firestore database (start in test mode for now).

import { initializeApp } from 'firebase/app';
import { initializeAuth, getReactNativePersistence } from 'firebase/auth';
import { getFirestore } from 'firebase/firestore';
import AsyncStorage from '@react-native-async-storage/async-storage';

const firebaseConfig = {
  apiKey: 'AIzaSyBewOj8nhbFsVUXOpxPJryu2qi_dDtH_ZI',
  authDomain: 'cinehood-43d7a.firebaseapp.com',
  projectId: 'cinehood-43d7a',
  storageBucket: 'cinehood-43d7a.firebasestorage.app',
  messagingSenderId: '1023364407522',
  appId: '1:1023364407522:web:6a258c725821c94326bebb',
};

export const app = initializeApp(firebaseConfig);
export const auth = initializeAuth(app, {
  persistence: getReactNativePersistence(AsyncStorage),
});
export const db = getFirestore(app);
