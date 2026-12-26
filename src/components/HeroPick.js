import React, { useEffect, useRef } from 'react';
import { View, Text, TouchableOpacity, Animated, StyleSheet } from 'react-native';
import { Image } from 'expo-image';
import { LinearGradient } from 'expo-linear-gradient';
import * as Haptics from 'expo-haptics';
import { useThemeColors } from '../theme/palette';
import { SPACING, RADIUS, DURATION, EASE, shadow, PRESS_SCALE, TYPOGRAPHY } from '../theme/tokens';
import RatingBadge from './RatingBadge';
import Buttercup from './Buttercup';
import { MorphSource } from './CardMorph';

const HERO_HEIGHT = 240;

// Turns the computed `reason` (see services/recommendations.js, real
// signal, not copy from a rotation) into a sentence. Kept here rather than
// in the service so the service stays about data and this stays about
// voice, if the phrasing needs to change, it changes in exactly one place.
function reasonLine(reason) {
  if (!reason) return "Something I think you'll want to watch tonight.";
  if (reason.type === 'seed') {
    return reason.title
      ? `Because you loved ${reason.title}, I think you're ready for this one.`
      : "Picked from everything you've loved lately.";
  }
  if (reason.type === 'tag') {
    return `You've been on a bit of a ${reason.tag} streak, this fits right in.`;
  }
  if (reason.type === 'genre') {
    return `${reason.genre} has been your genre lately, so I put this one first.`;
  }
  return "Something I think you'll want to watch tonight.";
}

/**
 * Home's signature element, one title a day, presented as Buttercup
 * making the case for it, with a reason grounded in the same taste engine
 * (services/tasteProfile.js) that drives every other row. Not a carousel
 * item: the whole point is that it's the one thing on the screen that
 * isn't a shelf.
 */
export default function HeroPick({ pick, onSelect }) {
  const colors = useThemeColors();
  const scale = useRef(new Animated.Value(1)).current;
  const entrance = useRef(new Animated.Value(0)).current;

  useEffect(() => {
    entrance.setValue(0);
    Animated.timing(entrance, {
      toValue: 1, duration: DURATION.modal, easing: EASE.standard, useNativeDriver: true,
    }).start();
  }, [pick?.item?.tmdbId, pick?.item?.id]);

  if (!pick?.item) return null;
  const { item, reason } = pick;
  const backdrop = item.backdropUrl;
  const poster = item.posterUrl || item.thumbnailUrl;

  const pressIn = () => Animated.timing(scale, { toValue: PRESS_SCALE, duration: DURATION.press, easing: EASE.standard, useNativeDriver: true }).start();
  const pressOut = () => Animated.timing(scale, { toValue: 1, duration: DURATION.press, easing: EASE.standard, useNativeDriver: true }).start();

  // Static replica of the card's interior, drawn inside the traveling image
  // layer of the card-morph (components/CardMorph.js) so the card looks
  // identical on the first frame of the morph. Buttercup is deliberately not
  // animated here, a second animated copy would restart mid-morph.
  const heroVisual = (
    <>
      {backdrop ? (
        <Image source={{ uri: backdrop }} style={StyleSheet.absoluteFill} contentFit="cover" cachePolicy="memory-disk" transition={0} />
      ) : (
        <LinearGradient colors={[colors.primary, colors.secondary]} start={{ x: 0, y: 0 }} end={{ x: 1, y: 1 }} style={StyleSheet.absoluteFill} />
      )}
      <LinearGradient colors={['transparent', 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0.88)']} locations={[0, 0.5, 1]} style={StyleSheet.absoluteFill} />
      {!backdrop && poster && (
        <Image source={{ uri: poster }} style={styles.fallbackPoster} contentFit="cover" cachePolicy="memory-disk" transition={0} />
      )}
      <View style={styles.buttercupWrap}>
        <Buttercup size={56} pose="pointing" />
      </View>
      <View style={[styles.content, { position: 'absolute', left: 0, right: 0, bottom: 0 }]}>
        <View style={styles.eyebrowRow}>
          <Text style={styles.eyebrow}>BUTTERCUP'S PICK</Text>
          {item.tmdbRating != null && <RatingBadge rating={item.tmdbRating} size="sm" />}
        </View>
        <Text style={styles.title} numberOfLines={2}>{item.name}</Text>
        <Text style={styles.reason} numberOfLines={2}>{reasonLine(reason)}</Text>
      </View>
    </>
  );

  const opacity = entrance;
  const translateY = entrance.interpolate({ inputRange: [0, 1], outputRange: [10, 0] });

  return (
    <Animated.View style={{ opacity, transform: [{ translateY }, { scale }] }}>
      <MorphSource
        box={{ x: 0, y: 0, wFrac: 1, h: HERO_HEIGHT }}
        radius={RADIUS.xl}
        bg={colors.surface}
        visual={heroVisual}
      >
      {(open, quick) => (
      <TouchableOpacity
        activeOpacity={1}
        onPressIn={pressIn}
        onPressOut={pressOut}
        onLongPress={() => quick(item)}
        delayLongPress={320}
        onPress={() => { Haptics.selectionAsync(); onSelect(item, open); }}
        style={[styles.card, { borderRadius: RADIUS.xl, backgroundColor: colors.surface }, shadow(colors, 'float')]}
      >
        {backdrop ? (
          <Image
            source={{ uri: backdrop }}
            style={StyleSheet.absoluteFill}
            contentFit="cover"
            transition={200}
            cachePolicy="memory-disk"
          />
        ) : (
          <LinearGradient
            colors={[colors.primary, colors.secondary]}
            start={{ x: 0, y: 0 }}
            end={{ x: 1, y: 1 }}
            style={StyleSheet.absoluteFill}
          />
        )}

        <LinearGradient
          colors={['transparent', 'rgba(0,0,0,0.55)', 'rgba(0,0,0,0.88)']}
          locations={[0, 0.5, 1]}
          style={StyleSheet.absoluteFill}
        />

        {!backdrop && poster && (
          <Image
            source={{ uri: poster }}
            style={styles.fallbackPoster}
            contentFit="cover"
            transition={200}
            cachePolicy="memory-disk"
          />
        )}

        <View style={styles.buttercupWrap}>
          <Buttercup size={56} pose="pointing" animated />
        </View>

        <View style={styles.content}>
          <View style={styles.eyebrowRow}>
            <Text style={styles.eyebrow}>BUTTERCUP'S PICK</Text>
            {item.tmdbRating != null && <RatingBadge rating={item.tmdbRating} size="sm" />}
          </View>
          <Text style={styles.title} numberOfLines={2}>{item.name}</Text>
          <Text style={styles.reason} numberOfLines={2}>{reasonLine(reason)}</Text>
        </View>
      </TouchableOpacity>
      )}
      </MorphSource>
    </Animated.View>
  );
}

const styles = StyleSheet.create({
  card: {
    height: HERO_HEIGHT,
    overflow: 'hidden',
    justifyContent: 'flex-end',
  },
  fallbackPoster: {
    position: 'absolute',
    right: 18,
    top: 18,
    width: 92,
    height: 138,
    borderRadius: RADIUS.md,
  },
  buttercupWrap: {
    position: 'absolute',
    top: SPACING.md,
    left: SPACING.md,
  },
  content: {
    padding: SPACING.base,
    paddingTop: SPACING.lg,
  },
  eyebrowRow: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  eyebrow: {
    color: '#FFFFFF',
    opacity: 0.85,
    ...TYPOGRAPHY.overline,
    letterSpacing: 1.2,
  },
  title: {
    color: '#FFFFFF',
    fontSize: 25,
    fontFamily: 'Fredoka-SemiBold',
    marginTop: 4,
  },
  reason: {
    color: '#FFFFFF',
    opacity: 0.92,
    ...TYPOGRAPHY.bodySmall,
    marginTop: 6,
    lineHeight: 18,
  },
});
