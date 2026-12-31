import React, { useEffect, useState } from 'react';
import { View, Text, FlatList, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
// See CfinderScreen.js for why this needs the safe-area-context version,
// not the core react-native one, same headerless-screen-on-Android issue.
import { SafeAreaView } from 'react-native-safe-area-context';
import { ArrowLeft } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { auth } from '../services/firebase';
import { MorphSource, runMorph } from '../components/CardMorph';
import { getCfinderShare, ensureContentForTmdbItem } from '../services/cfinder';
import { CFINDER_STEPS } from '../data/cfinderQuestions';
import Buttercup from '../components/Buttercup';
import RatingBadge from '../components/RatingBadge';

const MOOD_LABELS = Object.fromEntries(
  CFINDER_STEPS.find((s) => s.key === 'mood').options.map((o) => [o.value, o.label])
);

// Everyone in the chat opens the SAME snapshot (see shareCfinderResult) ,
// not a live re-run of the sender's own query, so it stays exactly what
// was shared even if the sender's ratings/watchlist change afterward.
// Expired shares (5 days, see services/cfinder.js) show a clear "this one
// expired" state instead of stale or broken content.
export default function CfinderSharedResultScreen({ navigation, route }) {
  const colors = useThemeColors();
  const shareId = route?.params?.shareId;
  const [state, setState] = useState('loading'); // loading | ready | expired
  const [share, setShare] = useState(null);

  useEffect(() => {
    if (!shareId) { setState('expired'); return; }
    getCfinderShare(shareId).then((res) => {
      if (res.expired) { setState('expired'); return; }
      setShare(res.share);
      setState('ready');
    }).catch(() => setState('expired'));
  }, [shareId]);

  const openDetail = async (item, open) => {
    Haptics.selectionAsync();
    // With `open` (card-morph) the lookup runs in parallel with the animation.
    await runMorph(open, async () => {
      try {
        const contentId = await ensureContentForTmdbItem(item, auth.currentUser?.uid);
        return () => navigation.navigate('ContentDetail', { contentId, morph: !!open });
      } catch (err) {
        return null;
      }
    });
  };

  if (state === 'loading') {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center' }}>
        <ActivityIndicator color={colors.primary} />
      </SafeAreaView>
    );
  }

  if (state === 'expired') {
    return (
      <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg, alignItems: 'center', justifyContent: 'center', padding: 32 }}>
        <TouchableOpacity onPress={() => navigation.goBack()} style={{ position: 'absolute', top: 16, left: 20 }} hitSlop={8}>
          <ArrowLeft size={20} color={colors.text} />
        </TouchableOpacity>
        <Buttercup size={80} pose="sleepy" />
        <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 18, color: colors.text, marginTop: 18, textAlign: 'center' }}>
          This pick list has expired
        </Text>
        <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 6, textAlign: 'center' }}>
          Cfinder shares only stick around for 5 days. Run a fresh search to get new picks.
        </Text>
      </SafeAreaView>
    );
  }

  return (
    <SafeAreaView style={{ flex: 1, backgroundColor: colors.bg }}>
    <FlatList
      style={{ backgroundColor: colors.bg }}
      data={share.picks}
      keyExtractor={(item) => item.tmdbId}
      numColumns={2}
      columnWrapperStyle={{ justifyContent: 'space-between' }}
      contentContainerStyle={{ padding: 20, paddingBottom: 48 }}
      ListHeaderComponent={
        <View style={{ marginBottom: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', gap: 10, marginBottom: 4 }}>
            <TouchableOpacity onPress={() => navigation.goBack()} hitSlop={8}>
              <ArrowLeft size={20} color={colors.text} />
            </TouchableOpacity>
            <Text style={{ fontFamily: 'Fredoka-SemiBold', fontSize: 19, color: colors.text }}>
              {share.senderName}'s Cfinder picks
            </Text>
          </View>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginLeft: 30 }}>
            {MOOD_LABELS[share.answers?.mood] || ''} · {share.answers?.mediaType === 'tv' ? 'TV' : 'Movie'} night
          </Text>
        </View>
      }
      renderItem={({ item }) => (
        <MorphSource
          style={{ width: '48%', marginBottom: 18 }}
          radius={14}
          poster={item.posterUrl}
          nativeImage
          decor={item.tmdbRating != null ? (
            <View style={{ position: 'absolute', top: 6, right: 6 }}>
              <RatingBadge rating={item.tmdbRating} size="sm" />
            </View>
          ) : null}
        >
        {(open) => (
        <TouchableOpacity
          activeOpacity={0.85}
          onPress={() => openDetail(item, open)}
          style={{ width: '100%' }}
        >
          <View style={{ position: 'relative' }}>
            {item.posterUrl ? (
              <Image
                source={{ uri: item.posterUrl }}
                style={{ width: '100%', aspectRatio: 2 / 3, borderRadius: 14, backgroundColor: colors.surface }}
              />
            ) : (
              <View style={{ width: '100%', aspectRatio: 2 / 3, borderRadius: 14, backgroundColor: colors.surface }} />
            )}
            {item.tmdbRating != null && (
              <View style={{ position: 'absolute', top: 6, right: 6 }}>
                <RatingBadge rating={item.tmdbRating} size="sm" />
              </View>
            )}
            {item.inWatchlist && (
              <View style={{
                position: 'absolute', bottom: 6, left: 6,
                backgroundColor: 'rgba(0,0,0,0.65)', borderRadius: 999, paddingVertical: 3, paddingHorizontal: 8,
              }}>
                <Text style={{ color: '#fff', ...TYPOGRAPHY.tiny }}>
                  {share.senderName?.split(' ')[0] || 'They'} already had this listed
                </Text>
              </View>
            )}
          </View>
          <Text style={{ color: colors.text, ...TYPOGRAPHY.captionBold, marginTop: 8 }} numberOfLines={2}>
            {item.name}
          </Text>
          <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.micro, marginTop: 2 }}>
            {item.year || ''}
          </Text>
        </TouchableOpacity>
        )}
        </MorphSource>
      )}
    />
    </SafeAreaView>
  );
}
