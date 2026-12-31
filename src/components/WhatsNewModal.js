import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, useWindowDimensions } from 'react-native';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { Image } from 'expo-image';
import Animated, { useSharedValue, useAnimatedScrollHandler, useAnimatedStyle, interpolate, Extrapolation } from 'react-native-reanimated';
import { Sparkles, Zap, Trophy, Search, MousePointerClick, Download, Compass, Star, Users, Trash2, Tv, Wrench } from 'lucide-react-native';
import Button from './ui/Button';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, SPACING } from '../theme/tokens';

// Change RELEASE_ID and SLIDES for each release. Each user sees them once.
const RELEASE_ID = 'release-14';
const SLIDES = [
  { tag: 'EXPLORE', title: 'Always something new', text: 'Pull to refresh for a fresh mix, and keep scrolling for more.', tiles: [
    { Icon: Compass, label: 'New shelves every time' },
    { Icon: Sparkles, label: 'A few picks based on your taste' },
    { Icon: Search, label: 'A smoother way into search' },
  ] },
  { tag: 'PROFILES', title: 'Your taste, at a glance', text: 'Profiles now tell who you are and what you love.', tiles: [
    { Icon: Star, label: 'Your four all-time favourites' },
    { Icon: Users, label: 'Taste match on friends' },
    { Icon: MousePointerClick, label: 'Hold a photo to zoom in' },
  ] },
  { tag: 'RATINGS', title: 'Easier to manage', tiles: [
    { Icon: Trash2, label: 'Remove many ratings at once' },
    { Icon: Tv, label: 'A season-by-season journey for shows' },
    { Icon: Trophy, label: 'Badge pop-ups only for new unlocks' },
  ] },
  { tag: 'AND MORE', title: 'Faster and fixed', tiles: [
    { Icon: Zap, label: 'Quicker startup and Performance mode' },
    { Icon: Download, label: 'A notification when updates arrive' },
    { Icon: Wrench, label: 'Titles open the right movie or series' },
    { Icon: Wrench, label: 'Level and XP stay correct' },
  ] },
];

function Slide({ slide, index, scrollX, width, frameHeight, colors }) {
  // The picture eases into focus as its slide reaches the middle.
  const style = useAnimatedStyle(() => {
    const range = [(index - 1) * width, index * width, (index + 1) * width];
    return {
      opacity: interpolate(scrollX.value, range, [0.3, 1, 0.3], Extrapolation.CLAMP),
      transform: [{ scale: interpolate(scrollX.value, range, [0.86, 1, 0.86], Extrapolation.CLAMP) }],
    };
  });
  const frame = { height: frameHeight, width: frameHeight * (5 / 6) };
  return (
    <View style={{ width, alignItems: 'center', paddingHorizontal: 28 }}>
      <Animated.View style={[frame, style]}>
        {slide.image ? (
          <View style={{ flex: 1, borderRadius: 28, overflow: 'hidden', borderWidth: 1, borderColor: colors.separator }}>
            <Image source={slide.image} style={{ flex: 1 }} contentFit="cover" transition={0} priority="high" />
          </View>
        ) : (
          <View style={{ flex: 1, gap: 8, justifyContent: 'center' }}>
            {slide.tiles.map(({ Icon, label }) => (
              <View key={label} style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingHorizontal: 14, paddingVertical: 9, borderRadius: 16, backgroundColor: colors.surface }}>
                <Icon size={18} color={colors.primary} />
                <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.text, flex: 1 }}>{label}</Text>
              </View>
            ))}
          </View>
        )}
      </Animated.View>
      <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary, letterSpacing: 2, marginTop: 24 }}>{slide.tag}</Text>
      <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text, textAlign: 'center', marginTop: 4 }}>{slide.title}</Text>
      {!!slide.text && (
        <Text style={{ ...TYPOGRAPHY.body, color: colors.textSecondary, textAlign: 'center', marginTop: 8 }}>{slide.text}</Text>
      )}
    </View>
  );
}

export default function WhatsNewModal({ enabled }) {
  const colors = useThemeColors();
  const { width, height } = useWindowDimensions();
  const [visible, setVisible] = useState(false);
  const [page, setPage] = useState(0);
  const scroller = useRef(null);
  const scrollX = useSharedValue(0);
  const onScroll = useAnimatedScrollHandler((e) => { scrollX.value = e.contentOffset.x; });
  const frameHeight = Math.min(height * 0.5, (width - 56) * 1.2);

  useEffect(() => {
    if (!enabled) return;
    AsyncStorage.getItem('whatsNewSeen').then((id) => setVisible(id !== RELEASE_ID)).catch(() => {});
  }, [enabled]);

  const close = () => {
    setVisible(false);
    AsyncStorage.setItem('whatsNewSeen', RELEASE_ID).catch(() => {});
  };
  const next = () => {
    if (page === SLIDES.length - 1) return close();
    scroller.current?.scrollTo({ x: width * (page + 1), animated: true });
    setPage(page + 1);
  };

  if (!visible || !enabled) return null;
  return (
    <Modal visible animationType="slide" onRequestClose={close}>
      <View style={{ flex: 1, backgroundColor: colors.bg, paddingTop: 44, paddingBottom: 28 }}>
        <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingLeft: 28, paddingRight: SPACING.md }}>
          <Text style={{ ...TYPOGRAPHY.title, color: colors.text }}>What's new</Text>
          <Button label="Skip" variant="plain" onPress={close} />
        </View>
        {/* Every slide stays mounted, so its picture is ready before you swipe to it. */}
        <Animated.ScrollView
          ref={scroller}
          horizontal
          pagingEnabled
          showsHorizontalScrollIndicator={false}
          onScroll={onScroll}
          scrollEventThrottle={16}
          onMomentumScrollEnd={(e) => setPage(Math.round(e.nativeEvent.contentOffset.x / width))}
          contentContainerStyle={{ paddingTop: 20 }}
        >
          {SLIDES.map((slide, i) => (
            <Slide key={slide.title} slide={slide} index={i} scrollX={scrollX} width={width} frameHeight={frameHeight} colors={colors} />
          ))}
        </Animated.ScrollView>
        <View style={{ flexDirection: 'row', justifyContent: 'center', gap: 8, marginVertical: 18 }}>
          {SLIDES.map((s, i) => (
            <View key={s.title} style={{ width: i === page ? 22 : 8, height: 8, borderRadius: 4, backgroundColor: i === page ? colors.primary : colors.surface }} />
          ))}
        </View>
        <Button label={page === SLIDES.length - 1 ? 'Start exploring' : 'Next'} onPress={next} style={{ marginHorizontal: 28, minHeight: 52 }} />
      </View>
    </Modal>
  );
}
