import React, { useEffect, useRef, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, ScrollView, Animated, StyleSheet, Dimensions } from 'react-native';
import { BlurView } from 'expo-blur';
import { X, Check, Lock, Share2, Pin, PinOff } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { getBadgeRarityStats, getSquadBadgeStatus } from '../services/badges';
import BadgeMedallion from './BadgeMedallion';

function ProgressBar({ progress, color, trackColor }) {
  return (
    <View style={{ height: 8, borderRadius: 999, backgroundColor: trackColor, overflow: 'hidden' }}>
      <View style={{ width: `${Math.round(progress * 100)}%`, height: '100%', backgroundColor: color, borderRadius: 999 }} />
    </View>
  );
}

function formatDate(d) {
  if (!d) return '';
  return d.toLocaleDateString(undefined, { month: 'short', day: 'numeric', year: 'numeric' });
}

// badge: from getBadgeShelfData — { unlocked, progress, progressLabel, earnedAt, ... }
export default function BadgeDetailSheet({ badge, visible, onClose, userId, isSelf, isFeatured, onToggleFeatured, onShare }) {
  const colors = useThemeColors();
  const translateY = useRef(new Animated.Value(400)).current;
  const [rarityStats, setRarityStats] = useState(null);
  const [squad, setSquad] = useState(null);

  useEffect(() => {
    if (!visible || !badge) return;
    Animated.spring(translateY, { toValue: 0, useNativeDriver: true, friction: 9, tension: 70 }).start();
    setRarityStats(null);
    setSquad(null);
    getBadgeRarityStats(badge.id).then(setRarityStats).catch(() => {});
    if (userId) getSquadBadgeStatus(userId, badge.id).then(setSquad).catch(() => setSquad([]));
  }, [visible, badge?.id]);

  const handleClose = () => {
    Animated.timing(translateY, { toValue: 400, duration: 180, useNativeDriver: true }).start(() => onClose());
  };

  if (!badge) return null;
  const current = badge.progressLabel ? Number(badge.progressLabel.split('/')[0]) : null;
  const target = badge.progressLabel ? Number(badge.progressLabel.split('/')[1]) : null;
  const remaining = target != null ? Math.max(0, target - (current || 0)) : null;

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={handleClose}>
      <BlurView intensity={45} tint="dark" style={StyleSheet.absoluteFill}>
        <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={handleClose} />
        <Animated.View
          style={[
            styles.sheet,
            { backgroundColor: colors.surface, borderColor: colors.border, transform: [{ translateY }] },
          ]}
        >
          <View style={styles.grabber} />
          <TouchableOpacity onPress={handleClose} style={[styles.closeBtn, { backgroundColor: colors.bg }]}>
            <X size={16} color={colors.textSecondary} />
          </TouchableOpacity>

          <ScrollView contentContainerStyle={{ alignItems: 'center', paddingBottom: 8 }} showsVerticalScrollIndicator={false}>
            <View style={{ marginTop: 4, marginBottom: 8 }}>
              <BadgeMedallion badge={badge} size="lg" />
            </View>

            {badge.unlocked ? (
              <>
                {badge.isProgressive && badge.levelLabel && (
                  <Text style={{ color: colors.text, ...TYPOGRAPHY.bodyBold, marginBottom: 2 }}>
                    {badge.levelLabel}
                  </Text>
                )}
                <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.captionBold }}>
                  Unlocked {formatDate(badge.earnedAt)}
                </Text>

                <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, textAlign: 'center', marginTop: 10, paddingHorizontal: 8 }}>
                  {badge.description}
                </Text>

                {badge.isProgressive && !badge.isMaxed && (
                  <View style={{ width: '100%', marginTop: 16 }}>
                    <ProgressBar progress={badge.progress || 0} color={colors.primary} trackColor={colors.bg} />
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
                      <Text style={{ color: colors.text, ...TYPOGRAPHY.captionBold }}>{badge.progressLabel}</Text>
                      <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption }}>
                        Next: {badge.nextLevelLabel}
                      </Text>
                    </View>
                    {badge.nextUnlocks && (
                      <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, marginTop: 8, textAlign: 'center' }}>
                        Unlocks: {badge.nextUnlocks}
                      </Text>
                    )}
                  </View>
                )}
                {badge.isProgressive && badge.isMaxed && (
                  <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, marginTop: 8 }}>
                    Max level reached
                  </Text>
                )}

                <View style={{ flexDirection: 'row', gap: 10, marginTop: 16 }}>
                  {isSelf && (
                    <TouchableOpacity
                      activeOpacity={0.85}
                      onPress={() => { Haptics.selectionAsync(); onToggleFeatured?.(badge); }}
                      style={[styles.pillBtn, { backgroundColor: isFeatured ? colors.primary : colors.bg, borderColor: isFeatured ? colors.primary : colors.border }]}
                    >
                      {isFeatured ? <PinOff size={14} color="#fff" /> : <Pin size={14} color={colors.text} />}
                      <Text style={{ color: isFeatured ? '#fff' : colors.text, ...TYPOGRAPHY.captionBold }}>
                        {isFeatured ? 'Featured' : 'Pin to Profile'}
                      </Text>
                    </TouchableOpacity>
                  )}
                  <TouchableOpacity
                    activeOpacity={0.85}
                    onPress={() => onShare?.(badge)}
                    style={[styles.pillBtn, { backgroundColor: colors.bg, borderColor: colors.border }]}
                  >
                    <Share2 size={14} color={colors.text} />
                    <Text style={{ color: colors.text, ...TYPOGRAPHY.captionBold }}>Share</Text>
                  </TouchableOpacity>
                </View>
              </>
            ) : (
              <View style={{ width: '100%', marginTop: 12 }}>
                <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, textAlign: 'center' }}>
                  {badge.description}
                </Text>

                {target != null && (
                  <View style={{ marginTop: 16 }}>
                    <ProgressBar progress={badge.progress || 0} color={colors.primary} trackColor={colors.bg} />
                    <View style={{ flexDirection: 'row', justifyContent: 'space-between', marginTop: 6 }}>
                      <Text style={{ color: colors.text, ...TYPOGRAPHY.captionBold }}>{badge.progressLabel}</Text>
                      <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption }}>
                        {remaining === 0 ? 'Almost there!' : `${remaining} more to unlock`}
                      </Text>
                    </View>
                  </View>
                )}

                <View style={[styles.howToCard, { backgroundColor: colors.bg, borderColor: colors.border }]}>
                  <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.overline, letterSpacing: 0.5, textTransform: 'uppercase', marginBottom: 4 }}>
                    How to unlock
                  </Text>
                  <Text style={{ color: colors.text, ...TYPOGRAPHY.caption, lineHeight: 19 }}>
                    {badge.description}
                  </Text>
                </View>
              </View>
            )}

            <View style={{ width: '100%', marginTop: 20, gap: 10 }}>
              {rarityStats && rarityStats.percent != null && (
                <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption }}>
                  🏆 Unlocked by {rarityStats.percent}% of Cinewood users
                </Text>
              )}

              {squad && squad.length > 0 && (
                <View>
                  <Text style={{ color: colors.textSecondary, ...TYPOGRAPHY.caption, marginBottom: 8 }}>
                    You're one of {squad.filter((s) => s.unlocked).length} of your {squad.length} friends with this badge.
                  </Text>
                  <View style={{ gap: 6 }}>
                    {squad.map((s) => (
                      <View key={s.userId} style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between' }}>
                        <Text style={{ color: colors.text, ...TYPOGRAPHY.caption }}>{s.name}</Text>
                        {s.unlocked
                          ? <Check size={15} color={colors.success} />
                          : <Lock size={13} color={colors.textSecondary} />}
                      </View>
                    ))}
                  </View>
                </View>
              )}
            </View>
          </ScrollView>
        </Animated.View>
      </BlurView>
    </Modal>
  );
}

const SCREEN_HEIGHT = Dimensions.get('window').height;

const styles = StyleSheet.create({
  sheet: {
    position: 'absolute', left: 0, right: 0, bottom: 0,
    maxHeight: SCREEN_HEIGHT * 0.78,
    borderTopLeftRadius: 28, borderTopRightRadius: 28, borderWidth: 1, borderBottomWidth: 0,
    paddingTop: 10, paddingHorizontal: 20, paddingBottom: 28,
  },
  grabber: {
    alignSelf: 'center', width: 36, height: 4, borderRadius: 999, backgroundColor: 'rgba(150,140,160,0.35)', marginBottom: 8,
  },
  closeBtn: {
    position: 'absolute', top: 14, right: 16, width: 28, height: 28, borderRadius: 999,
    alignItems: 'center', justifyContent: 'center', zIndex: 2,
  },
  pillBtn: {
    flexDirection: 'row', alignItems: 'center', gap: 6, paddingVertical: 9, paddingHorizontal: 16,
    borderRadius: 999, borderWidth: 1,
  },
  howToCard: {
    marginTop: 16, borderRadius: 14, borderWidth: 1, padding: 14,
  },
});
