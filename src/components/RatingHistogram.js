import React, { useState } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Modal, FlatList } from 'react-native';
import { Image } from 'expo-image';
import { X, ChevronRight, Film, User } from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';

// Two modes:
// - items: [{ content, rating }] — a profile's ratings across many titles.
//   Tapping a bar shows which titles landed there (used on Profile / PublicProfile).
// - ratings: [{ userName, stars, ... }] — one title's ratings from many people.
//   Tapping a bar shows who rated it that way (used on ContentDetail — no change needed there).
export default function RatingHistogram({ items, ratings, onSelectContent }) {
  const colors = useThemeColors();
  const [openBucket, setOpenBucket] = useState(null);
  const mode = items ? 'byTitle' : 'byPerson';
  const source = items || ratings;

  if (!source || source.length === 0) return null;

  const buckets = Array.from({ length: 10 }, () => []);
  source.forEach((entry) => {
    const stars = mode === 'byTitle' ? entry.rating.stars : entry.stars;
    const bucket = Math.min(10, Math.max(1, Math.round(stars))) - 1;
    buckets[bucket].push(entry);
  });
  const max = Math.max(...buckets.map((b) => b.length), 1);
  const openItems = openBucket ? buckets[openBucket - 1] : [];

  return (
    <View style={[styles.wrap, { backgroundColor: colors.surface, borderColor: colors.border }]}>
      <Text style={[styles.title, { color: colors.text }]}>Rating Distribution</Text>
      <Text style={[styles.subtitle, { color: colors.textSecondary }]}>
        {mode === 'byTitle' ? 'Tap a bar to see those titles' : 'Tap a bar to see who rated it that way'}
      </Text>
      <View style={styles.barsRow}>
        {buckets.map((bucketItems, i) => {
          const heightPct = (bucketItems.length / max) * 100;
          return (
            <TouchableOpacity
              key={i}
              style={styles.barCol}
              activeOpacity={bucketItems.length > 0 ? 0.6 : 1}
              disabled={bucketItems.length === 0}
              onPress={() => setOpenBucket(i + 1)}
            >
              <Text style={[styles.barCount, { color: colors.textSecondary }]}>{bucketItems.length > 0 ? bucketItems.length : ''}</Text>
              <View style={[styles.barTrack, { backgroundColor: colors.bg }]}>
                <View style={[styles.barFill, { height: `${heightPct}%`, backgroundColor: colors.primary }]} />
              </View>
              <Text style={[styles.barLabel, { color: colors.textSecondary }]}>{i + 1}</Text>
            </TouchableOpacity>
          );
        })}
      </View>

      <Modal visible={!!openBucket} transparent animationType="slide" onRequestClose={() => setOpenBucket(null)}>
        <TouchableOpacity style={styles.sheetBackdrop} activeOpacity={1} onPress={() => setOpenBucket(null)}>
          <TouchableOpacity activeOpacity={1} style={[styles.sheet, { backgroundColor: colors.bg }]} onPress={() => {}}>
            <View style={[styles.sheetHandle, { backgroundColor: colors.border }]} />
            <View style={styles.sheetHeader}>
              <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>Rated {openBucket} ★</Text>
              <TouchableOpacity onPress={() => setOpenBucket(null)}>
                <X size={22} color={colors.textSecondary} />
              </TouchableOpacity>
            </View>
            <FlatList
              data={openItems}
              keyExtractor={(entry, i) => (mode === 'byTitle' ? entry.content.id : entry.id || String(i))}
              contentContainerStyle={{ paddingBottom: 32 }}
              removeClippedSubviews
              initialNumToRender={12}
              windowSize={7}
              renderItem={({ item: entry }) =>
                mode === 'byTitle' ? (
                  <TouchableOpacity
                    style={styles.sheetRow}
                    activeOpacity={0.7}
                    onPress={() => {
                      setOpenBucket(null);
                      onSelectContent?.(entry.content);
                    }}
                  >
                    {entry.content.thumbnailUrl ? (
                      <Image
                        source={{ uri: entry.content.thumbnailUrl }}
                        style={[styles.sheetPoster, { backgroundColor: colors.surface }]}
                        contentFit="cover"
                        transition={150}
                        cachePolicy="memory-disk"
                      />
                    ) : (
                      <View style={[styles.sheetPoster, styles.sheetPosterPlaceholder, { backgroundColor: colors.surface }]}>
                        <Film size={16} color={colors.textSecondary} />
                      </View>
                    )}
                    <Text style={{ flex: 1, ...TYPOGRAPHY.body, color: colors.text }} numberOfLines={1}>{entry.content.name}</Text>
                    <ChevronRight size={16} color={colors.textSecondary} />
                  </TouchableOpacity>
                ) : (
                  <View style={styles.sheetRow}>
                    <View style={[styles.sheetPoster, styles.sheetPosterPlaceholder, { borderRadius: 17, backgroundColor: colors.surface }]}>
                      <User size={16} color={colors.textSecondary} />
                    </View>
                    <Text style={{ flex: 1, ...TYPOGRAPHY.body, color: colors.text }} numberOfLines={1}>{entry.userName || 'Someone'}</Text>
                  </View>
                )
              }
            />
          </TouchableOpacity>
        </TouchableOpacity>
      </Modal>
    </View>
  );
}

const BAR_TRACK_HEIGHT = 70;

const styles = StyleSheet.create({
  wrap: { borderRadius: 14, borderWidth: 1, padding: 14, marginBottom: 20 },
  title: { ...TYPOGRAPHY.bodySmallBold },
  subtitle: { fontSize: 11, marginBottom: 8, marginTop: 1, fontFamily: 'Nunito' },
  barsRow: { flexDirection: 'row', alignItems: 'flex-end', justifyContent: 'space-between' },
  barCol: { alignItems: 'center', flex: 1 },
  barCount: { fontSize: 9, height: 12, marginBottom: 2, fontFamily: 'Nunito' },
  barTrack: { width: '60%', height: BAR_TRACK_HEIGHT, justifyContent: 'flex-end', borderRadius: 4, overflow: 'hidden' },
  barFill: { width: '100%', borderRadius: 4 },
  barLabel: { fontSize: 10, marginTop: 4, fontFamily: 'Nunito' },
  sheetBackdrop: { flex: 1, backgroundColor: 'rgba(0,0,0,0.5)', justifyContent: 'flex-end' },
  sheet: { borderTopLeftRadius: 22, borderTopRightRadius: 22, paddingHorizontal: 16, paddingTop: 8, maxHeight: '75%' },
  sheetHandle: { width: 36, height: 4, borderRadius: 2, alignSelf: 'center', marginBottom: 8 },
  sheetHeader: { flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 8 },
  sheetRow: { flexDirection: 'row', alignItems: 'center', gap: 8, paddingVertical: 8 },
  sheetPoster: { width: 34, height: 51, borderRadius: 4 },
  sheetPosterPlaceholder: { alignItems: 'center', justifyContent: 'center' },
});
