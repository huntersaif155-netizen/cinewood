import React, { useRef, useState } from 'react';
import {
  View, Text, ScrollView, TouchableOpacity, StyleSheet, Dimensions, Image, Alert,
} from 'react-native';
import { Star, Users, MessagesSquare, Check } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import Buttercup from '../components/Buttercup';
import { auth } from '../services/firebase';
import { setPreferredGenres } from '../services/db';
import { GENRES } from '../data/genres';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const MIN_GENRES = 3;

const SLIDES = [
  {
    icon: Star,
    title: 'Rate everything you watch',
    body: "Give movies and shows a star rating, write a quick take, and build up your own watch history.",
  },
  {
    icon: Users,
    title: 'See what your friends think',
    body: "Cinewood is just for your group — see friends' ratings side by side with yours before you hit play.",
  },
  {
    icon: MessagesSquare,
    title: 'Talk about it',
    body: 'Drop a title straight into a chat, react to reviews, and keep the conversation going.',
  },
  // Not an explanatory slide — a real first bit of input. A brand new
  // account has zero ratings, so there's nothing yet for the app to infer
  // taste from; without this, Explore and "Your Taste" both start
  // completely blank. This gives Cinewood something real to work with
  // from the very first session instead of an empty slate.
  { genrePicker: true },
];

// Shown once for a new account, with completion stored on its Firestore
// profile so it stays complete across devices and reinstalls. Plain
// horizontal ScrollView paging — no extra dependency needed for four slides.
export default function OnboardingScreen({ onDone }) {
  const colors = useThemeColors();
  const [index, setIndex] = useState(0);
  const [selectedGenres, setSelectedGenres] = useState([]);
  const [finishing, setFinishing] = useState(false);
  const scrollRef = useRef(null);
  const isLast = index === SLIDES.length - 1;
  const onGenreStep = SLIDES[index]?.genrePicker;

  const goToSlide = (i) => {
    scrollRef.current?.scrollTo({ x: i * SCREEN_WIDTH, animated: true });
    setIndex(i);
  };

  const toggleGenre = (name) => {
    Haptics.selectionAsync();
    setSelectedGenres((prev) => (prev.includes(name) ? prev.filter((g) => g !== name) : [...prev, name]));
  };

  const finish = async () => {
    if (finishing) return;
    setFinishing(true);
    try {
      const uid = auth.currentUser?.uid;
      if (uid && selectedGenres.length > 0) {
        await setPreferredGenres(uid, selectedGenres);
      }
      // RootNavigator only closes onboarding after the account-level
      // completion marker has been committed successfully.
      await onDone();
    } catch (error) {
      Alert.alert(
        "Couldn't save your setup",
        error?.message || 'Check your connection and try again.'
      );
      setFinishing(false);
    }
  };

  const handleNext = () => {
    if (finishing) return;
    Haptics.selectionAsync();
    if (isLast) {
      finish();
    } else {
      goToSlide(index + 1);
    }
  };

  const handleScrollEnd = (e) => {
    const newIndex = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
    setIndex(newIndex);
  };

  return (
    <View style={[styles.container, { backgroundColor: colors.bg }]}>
      <TouchableOpacity style={styles.skip} onPress={finish} disabled={finishing}>
        <Text style={[styles.skipText, { color: colors.textSecondary }]}>
          {finishing ? 'Saving…' : 'Skip'}
        </Text>
      </TouchableOpacity>

      <ScrollView
        ref={scrollRef}
        horizontal
        pagingEnabled
        scrollEnabled={false}
        showsHorizontalScrollIndicator={false}
        onMomentumScrollEnd={handleScrollEnd}
        style={{ flex: 1 }}
      >
        {SLIDES.map((slide, i) => (
          slide.genrePicker ? (
            <View key={i} style={{ width: SCREEN_WIDTH, paddingHorizontal: 32, paddingTop: 40 }}>
              <Text style={[styles.title, { color: colors.text, fontFamily: 'Fredoka-SemiBold', fontSize: 26, marginBottom: 8 }]}>
                What do you like watching?
              </Text>
              <Text style={[styles.body, { color: colors.textSecondary, fontFamily: 'Nunito', marginBottom: 24 }]}>
                Pick at least {MIN_GENRES} — this shapes what you see first in Explore.
              </Text>
              <View style={styles.genreGrid}>
                {GENRES.map((g) => {
                  const active = selectedGenres.includes(g);
                  return (
                    <TouchableOpacity
                      key={g}
                      onPress={() => toggleGenre(g)}
                      activeOpacity={0.8}
                      style={[
                        styles.genreChip,
                        {
                          backgroundColor: active ? colors.primary : colors.surface,
                          borderColor: active ? colors.primary : colors.border,
                        },
                      ]}
                    >
                      {active && <Check size={13} color="#fff" style={{ marginRight: 5 }} />}
                      <Text style={{ color: active ? '#fff' : colors.text, fontFamily: 'Nunito-Bold', fontSize: 13.5 }}>
                        {g}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>
          ) : (
            <View key={i} style={[styles.slide, { width: SCREEN_WIDTH }]}>
              <View style={[styles.iconCircle, { backgroundColor: `${colors.primary}1F`, borderColor: colors.border }]}>
                {i === 2 ? (
                  <Buttercup size={72} pose="excited" />
                ) : (
                  <slide.icon size={40} color={colors.primary} />
                )}
              </View>
              <Text style={[styles.title, { color: colors.text, ...TYPOGRAPHY.headingXL }]}>{slide.title}</Text>
              <Text style={[styles.body, { color: colors.textSecondary, fontFamily: 'Nunito' }]}>{slide.body}</Text>
            </View>
          )
        ))}
      </ScrollView>

      <View style={styles.footer}>
        <View style={styles.dots}>
          {SLIDES.map((_, i) => (
            <View
              key={i}
              style={[
                styles.dot,
                { backgroundColor: colors.border },
                i === index && { backgroundColor: colors.primary, width: 20 },
              ]}
            />
          ))}
        </View>

        <TouchableOpacity
          style={[
            styles.nextButton,
            { backgroundColor: colors.primary },
            onGenreStep && selectedGenres.length < MIN_GENRES && { opacity: 0.4 },
          ]}
          onPress={handleNext}
          activeOpacity={0.85}
          disabled={finishing || (onGenreStep && selectedGenres.length < MIN_GENRES)}
        >
          <Text style={styles.nextText}>
            {finishing ? 'Saving…' : isLast ? 'Get Started' : 'Next'}
          </Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  skip: {
    position: 'absolute', top: 32, right: 24, zIndex: 1, padding: 8,
  },
  skipText: { ...TYPOGRAPHY.bodySmallBold },
  slide: {
    flex: 1, alignItems: 'center', justifyContent: 'center', padding: 32,
  },
  iconCircle: {
    width: 96, height: 96, borderRadius: 48,
    alignItems: 'center', justifyContent: 'center',
    borderWidth: 1,
    marginBottom: 32,
  },
  title: { textAlign: 'center', marginBottom: 16 },
  body: { textAlign: 'center', lineHeight: 22 },
  genreGrid: { flexDirection: 'row', flexWrap: 'wrap', gap: 10 },
  genreChip: {
    flexDirection: 'row', alignItems: 'center',
    paddingVertical: 10, paddingHorizontal: 16, borderRadius: 999, borderWidth: 1,
  },
  footer: { paddingHorizontal: 24, paddingBottom: 32, paddingTop: 16 },
  dots: { flexDirection: 'row', justifyContent: 'center', gap: 8, marginBottom: 24 },
  dot: {
    width: 8, height: 8, borderRadius: 4,
  },
  nextButton: {
    paddingVertical: 16,
    borderRadius: 999, alignItems: 'center',
  },
  nextText: { color: '#fff', fontFamily: 'Nunito-Bold', fontSize: 16 },
});
