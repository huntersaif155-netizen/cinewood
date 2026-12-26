import React, { useState, useRef, useEffect } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, Animated,
  KeyboardAvoidingView, Platform, ScrollView, ActivityIndicator, Linking,
} from 'react-native';
import { User, Mail, Lock, Eye, EyeOff, CheckSquare, Square, Check } from 'lucide-react-native';
import {
  createUserWithEmailAndPassword, updateProfile, sendEmailVerification, getAdditionalUserInfo,
} from 'firebase/auth';
import * as Haptics from 'expo-haptics';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { auth } from '../services/firebase';
import { useThemeColors } from '../theme/palette';
import { shadow, TYPOGRAPHY } from '../theme/tokens';
import { useGoogleSignIn } from '../services/googleAuth';
import { rememberAccount } from '../services/accountSwitcher';
import { JUST_SIGNED_UP_KEY } from '../services/profileCompletion';
import { INVITE_PROMPT_PENDING_KEY } from '../config/referral';
import { PRIVACY_POLICY_URL, TERMS_OF_SERVICE_URL } from '../config/legal';
import AccountPreviewCard from '../components/AccountPreviewCard';
import AnimatedProgressBar from '../components/AnimatedProgressBar';

function isValidEmail(value) {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

function friendlyAuthError(code) {
  switch (code) {
    case 'auth/invalid-email': return 'That email address looks invalid.';
    case 'auth/email-already-in-use': return 'An account already exists with that email.';
    case 'auth/weak-password': return 'Password is too weak — use at least 6 characters.';
    case 'auth/network-request-failed': return 'Network error. Check your connection.';
    default: return 'Something went wrong. Please try again.';
  }
}

function getPasswordStrength(password, colors) {
  if (!password) return { score: 0, label: '', color: colors.border };
  let score = 0;
  if (password.length >= 6) score++;
  if (password.length >= 10) score++;
  if (/[A-Z]/.test(password) && /[a-z]/.test(password)) score++;
  if (/[0-9]/.test(password)) score++;
  if (/[^A-Za-z0-9]/.test(password)) score++;

  if (score <= 1) return { score: 1, label: 'Weak', color: colors.lost };
  if (score <= 2) return { score: 2, label: 'Fair', color: '#e5a84d' };
  if (score <= 3) return { score: 3, label: 'Good', color: colors.primary };
  return { score: 4, label: 'Strong', color: colors.success };
}

export default function SignupScreen({ navigation }) {
  const colors = useThemeColors();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [showConfirm, setShowConfirm] = useState(false);
  const [agreedToTerms, setAgreedToTerms] = useState(false);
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

  const strength = getPasswordStrength(password, colors);

  const nameDone = name.trim().length > 0;
  const emailDone = nameDone && isValidEmail(email);
  const passwordDone = password.length >= 6 && confirmPassword.length > 0 && confirmPassword === password;
  const accountDone = success;
  const milestones = [
    { label: 'Name', reached: nameDone },
    { label: 'Email', reached: emailDone },
    { label: 'Password', reached: passwordDone },
    { label: 'Created', reached: accountDone },
  ];
  const progress = milestones.filter((m) => m.reached).length / milestones.length;

  const prevMilestonesRef = useRef(milestones.map((m) => m.reached));
  useEffect(() => {
    const prev = prevMilestonesRef.current;
    const justReached = milestones.some((m, i) => m.reached && !prev[i]);
    if (justReached) Haptics.selectionAsync();
    prevMilestonesRef.current = milestones.map((m) => m.reached);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [nameDone, emailDone, passwordDone, accountDone]);

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 450, useNativeDriver: true }),
      Animated.timing(slideAnim, { toValue: 0, duration: 450, useNativeDriver: true }),
    ]).start();
  }, []);

  const validate = () => {
    const next = {};
    if (!name.trim()) next.name = 'Name is required.';
    if (!email.trim()) next.email = 'Email is required.';
    else if (!isValidEmail(email)) next.email = 'Enter a valid email address.';
    if (!password) next.password = 'Password is required.';
    else if (password.length < 6) next.password = 'Use at least 6 characters.';
    if (confirmPassword !== password) next.confirmPassword = 'Passwords do not match.';
    if (!agreedToTerms) next.terms = 'You must agree to continue.';
    setErrors(next);
    return Object.keys(next).length === 0;
  };

  const handleSignup = async () => {
    setFormError('');
    setInfoMessage('');
    if (!validate()) return;

    Animated.sequence([
      Animated.timing(buttonScale, { toValue: 0.96, duration: 90, useNativeDriver: true }),
      Animated.timing(buttonScale, { toValue: 1, duration: 90, useNativeDriver: true }),
    ]).start();

    setLoading(true);
    try {
      const cred = await createUserWithEmailAndPassword(auth, email.trim(), password);
      await updateProfile(cred.user, { displayName: name.trim() });
      rememberAccount({
        uid: cred.user.uid,
        email: cred.user.email,
        name: name.trim(),
        photoURL: cred.user.photoURL,
        authType: 'password',
        password,
      }).catch(() => {});
      AsyncStorage.setItem(JUST_SIGNED_UP_KEY(cred.user.uid), 'true').catch(() => {});
      AsyncStorage.setItem(INVITE_PROMPT_PENDING_KEY(cred.user.uid), 'true').catch(() => {});
      try {
        await sendEmailVerification(cred.user);
        setInfoMessage('Account created! A verification email is on its way.');
      } catch {
        // Non-fatal — account still works without a verified email for now.
      }
      Haptics.notificationAsync(Haptics.NotificationFeedbackType.Success);
      setSuccess(true);
      Animated.spring(successScale, { toValue: 1, useNativeDriver: true, speed: 20 }).start();
    } catch (err) {
      setFormError(friendlyAuthError(err.code));
      setLoading(false);
    }
  };

  const { promptAsync: googlePromptAsync } = useGoogleSignIn(
    (err) => {
      setFormError(err.code ? friendlyAuthError(err.code) : err.message);
      setGoogleLoading(false);
    },
    (result) => {
      const isNewUser = getAdditionalUserInfo(result)?.isNewUser;
      if (isNewUser) {
        AsyncStorage.setItem(JUST_SIGNED_UP_KEY(result.user.uid), 'true').catch(() => {});
        AsyncStorage.setItem(INVITE_PROMPT_PENDING_KEY(result.user.uid), 'true').catch(() => {});
      }
      rememberAccount({
        uid: result.user.uid,
        email: result.user.email,
        name: result.user.displayName,
        photoURL: result.user.photoURL,
        authType: 'google',
      }).catch(() => {});
      setGoogleLoading(false);
    }
  );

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
          <Text style={{ ...TYPOGRAPHY.headingXL, color: colors.text }}>Join the group</Text>
          <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito', marginBottom: 20 }}>
            Watch your Cinewood profile come to life as you go.
          </Text>

          <AnimatedProgressBar progress={progress} milestones={milestones} colors={colors} />

          <View style={{ marginTop: 18 }}>
            <AccountPreviewCard name={name} email={email} passwordValid={passwordDone} colors={colors} />
          </View>

          <Text style={[styles.label, { color: colors.textSecondary }]}>Name</Text>
          <View style={[styles.inputRow, { backgroundColor: colors.surface, borderColor: errors.name ? colors.lost : colors.border }]}>
            <User size={18} color={colors.textSecondary} />
            <TextInput
              style={[styles.input, { color: colors.text }]}
              placeholder="Your name"
              placeholderTextColor={colors.textSecondary}
              value={name}
              onChangeText={(v) => { setName(v); if (errors.name) setErrors((e) => ({ ...e, name: null })); }}
            />
          </View>
          {errors.name && <Text style={[styles.fieldError, { color: colors.lost }]}>{errors.name}</Text>}

          <Text style={[styles.label, { color: colors.textSecondary, marginTop: 16 }]}>Email</Text>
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
              placeholder="At least 6 characters"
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

          {!!password && (
            <View style={styles.strengthWrap}>
              <View style={styles.strengthTrack}>
                {[1, 2, 3, 4].map((i) => (
                  <View
                    key={i}
                    style={[
                      styles.strengthSegment,
                      { backgroundColor: i <= strength.score ? strength.color : colors.border },
                    ]}
                  />
                ))}
              </View>
              <Text style={[styles.strengthLabel, { color: strength.color }]}>{strength.label}</Text>
            </View>
          )}

          <Text style={[styles.label, { color: colors.textSecondary, marginTop: 16 }]}>Confirm password</Text>
          <View style={[styles.inputRow, { backgroundColor: colors.surface, borderColor: errors.confirmPassword ? colors.lost : colors.border }]}>
            <Lock size={18} color={colors.textSecondary} />
            <TextInput
              style={[styles.input, { color: colors.text }]}
              placeholder="Re-enter your password"
              placeholderTextColor={colors.textSecondary}
              secureTextEntry={!showConfirm}
              value={confirmPassword}
              onChangeText={(v) => { setConfirmPassword(v); if (errors.confirmPassword) setErrors((e) => ({ ...e, confirmPassword: null })); }}
            />
            <TouchableOpacity onPress={() => setShowConfirm((s) => !s)} hitSlop={8}>
              {showConfirm ? <EyeOff size={18} color={colors.textSecondary} /> : <Eye size={18} color={colors.textSecondary} />}
            </TouchableOpacity>
          </View>
          {errors.confirmPassword && <Text style={[styles.fieldError, { color: colors.lost }]}>{errors.confirmPassword}</Text>}

          <TouchableOpacity
            style={styles.termsCheckRow}
            onPress={() => { setAgreedToTerms((a) => !a); if (errors.terms) setErrors((e) => ({ ...e, terms: null })); }}
            hitSlop={8}
          >
            {agreedToTerms ? (
              <CheckSquare size={18} color={colors.primary} />
            ) : (
              <Square size={18} color={colors.textSecondary} />
            )}
            <Text style={[styles.termsCheckText, { color: colors.textSecondary }]}>
              I agree to the{' '}
              <Text style={[styles.termsLink, { color: colors.primary }]} onPress={() => Linking.openURL(TERMS_OF_SERVICE_URL)}>Terms</Text>
              {' '}and{' '}
              <Text style={[styles.termsLink, { color: colors.primary }]} onPress={() => Linking.openURL(PRIVACY_POLICY_URL)}>Privacy Policy</Text>
            </Text>
          </TouchableOpacity>
          {errors.terms && <Text style={[styles.fieldError, { color: colors.lost }]}>{errors.terms}</Text>}

          {!!formError && <Text style={[styles.formError, { color: colors.lost }]}>{formError}</Text>}
          {!!infoMessage && <Text style={[styles.formInfo, { color: colors.success }]}>{infoMessage}</Text>}

          <Animated.View style={{ transform: [{ scale: buttonScale }] }}>
            <TouchableOpacity
              style={[styles.button, { backgroundColor: colors.primary }, shadow(colors, 'card'), loading && styles.buttonDisabled]}
              onPress={handleSignup}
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
                <Text style={styles.buttonText}>Create Account</Text>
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

          <TouchableOpacity onPress={() => navigation.navigate('Login')} style={{ marginTop: 24, alignSelf: 'center' }}>
            <Text style={{ color: colors.textSecondary, fontFamily: 'Nunito' }}>
              Already have an account? <Text style={[styles.link, { color: colors.primary }]}>Sign in</Text>
            </Text>
          </TouchableOpacity>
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
  strengthWrap: { marginTop: 4 },
  strengthTrack: { flexDirection: 'row', gap: 4 },
  strengthSegment: { flex: 1, height: 4, borderRadius: 2 },
  strengthLabel: { fontSize: 11, marginTop: 4, fontFamily: 'Nunito-Bold' },
  termsCheckRow: { flexDirection: 'row', alignItems: 'flex-start', gap: 4, marginTop: 16 },
  termsCheckText: { fontSize: 12, flex: 1, lineHeight: 17, fontFamily: 'Nunito' },
  termsLink: { fontFamily: 'Nunito-Bold' },
  link: { ...TYPOGRAPHY.captionBold },
  formError: { fontSize: 13, marginTop: 8, fontFamily: 'Nunito' },
  formInfo: { fontSize: 13, marginTop: 8, fontFamily: 'Nunito' },
  button: {
    borderRadius: 16,
    padding: 16,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: 24,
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
});
