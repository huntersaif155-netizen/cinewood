import React, { useEffect, useState } from 'react';
import { Modal, View, Text, TouchableOpacity, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import { BlurView } from 'expo-blur';
import { Film, X } from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY, SPACING, RADIUS } from '../theme/tokens';
import { getRatingsForContent } from '../services/db';
import RatingBadge from './RatingBadge';

export default function FriendsRatingsModal({ visible, content, onClose }) {
  const colors = useThemeColors();
  const [ratings, setRatings] = useState([]);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!visible || !content) return;
    setLoading(true);
    getRatingsForContent(content.id)
      .then(setRatings)
      .finally(() => setLoading(false));
  }, [visible, content]);

  return (
    <Modal visible={visible} transparent animationType="fade" onRequestClose={onClose}>
      <BlurView intensity={40} tint="dark" style={{ flex: 1 }}>
      <TouchableOpacity
        style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.3)', justifyContent: 'center', padding: 20 }}
        activeOpacity={1}
        onPress={onClose}
      >
        <TouchableOpacity
          activeOpacity={1}
          style={{ backgroundColor: colors.surface, borderRadius: RADIUS.card, padding: 20, borderWidth: 1, borderColor: colors.border, maxHeight: '70%' }}
          onPress={() => {}}
        >
          <View className="flex-row items-center gap-2.5">
            {content?.thumbnailUrl ? (
              <Image source={{ uri: content.thumbnailUrl }} style={{ width: 44, height: 60, borderRadius: 8, backgroundColor: colors.bg }} />
            ) : (
              <View
                className="items-center justify-center"
                style={{ width: 44, height: 60, borderRadius: 8, backgroundColor: colors.bg }}
              >
                <Film size={20} color={colors.textSecondary} />
              </View>
            )}
            <Text style={{ flex: 1, ...TYPOGRAPHY.headingSmall, color: colors.text }} numberOfLines={2}>
              {content?.name}
            </Text>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 8, bottom: 8, left: 8, right: 8 }}>
              <X size={22} color={colors.textSecondary} />
            </TouchableOpacity>
          </View>

          {loading ? (
            <ActivityIndicator color={colors.primary} style={{ marginVertical: 20 }} />
          ) : ratings.length === 0 ? (
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginVertical: 20, textAlign: 'center' }}>
              No ratings yet.
            </Text>
          ) : (
            <View style={{ marginTop: SPACING.md }}>
              {ratings.map((r) => (
                <View
                  key={r.id}
                  className="flex-row justify-between items-center py-2.5 border-b"
                  style={{ borderColor: colors.border }}
                >
                  <Text style={{ ...TYPOGRAPHY.body, color: colors.text }}>{r.userName}</Text>
                  <RatingBadge rating={r.stars} showDenom size="sm" />
                </View>
              ))}
            </View>
          )}
        </TouchableOpacity>
      </TouchableOpacity>
      </BlurView>
    </Modal>
  );
}
