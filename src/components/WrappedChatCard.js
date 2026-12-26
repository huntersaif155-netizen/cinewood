import React, { useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity, StyleSheet, Animated } from 'react-native';
import { Film, Clock, ArrowRight } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import Buttercup from './Buttercup';

// The card dropped into a chat when someone shares their Wrapped (see
// sendWrappedMessage in db.js). Only carries a compact snapshot — tapping
// it opens the real WrappedScreen, which recomputes the OWNER's stats live
// via computeWrapped(ownerId, ...). Nothing here is the recipient's own
// data, and nothing here is stale/duplicated — it's just enough of a
// preview to make tapping worth it.
export default function WrappedChatCard({ message, currentUser, navigation }) {
  const colors = useThemeColors();
  const wrapped = message.wrapped || {};
  const isOwn = wrapped.ownerId === currentUser?.uid;

  const fadeAnim = useRef(new Animated.Value(0)).current;
  const scaleAnim = useRef(new Animated.Value(0.9)).current;

  useEffect(() => {
    Animated.parallel([
      Animated.timing(fadeAnim, { toValue: 1, duration: 260, useNativeDriver: true }),
      Animated.spring(scaleAnim, { toValue: 1, useNativeDriver: true, speed: 22, bounciness: 9 }),
    ]).start();
  }, []);

  const handlePress = () => {
    Haptics.selectionAsync();
    navigation.navigate('Wrapped', {
      period: wrapped.period,
      refDate: wrapped.refDate,
      userId: wrapped.ownerId,
      userName: wrapped.ownerName,
    });
  };

  return (
    <Animated.View style={{ opacity: fadeAnim, transform: [{ scale: scaleAnim }], maxWidth: '92%' }}>
      <TouchableOpacity
        activeOpacity={0.88}
        onPress={handlePress}
        style={[styles.card, { backgroundColor: '#1B1220', borderColor: colors.border }]}
      >
        <View style={styles.buttercupWrap}>
          <Buttercup size={54} pose="excited" animated={false} />
        </View>

        <View style={{ flex: 1 }}>
          <Text style={styles.title} numberOfLines={1}>
            🎬 {isOwn ? 'Your' : `${wrapped.ownerName || 'Someone'}'s`} {wrapped.label} Wrapped
          </Text>
          <View style={styles.statRow}>
            <Film size={12} color="#FF9A7E" />
            <Text style={styles.statText}>{wrapped.totalRatings} titles rated</Text>
            <Text style={styles.dot}>•</Text>
            <Clock size={12} color="#FF9A7E" />
            <Text style={styles.statText}>{wrapped.hoursWatched}h watched</Text>
          </View>
          <View style={styles.ctaRow}>
            <Text style={styles.cta}>See {isOwn ? 'your' : 'their'} month</Text>
            <ArrowRight size={13} color="#FF9A7E" />
          </View>
        </View>
      </TouchableOpacity>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    flexDirection: 'row', alignItems: 'center', gap: 12,
    borderRadius: 20, borderWidth: 1, padding: 14, width: 270,
  },
  buttercupWrap: { width: 54, height: 54, alignItems: 'center', justifyContent: 'center' },
  title: { fontFamily: 'Fredoka-SemiBold', fontSize: 14, color: '#FDF6EC' },
  statRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 6 },
  statText: { ...TYPOGRAPHY.overline, color: 'rgba(253,246,236,0.75)' },
  dot: { color: 'rgba(253,246,236,0.4)', fontSize: 11, marginHorizontal: 2 },
  ctaRow: { flexDirection: 'row', alignItems: 'center', gap: 4, marginTop: 8 },
  cta: { ...TYPOGRAPHY.captionBold, color: '#FF9A7E' },
});
