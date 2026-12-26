import React, { useState, useRef, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, Animated,
  KeyboardAvoidingView, Platform, ScrollView, ActivityIndicator, Linking,
} from 'react-native';
import { Mail, Lock, Eye, EyeOff, CheckSquare, Square, Check } from 'lucide-react-native';
import { signInWithEmailAndPassword, sendPasswordResetEmail } from 'firebase/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { auth } from '../services/firebase';
import { useThemeColors } from '../theme/palette';
import { shadow, TYPOGRAPHY } from '../theme/tokens';
import { useGoogleSignIn } from '../services/googleAuth';
import { rememberAccount } from '../services/accountSwitcher';
import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from '../config/legal';

const REMEMBER_KEY = 'cinewood_remember_email';

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function friendlyAuthError(code) {
  switch (code) {
    case 'auth/invalid-email': return 'That email address looks invalid.';
    case 'auth/user-not-found':
    case 'auth/wrong-password':
    case 'auth/invalid-credential': return 'Incorrect email or password.';
    case 'auth/too-many-requests': return 'Too many attempts. Try again in a bit.';
    case 'auth/network-request-failed': return 'Network error. Check your connection.';
    default: return 'Something went wrong. Please try again.';
  }
}

export default function LoginScreen({ navigation }) {
  const colors = useThemeColors();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [rememberMe, setRememberMe] = useState(false);
  const [loading, setLoading] = useState(false);
  const [success, setSuccess] = useState(false);
  const [errors, setErrors] = useState({});
  const [formError, setFormError] = useState('');
  const [infoMessage, setInfoMessage] = useState('');
  const [googleLoading, setGoogleLoading] = useState(false);

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const slideAnim = useRef(new Animated.Value(16)).current;
  const successScale = useRef(new Animated.Value(0)).current;
  const buttonScale = useRef(new Animated.Value(1)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 450, useNativeDriver: true }),
      Animated.timing(slideAnim, { toValue: 0, duration: 450, useNativeDriver: true }),
    ]).start();

    AsyncStorage.getItem(REMEMBER_KEY).then((saved) => {
      if (saved) {
        setEmail(saved);
        setRememberMe(true);
      }
    });
  }, []);

  const validate = () => {
    const next = {};
    if (!email.trim()) next.email = 'Email is required.';
    else if (!isValidEmail(email)) next.email = 'Enter a valid email address.';
    if (!password) next.password = 'Password is required.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleLogin = async () => {
    setFormError('');
    setInfoMessage('');
    if (!validate()) return;

    Animated.sequence([
      Animated.timing(buttonScale, { toValue: 0.96, duration: 90, useNativeDriver: true }),
      Animated.timing(buttonScale, { toValue: 1, duration: 90, useNativeDriver: true }),
    ]).start();

    setLoading(true);
    try {
      const cred = await signInWithEmailAndPassword(auth, email.trim(), password);
      await AsyncStorage.setItem(REMEMBER_KEY, rememberMe ? email.trim() : '');
      rememberAccount({
        uid: cred.user.uid,
        email: cred.user.email,
        name: cred.user.displayName,
        photoURL: cred.user.photoURL,
        authType: 'password',
        password,
      }).catch(() => {});
      setSuccess(true);
      Animated.spring(successScale, { toValue: 1, useNativeDriver: true, speed: 20 }).start();
      // RootNavigator's onAuthStateChanged listener handles the actual screen switch
    } catch (err) {
      setFormError(friendlyAuthError(err.code));
      setLoading(false);
    }
  };

  const handleForgotPassword = async () => {
    setFormError('');
    setInfoMessage('');
    if (!email.trim() || !isValidEmail(email)) {
      setErrors((e) => ({ ...e, email: 'Enter your email above first.' }));
      return;
    }
    try {
      await sendPasswordResetEmail(auth, email.trim());
      setInfoMessage('Password reset link sent — check your inbox.');
    } catch (err) {
      setFormError(friendlyAuthError(err.code));
    }
  };

  const { promptAsync: googlePromptAsync } = useGoogleSignIn((err) => {
    setFormError(err.code ? friendlyAuthError(err.code) : err.message);
    setGoogleLoading(false);
  });

  const handleGoogleSignIn = async () => {
    setFormError('');
    setInfoMessage('');
    setGoogleLoading(true);
    const result = await googlePromptAsync();
    if (result.type !== 'success') setGoogleLoading(false);
  };

  return (
    <KeyboardAvoidingView
      style={{ flex: 1, backgroundColor: colors.bg }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView
        contentContainerStyle={[styles.container, { backgroundColor: colors.bg }]}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        <Animated.View style={{ opacity: fadeAnim, transform: [{ translateY: slideAnim }] }}>
          <Text style={[styles.brand, { color: colors.text }]}>
            Cine<Text style={{ color: colors.primary }}>wood</Text>
          </Text>
          <Text style={{ ...TYPOGRAPHY.headingXL, color: colors.text }}>Welcome back</Text>
          <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito', marginBottom: 24 }}>
            Sign in to rate and talk cinema.
          </Text>

          <Text style={[styles.label, { color: colors.textSecondary }]}>Email</Text>
          <View style={[styles.inputRow, { backgroundColor: colors.surface, borderColor: errors.email ? colors.lost : colors.border }]}>
            <Mail size={18} color={colors.textSecondary} />
            <TextInput
              style={[styles.input, { color: colors.text }]}
              placeholder="you@example.com"
              placeholderTextColor={colors.textSecondary}
              autoCapitalize="none"
              autoCorrect={false}
              keyboardType="email-address"
              value={email}
              onChangeText={(v) => { setEmail(v); if (errors.email) setErrors((e) => ({ ...e, email: null })); }}
            />
          </View>
          {errors.email && <Text style={[styles.fieldError, { color: colors.lost }]}>{errors.email}</Text>}

          <Text style={[styles.label, { color: colors.textSecondary, marginTop: 16 }]}>Password</Text>
          <View style={[styles.inputRow, { backgroundColor: colors.surface, borderColor: errors.password ? colors.lost : colors.border }]}>
            <Lock size={18} color={colors.textSecondary} />
            <TextInput
              style={[styles.input, { color: colors.text }]}
              placeholder="Your password"
              placeholderTextColor={colors.textSecondary}
              secureTextEntry={!showPassword}
              value={password}
              onChangeText={(v) => { setPassword(v); if (errors.password) setErrors((e) => ({ ...e, password: null })); }}
            />
            <TouchableOpacity onPress={() => setShowPassword((s) => !s)} hitSlop={8}>
              {showPassword ? <EyeOff size={18} color={colors.textSecondary} /> : <Eye size={18} color={colors.textSecondary} />}
            </TouchableOpacity>
          </View>
          {errors.password && <Text style={[styles.fieldError, { color: colors.lost }]}>{errors.password}</Text>}

          <View style={styles.rowBetween}>
            <TouchableOpacity style={styles.rememberRow} onPress={() => setRememberMe((r) => !r)} hitSlop={8}>
              {rememberMe ? (
                <CheckSquare size={18} color={colors.primary} />
              ) : (
                <Square size={18} color={colors.textSecondary} />
              )}
              <Text style={[styles.rememberText, { color: colors.textSecondary }]}>Remember me</Text>
            </TouchableOpacity>
            <TouchableOpacity onPress={handleForgotPassword} hitSlop={8}>
              <Text style={[styles.link, { color: colors.primary }]}>Forgot password?</Text>
            </TouchableOpacity>
          </View>

          {!!formError && <Text style={[styles.formError, { color: colors.lost }]}>{formError}</Text>}
          {!!infoMessage && <Text style={[styles.formInfo, { color: colors.success }]}>{infoMessage}</Text>}

          <Animated.View style={{ transform: [{ scale: buttonScale }] }}>
            <TouchableOpacity
              style={[styles.button, { backgroundColor: colors.primary }, shadow(colors, 'card'), loading && styles.buttonDisabled]}
              onPress={handleLogin}
              disabled={loading}
              activeOpacity={0.85}
            >
              {loading ? (
                <ActivityIndicator color="#fff" />
              ) : success ? (
                <Animated.View style={{ transform: [{ scale: successScale }] }}>
                  <Check size={20} color="#fff" />
                </Animated.View>
              ) : (
                <Text style={styles.buttonText}>Sign In</Text>
              )}
            </TouchableOpacity>
          </Animated.View>

          <View style={styles.dividerRow}>
            <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
            <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption }}>or</Text>
            <View style={[styles.dividerLine, { backgroundColor: colors.border }]} />
          </View>

          <TouchableOpacity
            style={[styles.googleButton, { backgroundColor: colors.surface, borderColor: colors.border }, googleLoading && styles.buttonDisabled]}
            onPress={handleGoogleSignIn}
            disabled={googleLoading}
            activeOpacity={0.85}
          >
            {googleLoading ? (
              <ActivityIndicator color={colors.text} />
            ) : (
              <>
                <Text style={{ fontSize: 16, fontFamily: 'Nunito-Bold', color: colors.text }}>G</Text>
                <Text style={[styles.googleButtonText, { color: colors.text }]}>Continue with Google</Text>
              </>
            )}
          </TouchableOpacity>

          <TouchableOpacity onPress={() => navigation.navigate('Signup')} style={{ marginTop: 24, alignSelf: 'center' }}>
            <Text style={{ color: colors.textSecondary, fontFamily: 'Nunito' }}>
              No account? <Text style={[styles.link, { color: colors.primary }]}>Create one</Text>
            </Text>
          </TouchableOpacity>

          <View style={styles.termsRow}>
            <Text style={[styles.termsText, { color: colors.textSecondary }]}>By continuing you agree to our </Text>
            <TouchableOpacity onPress={() => Linking.openURL(TERMS_OF_SERVICE_URL)}>
              <Text style={[styles.termsLink, { color: colors.primary }]}>Terms</Text>
            </TouchableOpacity>
            <Text style={[styles.termsText, { color: colors.textSecondary }]}> and </Text>
            <TouchableOpacity onPress={() => Linking.openURL(PRIVACY_POLICY_URL)}>
              <Text style={[styles.termsLink, { color: colors.primary }]}>Privacy Policy</Text>
            </TouchableOpacity>
          </View>
        </Animated.View>
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

const styles = StyleSheet.create({
  container: { flexGrow: 1, padding: 24, justifyContent: 'center' },
  brand: { fontSize: 22, fontFamily: 'Fredoka-SemiBold', marginBottom: 16, letterSpacing: -0.3 },
  label: { fontSize: 13, marginBottom: 4, fontFamily: 'Nunito' },
  inputRow: {
    flexDirection: 'row',
    alignItems: 'center',
    gap: 8,
    borderWidth: 1,
    borderRadius: 16,
    paddingHorizontal: 16,
  },
  input: { flex: 1, paddingVertical: 16, fontFamily: 'Nunito' },
  fieldError: { fontSize: 12, marginTop: 4, fontFamily: 'Nunito' },
  rowBetween: {
    flexDirection: 'row', justifyContent: 'space-between', alignItems: 'center',
    marginTop: 16, marginBottom: 8,
  },
  rememberRow: { flexDirection: 'row', alignItems: 'center', gap: 4 },
  rememberText: { ...TYPOGRAPHY.caption },
  link: { ...TYPOGRAPHY.captionBold },
  formError: { fontSize: 13, marginBottom: 8, fontFamily: 'Nunito' },
  formInfo: { fontSize: 13, marginBottom: 8, fontFamily: 'Nunito' },
  button: {
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 8,
    minHeight: 50,
  },
  buttonDisabled: { opacity: 0.7 },
  buttonText: { color: '#fff', fontFamily: 'Nunito-Bold', fontSize: 16 },
  dividerRow: { flexDirection: 'row', alignItems: 'center', marginTop: 24, gap: 8 },
  dividerLine: { flex: 1, height: 1 },
  googleButton: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderWidth: 1,
    borderRadius: 16, padding: 16, marginTop: 16, minHeight: 50,
  },
  googleButtonText: { ...TYPOGRAPHY.bodyBold },
  termsRow: { flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'center', marginTop: 32 },
  termsText: { ...TYPOGRAPHY.caption },
  termsLink: { ...TYPOGRAPHY.captionBold },
});
