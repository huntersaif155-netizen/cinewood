import React from 'react';
import { View, Text, TouchableOpacity } from 'react-native';
import { Image } from 'expo-image';
import { User } from 'lucide-react-native';
import { useThemeColors } from '../../theme/palette';
import FollowButton from '../../components/FollowButton';
import styles from './styles';

// ─── Cast member card ────────────────────────────────────────────────────────
// Memoized — person/isFollowing/followBusy only change for the specific card
// that was actually touched, and onPress/onToggleFollow are now stable
// (useCallback'd) parent handlers, so an unrelated screen re-render (typing
// a comment, submitting a rating, scrolling) no longer re-renders every
// cast card. onPress/onToggleFollow take the raw handler now — this card
// binds `person` itself when calling them, instead of the parent
// pre-binding a fresh closure per card on every render.
const CastCard = React.memo(function CastCard({ person, onPress, isFollowing, onToggleFollow, followBusy, onLongPress }) {
  const colors = useThemeColors();
  return (
    <View style={styles.castCard}>
      <TouchableOpacity
        activeOpacity={0.75}
        onPress={() => onPress(person)}
        onLongPress={onLongPress ? () => onLongPress(person) : undefined}
        delayLongPress={280}
      >
        <View>
          {person.profileUrl ? (
            <Image
              source={{ uri: person.profileUrl }}
              style={[styles.castPhoto, { backgroundColor: colors.surface }]}
              contentFit="cover"
              transition={120}
              cachePolicy="disk"
              priority="low"
            />
          ) : (
            <View style={[styles.castPhoto, styles.castPhotoPlaceholder, { backgroundColor: colors.surface }]}>
              <User size={20} color={colors.textSecondary} />
            </View>
          )}
        </View>
        <Text style={[styles.castName, { color: colors.text }]} numberOfLines={1}>{person.name}</Text>
        {!!person.character && (
          <Text style={[styles.castChar, { color: colors.textSecondary }]} numberOfLines={1}>{person.character}</Text>
        )}
      </TouchableOpacity>
      {/* Was nested inside the TouchableOpacity above — a Pressable (which
          FollowButton is built on, via PressScale) inside a TouchableOpacity
          means two different touch-responder implementations negotiating
          over the same tap, which is flaky by nature: which one "wins" can
          vary by timing/device rather than always being the inner one. Now
          a sibling with its own absolute-positioned hit box instead, so the
          two are never in the same responder tree and there's nothing to
          negotiate — whichever is topmost at that pixel gets the touch,
          deterministically. Position is computed to land in the same visual
          spot as before (bottom-right corner of the 64x64 photo, which sits
          at castCard's top edge): badge top = photo height(64) - original
          bottom offset(4) - badge height(26); badge right = original
          right offset(-2) + the 8px the photo was inset by centering
          inside castCard's wider (80) column. */}
      <FollowButton
        iconOnly
        isFollowing={isFollowing}
        busy={followBusy}
        onToggle={() => onToggleFollow(person, 'Acting')}
        style={styles.castFollowBadge}
      />
    </View>
  );
});

export default CastCard;
