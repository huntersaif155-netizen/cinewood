import React, { useMemo } from 'react';
import { View, Text, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import Animated, { FadeInDown } from 'react-native-reanimated';
import ZoomableAvatar from './ZoomableAvatar';
import StatNumber from './StatNumber';
import PressScale from './PressScale';
import { MorphSource } from './CardMorph';
import { isFullyRated } from '../services/seasonRatings';
import { useLiteMode } from '../services/performance';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, SPACING } from '../theme/tokens';

const AVATAR = 104;

// Shared by your own profile and (next) public profiles, so both tell the
// same story: who this is, then what they love.
export function ProfileHero({ name, username, bio, photoURL, posters = [], stats }) {
  const colors = useThemeColors();
  const lite = useLiteMode();
  return (
    <View>
      <View style={{ height: 170, flexDirection: 'row', backgroundColor: colors.surface }}>
        {posters.map((uri) => <Image key={uri} source={{ uri }} style={{ flex: 1, height: '100%' }} blurRadius={lite ? 0 : 3} />)}
        <LinearGradient colors={['rgba(0,0,0,0.15)', `${colors.bg}99`, colors.bg]} style={StyleSheet.absoluteFill} />
      </View>
      <View style={{ alignItems: 'center', paddingHorizontal: 20, marginTop: -(AVATAR / 2) - 8 }}>
        <ZoomableAvatar uri={photoURL}>
          <View style={[styles.ring, { borderColor: colors.primary, backgroundColor: colors.bg }]}>
            {photoURL
              ? <Image source={{ uri: photoURL }} style={styles.avatar} />
              : (
                <View style={[styles.avatar, { backgroundColor: colors.primary, alignItems: 'center', justifyContent: 'center' }]}>
                  <Text style={{ color: '#fff', fontSize: 38, fontFamily: 'Fredoka-SemiBold' }}>{(name || '?')[0].toUpperCase()}</Text>
                </View>
              )}
          </View>
        </ZoomableAvatar>
        <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 26, color: colors.text, marginTop: 10 }} numberOfLines={1}>{name}</Text>
        {username ? <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>@{username}</Text> : null}
        {bio ? <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.text, textAlign: 'center', marginTop: 8 }} numberOfLines={3}>{bio}</Text> : null}
      </View>
      {stats.length ? <View style={[styles.stats, { backgroundColor: colors.surface }]}>
        {stats.map((s) => <StatNumber key={s.label} value={s.value} formatValue={s.formatValue} label={s.label} labelSize={11} onPress={s.onPress} />)}
      </View> : <View style={{ height: 16 }} />}
    </View>
  );
}

export function describeTaste(ratings) {
  const done = ratings.filter((r) => isFullyRated(r.rating));
  const total = done.length;
  if (!total) return null;
  const count = (values) => Object.entries(values.reduce((acc, v) => (v ? { ...acc, [v]: (acc[v] || 0) + 1 } : acc), {}))
    .sort((a, b) => b[1] - a[1]);
  const genres = count(done.flatMap((r) => r.content.genres || [])).slice(0, 4)
    .map(([genre, n]) => ({ genre, share: Math.round((n / total) * 100) }));
  const decade = count(done.map((r) => (r.content.year ? `${Math.floor(r.content.year / 10) * 10}s` : null)))[0]?.[0];
  const average = done.reduce((sum, r) => sum + r.rating.stars, 0) / total;
  const series = Math.round((done.filter((r) => r.content.mediaType === 'tv').length / total) * 100);
  const critic = average < 6.5 ? 'a tough critic' : average > 8 ? 'easy to impress' : 'a fair judge';
  const format = series >= 65 ? 'mostly series' : series <= 35 ? 'mostly films' : 'films and series alike';
  const loves = genres.slice(0, 2).map((g) => g.genre).join(' and ');
  const favourites = [...done].sort((a, b) => b.rating.stars - a.rating.stars).slice(0, 4);
  return {
    headline: `${loves ? `Loves ${loves}` : 'Still exploring'}, ${critic}`,
    detail: `Watches ${format}${decade ? `, drawn to the ${decade}` : ''}.`,
    genres, average, series, favourites,
  };
}

export function TasteStory({ ratings, onOpen, title = 'Your taste' }) {
  const colors = useThemeColors();
  const taste = useMemo(() => describeTaste(ratings), [ratings]);
  const heading = { ...TYPOGRAPHY.title, color: colors.text, marginBottom: SPACING.sm };
  if (!taste) {
    return <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary, textAlign: 'center', padding: 20 }}>Rate a few titles and a taste profile appears here.</Text>;
  }
  return (
    <Animated.View entering={FadeInDown.duration(320)} style={{ paddingHorizontal: 20 }}>
      <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.primary }}>{title}</Text>
      <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 21, lineHeight: 27, color: colors.text, marginTop: 2 }}>{taste.headline}</Text>
      <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.textSecondary, marginTop: 4, marginBottom: SPACING.lg }}>{taste.detail}</Text>

      <Text style={heading}>All-time favourites</Text>
      <View style={{ flexDirection: 'row', gap: 8, marginBottom: SPACING.lg }}>
        {[0, 1, 2, 3].map((i) => {
          const item = taste.favourites[i];
          if (!item) return <View key={i} style={{ flex: 1 }} />;
          return (
            <MorphSource key={item.content.id} style={{ flex: 1 }} radius={10} poster={item.content.thumbnailUrl}>
              {(open) => (
                <PressScale onPress={() => onOpen(item.content.id, open)} accessibilityLabel={`${item.content.name}, rated ${item.rating.stars}`}>
                  <Image source={{ uri: item.content.thumbnailUrl }} style={{ width: '100%', aspectRatio: 2 / 3, borderRadius: 10, backgroundColor: colors.surface }} />
                  <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text, textAlign: 'center', marginTop: 4 }}>{item.rating.stars}</Text>
                </PressScale>
              )}
            </MorphSource>
          );
        })}
      </View>

      <View style={[styles.card, { backgroundColor: colors.surface }]}>
        {taste.genres.map((g) => (
          <View key={g.genre} style={{ marginBottom: 12 }}>
            <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginBottom: 5 }}>
              <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text }}>{g.genre}</Text>
              <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>{g.share}%</Text>
            </View>
            <View style={{ height: 6, borderRadius: 3, backgroundColor: `${colors.primary}22` }}>
              <View style={{ height: 6, borderRadius: 3, width: `${g.share}%`, backgroundColor: colors.primary }} />
            </View>
          </View>
        ))}
        <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 4 }}>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary }}>{100 - taste.series}% films · {taste.series}% series</Text>
          <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.text }}>Average {taste.average.toFixed(1)}/10</Text>
        </View>
      </View>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  ring: { width: AVATAR + 10, height: AVATAR + 10, borderRadius: (AVATAR + 10) / 2, borderWidth: 2, alignItems: 'center', justifyContent: 'center' },
  avatar: { width: AVATAR, height: AVATAR, borderRadius: AVATAR / 2 },
  stats: { flexDirection: 'row', justifyContent: 'space-around', marginHorizontal: 20, marginTop: 16, marginBottom: 20, paddingVertical: 14, borderRadius: 20 },
  card: { borderRadius: 20, padding: 16, marginBottom: 20 },
});
