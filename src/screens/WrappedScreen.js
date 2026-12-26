import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  View, Text, TouchableOpacity, Image, ActivityIndicator, StyleSheet, Dimensions, Animated, PanResponder, Easing,
} from 'react-native';
import { LinearGradient } from 'expo-linear-gradient';
import {
  Trophy, Share2, X, ThumbsDown,
} from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { auth } from '../services/firebase';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { computeWrapped, isMonthlyWrappedCurrent } from '../services/wrapped';
import Buttercup from '../components/Buttercup';
import WrappedShareModal from '../components/WrappedShareModal';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const TAP_MAX_MOVEMENT = 12;
const SWIPE_DISTANCE = 60;
const SWIPE_VELOCITY = 0.4;

// --- small reusable pieces -------------------------------------------------

// A couple of big soft color blobs behind the slide content — gives each
// slide its own mood without needing per-slide illustration work. Cheap:
// two Views, no animation loop of their own.
function SlideBackdrop({ accent }) {
  return (
    <View pointerEvents="none" style={StyleSheet.absoluteFill}>
      <View style={[styles.blob, { backgroundColor: `${accent}26`, top: -80, right: -60, width: 260, height: 260 }]} />
      <View style={[styles.blob, { backgroundColor: `${accent}1A`, bottom: -100, left: -80, width: 300, height: 300 }]} />
    </View>
  );
}

// A handful of tiny floating shapes — subtle, not a particle system. Each
// one runs a single native-driver loop (translateY + opacity), staggered
// by delay, and there are never more than 4 on screen at once anywhere in
// this file, so this stays well inside "alive, not busy".
function FloatingParticles({ accent, count = 4, area = 220 }) {
  const particles = useMemo(() => (
    Array.from({ length: count }, (_, i) => ({
      key: i,
      left: (Math.sin(i * 137.5) * 0.5 + 0.5) * area,
      top: (Math.cos(i * 91.3) * 0.5 + 0.5) * area * 0.6,
      size: 5 + (i % 3) * 3,
      delay: i * 260,
      duration: 2200 + (i % 3) * 400,
    }))
  ), [count, area]);

  return (
    <View pointerEvents="none" style={{ position: 'absolute', width: area, height: area * 0.6, alignSelf: 'center', top: -30 }}>
      {particles.map((p) => <FloatingDot key={p.key} accent={accent} {...p} />)}
    </View>
  );
}

function FloatingDot({ left, top, size, delay, duration, accent }) {
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.delay(delay),
        Animated.timing(anim, { toValue: 1, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
        Animated.timing(anim, { toValue: 0, duration, easing: Easing.inOut(Easing.sin), useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, []);
  const translateY = anim.interpolate({ inputRange: [0, 1], outputRange: [0, -14] });
  const opacity = anim.interpolate({ inputRange: [0, 0.5, 1], outputRange: [0.25, 0.7, 0.25] });
  return (
    <Animated.View
      style={{
        position: 'absolute', left, top, width: size, height: size, borderRadius: size / 2,
        backgroundColor: accent, opacity, transform: [{ translateY }],
      }}
    />
  );
}

// Counts up from 0 to `value` once, when it (re)mounts — used for the big
// numbers so they land with a little energy instead of just appearing.
function AnimatedNumber({ value, style, decimals = 0, suffix = '' }) {
  const [display, setDisplay] = useState(0);
  const anim = useRef(new Animated.Value(0)).current;
  useEffect(() => {
    anim.setValue(0);
    const listenerId = anim.addListener(({ value: v }) => setDisplay(v));
    Animated.timing(anim, { toValue: value, duration: 750, easing: Easing.out(Easing.cubic), useNativeDriver: false }).start();
    return () => anim.removeListener(listenerId);
  }, [value]);
  return <Text style={style}>{display.toFixed(decimals)}{suffix}</Text>;
}

function Chip({ children, colors, filled }) {
  return (
    <View
      style={[
        styles.chip,
        { borderColor: colors.border, backgroundColor: filled ? colors.primary : `${colors.primary}14` },
      ]}
    >
      <Text style={{ ...TYPOGRAPHY.captionBold, color: filled ? '#fff' : colors.primary }}>{children}</Text>
    </View>
  );
}

function Slide({ children }) {
  return (
    <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', paddingHorizontal: 32, paddingBottom: 40 }}>
      {children}
    </View>
  );
}

function Kicker({ children, colors }) {
  return (
    <Text style={{
      ...TYPOGRAPHY.captionBold, color: colors.textSecondary,
      letterSpacing: 1.5, textTransform: 'uppercase', marginBottom: 18, textAlign: 'center',
    }}>
      {children}
    </Text>
  );
}

// --- screen ------------------------------------------------------------

// route.params:
//   period: 'month' | 'year'
//   refDate?: ISO string
//   userId?: string        — viewing someone ELSE's Wrapped (chat share)
//   userName?: string
//   checkExpiry?: true     — only set by the bell/push handler for the
//                            monthly notification; gates the 5-day window
//
// Defaults to the current user's current-period Wrapped when nothing's
// passed. Developer Tools passes explicit params to preview arbitrary
// periods, and never sets checkExpiry — previews always work regardless
// of the calendar.
export default function WrappedScreen({ route, navigation }) {
  const colors = useThemeColors();
  const currentUser = auth.currentUser;
  const period = route?.params?.period || 'month';
  const refDate = route?.params?.refDate ? new Date(route.params.refDate) : new Date();
  const targetUserId = route?.params?.userId || currentUser?.uid;
  const userName = route?.params?.userName || currentUser?.displayName || 'Someone';
  const checkExpiry = route?.params?.checkExpiry === true;
  const isOwner = !!currentUser && targetUserId === currentUser.uid;
  const firstName = (userName || 'Someone').split(' ')[0];

  // "Your" for the owner viewing their own Wrapped, "Saif's" for anyone
  // else — this is the one distinction the whole chat-sharing feature
  // hinges on getting right everywhere below.
  const poss = (label) => (isOwner ? `Your ${label}` : `${firstName}'s ${label}`);
  const pronounPoss = isOwner ? 'your' : `${firstName}'s`;

  const [data, setData] = useState(null);
  const [index, setIndex] = useState(0);
  const [shareVisible, setShareVisible] = useState(false);

  const contentOpacity = useRef(new Animated.Value(1)).current;
  const contentTranslate = useRef(new Animated.Value(0)).current;

  const expired = period === 'month' && checkExpiry && !isMonthlyWrappedCurrent(refDate);

  useEffect(() => {
    if (expired) return; // no need to compute anything for an expired notification tap
    let cancelled = false;
    computeWrapped(targetUserId, { period, refDate }).then((res) => { if (!cancelled) setData(res); });
    return () => { cancelled = true; };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [targetUserId, period, refDate.getTime(), expired]);

  const cards = useMemo(() => {
    if (!data || data.isEmpty) return [];
    const list = [];

    list.push({
      key: 'intro',
      accent: colors.primary,
      render: () => (
        <Slide>
          <FloatingParticles accent={colors.primary} count={3} />
          <Buttercup size={110} pose="excited" />
          <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.textSecondary, letterSpacing: 2, marginTop: 22, textTransform: 'uppercase' }}>
            {isOwner ? 'Your' : `${firstName}'s`} {period === 'year' ? '' : data.label.split(' ')[0]}
          </Text>
          <Text style={{ fontSize: 34, fontFamily: 'Fredoka-SemiBold', color: colors.text, textAlign: 'center', marginTop: 4 }}>
            Wrapped
          </Text>
          <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary, textAlign: 'center', marginTop: 12 }}>
            {isOwner ? 'A quick look back at what you watched.' : `A look back at what ${firstName} watched.`}
          </Text>
        </Slide>
      ),
    });

    list.push({
      key: 'count',
      accent: colors.secondary,
      render: () => (
        <Slide>
          <FloatingParticles accent={colors.secondary} count={4} />
          <Buttercup size={92} pose="cheering" />
          <Kicker colors={colors}>{poss('titles rated')}</Kicker>
          <AnimatedNumber value={data.totalRatings} style={{ fontSize: 72, fontFamily: 'Fredoka-SemiBold', color: colors.text }} />
          <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.textSecondary, marginTop: 6 }}>
            {data.totalRatings === 1 ? 'title' : 'titles'} on Cinewood
          </Text>
        </Slide>
      ),
    });

    list.push({
      key: 'hours',
      accent: colors.tertiary,
      render: () => (
        <Slide>
          <Buttercup size={92} pose="sleepy" />
          <Kicker colors={colors}>{poss('watch time')}</Kicker>
          <AnimatedNumber value={data.hoursWatched} suffix="h" style={{ fontSize: 72, fontFamily: 'Fredoka-SemiBold', color: colors.text }} />
          <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.textSecondary, marginTop: 6 }}>
            spent watching {isOwner ? 'together' : 'movies & shows'}
          </Text>
        </Slide>
      ),
    });

    if (data.topGenres.length > 0) {
      list.push({
        key: 'genres',
        accent: colors.primary,
        render: () => (
          <Slide>
            <Buttercup size={88} pose="happy" />
            <Kicker colors={colors}>{poss('top genre')}</Kicker>
            <Text style={{ fontSize: 36, fontFamily: 'Fredoka-SemiBold', color: colors.primary, textAlign: 'center', marginBottom: 18 }}>
              {data.topGenres[0]}
            </Text>
            {data.topGenres.length > 1 && (
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8, justifyContent: 'center' }}>
                {data.topGenres.slice(1).map((g) => <Chip key={g} colors={colors}>{g}</Chip>)}
              </View>
            )}
          </Slide>
        ),
      });
    }

    if (data.topRated.content?.name) {
      list.push({
        key: 'top',
        accent: colors.secondary,
        render: () => (
          <Slide>
            <FloatingParticles accent={colors.secondary} count={3} area={180} />
            <Buttercup size={72} pose="excited" />
            <Kicker colors={colors}>{poss('highest rated')}</Kicker>
            {data.topRated.content?.thumbnailUrl && (
              <Image source={{ uri: data.topRated.content.thumbnailUrl }} style={styles.poster} />
            )}
            <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text, marginTop: 16, textAlign: 'center' }} numberOfLines={2}>
              {data.topRated.content.name}
            </Text>
            <View style={[styles.starBadge, { backgroundColor: `${colors.primary}1F`, borderColor: colors.primary }]}>
              <Trophy size={15} color={colors.primary} />
              <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.primary }}>{data.topRated.stars}/10</Text>
            </View>
          </Slide>
        ),
      });
    }

    if (data.lowestRated.content?.id && data.lowestRated.content?.id !== data.topRated.content?.id) {
      list.push({
        key: 'low',
        accent: colors.textSecondary,
        render: () => (
          <Slide>
            <Buttercup size={72} pose="thinking" />
            <Kicker colors={colors}>{poss('harshest rating')}</Kicker>
            {data.lowestRated.content?.thumbnailUrl && (
              <Image source={{ uri: data.lowestRated.content.thumbnailUrl }} style={styles.poster} />
            )}
            <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text, marginTop: 16, textAlign: 'center' }} numberOfLines={2}>
              {data.lowestRated.content.name}
            </Text>
            <View style={[styles.starBadge, { backgroundColor: colors.surface, borderColor: colors.border }]}>
              <ThumbsDown size={14} color={colors.textSecondary} />
              <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.textSecondary }}>{data.lowestRated.stars}/10</Text>
            </View>
          </Slide>
        ),
      });
    }

    if (data.mostActiveDay) {
      const d = data.mostActiveDay;
      list.push({
        key: 'day',
        accent: colors.tertiary,
        render: () => (
          <Slide>
            <Buttercup size={82} pose="pointing" />
            <Kicker colors={colors}>{poss('most active day')}</Kicker>
            <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.tertiary, marginBottom: 2 }}>{d.weekday}</Text>
            <Text style={{ fontSize: 30, fontFamily: 'Fredoka-SemiBold', color: colors.text, textAlign: 'center', marginBottom: 20 }}>
              {d.date.toLocaleDateString(undefined, { month: 'long', day: 'numeric' })}
            </Text>
            <View style={styles.dayStatsRow}>
              <View style={styles.dayStat}>
                <Text style={{ fontSize: 22, fontFamily: 'Fredoka-SemiBold', color: colors.text }}>{d.titlesRated}</Text>
                <Text style={{ ...TYPOGRAPHY.overline, color: colors.textSecondary }}>{d.titlesRated === 1 ? 'title' : 'titles'}</Text>
              </View>
              <View style={[styles.dayStatDivider, { backgroundColor: colors.border }]} />
              <View style={styles.dayStat}>
                <Text style={{ fontSize: 22, fontFamily: 'Fredoka-SemiBold', color: colors.text }}>{d.hoursWatched}h</Text>
                <Text style={{ ...TYPOGRAPHY.overline, color: colors.textSecondary }}>watched</Text>
              </View>
              <View style={[styles.dayStatDivider, { backgroundColor: colors.border }]} />
              <View style={styles.dayStat}>
                <Text style={{ fontSize: 22, fontFamily: 'Fredoka-SemiBold', color: colors.text }}>{d.averageRating}</Text>
                <Text style={{ ...TYPOGRAPHY.overline, color: colors.textSecondary }}>avg rating</Text>
              </View>
            </View>
            {d.topTitleName && (
              <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 18, textAlign: 'center' }}>
                Highest that day: <Text style={{ fontFamily: 'Nunito-Bold', color: colors.text }}>{d.topTitleName}</Text> ({d.highestRating}/10)
              </Text>
            )}
          </Slide>
        ),
      });
    }

    list.push({
      key: 'outro',
      accent: colors.primary,
      render: () => (
        <Slide>
          <FloatingParticles accent={colors.primary} count={4} />
          <Buttercup size={104} pose="cheering" />
          <Text style={{ fontSize: 22, fontFamily: 'Fredoka-SemiBold', color: colors.text, textAlign: 'center', marginTop: 22, marginBottom: 28 }}>
            That's {pronounPoss} {data.label} on Cinewood.
          </Text>
          {isOwner && (
            <TouchableOpacity
              activeOpacity={0.85}
              onPress={() => { Haptics.selectionAsync(); setShareVisible(true); }}
              style={[styles.shareBtn, { backgroundColor: colors.primary }]}
            >
              <Share2 size={17} color="#fff" />
              <Text style={{ color: '#fff', ...TYPOGRAPHY.bodyBold }}>Share</Text>
            </TouchableOpacity>
          )}
        </Slide>
      ),
    });

    return list;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [data, colors, isOwner, firstName]);

  const indexRef = useRef(0);
  const cardsRef = useRef([]);
  useEffect(() => { indexRef.current = index; }, [index]);
  useEffect(() => { cardsRef.current = cards; }, [cards]);

  // Reads current index/cards off refs rather than closing over the
  // values from whichever render defined this function — panResponder
  // below is created exactly once (via useRef) and keeps referencing
  // THIS SAME goTo forever, so goTo itself must never rely on stale
  // render-scoped variables like `index` or `cards` directly.
  const goTo = (newIndex) => {
    const list = cardsRef.current;
    const current = indexRef.current;
    if (!list.length || newIndex < 0 || newIndex >= list.length || newIndex === current) return;
    const direction = newIndex > current ? 1 : -1;
    Haptics.selectionAsync();
    Animated.timing(contentOpacity, { toValue: 0, duration: 120, useNativeDriver: true }).start(() => {
      setIndex(newIndex);
      contentOpacity.setValue(0);
      contentTranslate.setValue(direction * 20);
      Animated.parallel([
        Animated.timing(contentOpacity, { toValue: 1, duration: 220, useNativeDriver: true }),
        Animated.spring(contentTranslate, { toValue: 0, useNativeDriver: true, speed: 16, bounciness: 6 }),
      ]).start();
    });
  };

  // One PanResponder handles BOTH tap-to-advance and swipe: a release with
  // very little movement is treated as a tap (which half of the screen it
  // landed on decides the direction — using gesture.moveX/x0, the
  // PAGE-absolute touch position, not nativeEvent.locationX, which is
  // relative to whatever nested child view the finger actually landed on
  // and was never a reliable "which half of the screen" signal); a
  // release with real horizontal movement or velocity is treated as a
  // swipe. Nested TouchableOpacitys (Close, Share, the chat picker inside
  // WrappedShareModal) still claim their own touches first per React
  // Native's normal responder negotiation, so this never steals a tap
  // meant for a real button.
  const panResponder = useRef(
    PanResponder.create({
      onStartShouldSetPanResponder: () => true,
      onMoveShouldSetPanResponder: (e, gesture) => Math.abs(gesture.dx) > 6,
      onPanResponderRelease: (e, gesture) => {
        const { dx, vx, moveX, x0 } = gesture;
        const current = indexRef.current;
        if (Math.abs(dx) < TAP_MAX_MOVEMENT && Math.abs(vx) < 0.2) {
          const tapX = moveX || x0;
          if (tapX > SCREEN_WIDTH / 2) goTo(current + 1); else goTo(current - 1);
        } else if (dx <= -SWIPE_DISTANCE || vx <= -SWIPE_VELOCITY) {
          goTo(current + 1);
        } else if (dx >= SWIPE_DISTANCE || vx >= SWIPE_VELOCITY) {
          goTo(current - 1);
        }
      },
    })
    // eslint-disable-next-line react-hooks/exhaustive-deps
  ).current;

  if (expired) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: 32 }}>
        <TouchableOpacity style={styles.closeBtn} onPress={() => navigation.goBack()}>
          <X size={22} color={colors.textSecondary} />
        </TouchableOpacity>
        <Buttercup size={80} pose="sleepy" />
        <Text style={{ fontSize: 18, fontFamily: 'Fredoka-SemiBold', color: colors.text, marginTop: 16, textAlign: 'center' }}>
          This Wrapped has expired
        </Text>
        <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 8, textAlign: 'center' }}>
          Monthly Wrapped is only available for 5 days after it's announced. Your next one arrives on the 1st.
        </Text>
      </View>
    );
  }

  if (data === null) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  if (data.isEmpty) {
    return (
      <View style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: 32 }}>
        <TouchableOpacity style={styles.closeBtn} onPress={() => navigation.goBack()}>
          <X size={22} color={colors.textSecondary} />
        </TouchableOpacity>
        <Buttercup size={80} pose="sleepy" />
        <Text style={{ fontSize: 18, fontFamily: 'Fredoka-SemiBold', color: colors.text, marginTop: 16, textAlign: 'center' }}>
          {isOwner ? 'Nothing rated' : `${firstName} hasn't rated anything`} in {data.label || (period === 'year' ? 'this year' : 'this month')} yet
        </Text>
        <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 8, textAlign: 'center' }}>
          {isOwner ? 'Rate a few titles and check back — this recomputes live, so there\'s nothing to "generate" ahead of time.' : 'Check back once they\'ve rated a few titles.'}
        </Text>
      </View>
    );
  }

  const activeCard = cards[index];

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }} {...panResponder.panHandlers}>
      <LinearGradient colors={[colors.bg, colors.surface]} style={StyleSheet.absoluteFill} />
      {activeCard && <SlideBackdrop accent={activeCard.accent} />}

      <View style={styles.progressRow}>
        {cards.map((_, i) => (
          <View
            key={i}
            style={[styles.progressSeg, { backgroundColor: colors.border }, i <= index && { backgroundColor: colors.primary }]}
          />
        ))}
      </View>
      <TouchableOpacity style={styles.closeBtn} onPress={() => navigation.goBack()} hitSlop={10}>
        <X size={22} color={colors.textSecondary} />
      </TouchableOpacity>

      <Animated.View style={{ flex: 1, opacity: contentOpacity, transform: [{ translateX: contentTranslate }] }}>
        {activeCard?.render()}
      </Animated.View>

      {isOwner && (
        <WrappedShareModal
          visible={shareVisible}
          onClose={() => setShareVisible(false)}
          data={data}
          userName={userName}
          period={period}
          refDate={refDate}
        />
      )}
    </View>
  );
}

const styles = StyleSheet.create({
  progressRow: {
    flexDirection: 'row', gap: 4, paddingTop: 56, paddingHorizontal: 16, paddingBottom: 4,
  },
  progressSeg: { flex: 1, height: 3, borderRadius: 999 },
  closeBtn: { position: 'absolute', top: 54, right: 16, zIndex: 2, padding: 6 },
  poster: { width: 140, height: 210, borderRadius: 14 },
  starBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 6, marginTop: 10,
    paddingVertical: 6, paddingHorizontal: 12, borderRadius: 999, borderWidth: 1,
  },
  shareBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 8,
    paddingVertical: 14, paddingHorizontal: 32, borderRadius: 999,
  },
  chip: { paddingVertical: 7, paddingHorizontal: 14, borderRadius: 999, borderWidth: 1 },
  blob: { position: 'absolute', borderRadius: 999 },
  dayStatsRow: { flexDirection: 'row', alignItems: 'center', gap: 18 },
  dayStat: { alignItems: 'center', minWidth: 56 },
  dayStatDivider: { width: 1, height: 30 },
});
