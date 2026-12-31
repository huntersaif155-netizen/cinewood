import React from 'react';
import { View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import * as Haptics from 'expo-haptics';
import { Film, Compass, MessageCircle, User } from 'lucide-react-native';
import { Frosted } from '../components/Frostlight';
import { useThemeColors } from '../theme/palette';
import { setTabBarHeight } from '../components/CardMorph';

const TAB_ICONS = { Home: Film, Explore: Compass, Chats: MessageCircle, Profile: User };

// Finds the name of whichever screen is actually on screen right now, no
// matter how deep it's nested (Tabs -> a stack -> another stack, etc.),
// walks down through each level's own focused route until there's no
// further nested state left, which is the true bottom of the tree.
function getActiveRouteName(state) {
  if (!state) return null;
  const route = state.routes[state.index];
  if (route.state) return getActiveRouteName(route.state);
  return route.name;
}

// material-top-tabs (built on react-native-pager-view, same engine behind
// Instagram/WhatsApp's own swipeable tabs) renders its tab bar at the top
// by default, like a segmented control. Passing this as its `tabBar` prop
// swaps that out for a normal-looking bottom bar instead, the pager and
// its native drag-follow/threshold-commit swipe gesture underneath are
// completely unaffected either way; this only changes what's drawn, not
// how switching works.
//
// Hidden entirely while an individual chat thread ('Chat') is the active
// screen, so the composer can dock at the true bottom of the screen
// instead of sitting above a tab bar that has no business being visible
// during a full-screen conversation. This used to be done by ChatScreen
// itself calling navigation.getParent()?.setOptions({tabBarStyle:...}),
// an imperative "hide on focus, restore on blur" that only worked with
// bottom-tabs' own built-in tab bar rendering. A custom tabBar component
// like this one ignores tabBarStyle entirely, so that call silently did
// nothing once material-top-tabs took over, which is exactly the "tab
// bar doesn't hide, or gets stuck" bug this replaces. Deriving visibility
// straight from where the user actually is, every render, can't get
// stuck in a wrong state the way a manual set-on-focus/unset-on-blur
// pair can if either side ever misfires, there's nothing to "restore,"
// it's just recomputed correctly every time.
export default function BottomTabBar({ state, descriptors, navigation, badgesByRoute, onFarTabPress }) {
  const colors = useThemeColors();
  const insets = useSafeAreaInsets();

  if (getActiveRouteName(state) === 'Chat') return null;

  return (
    <View
      onLayout={(e) => setTabBarHeight(e.nativeEvent.layout.height)}
      style={[styles.bar, { backgroundColor: colors.bg, borderTopColor: colors.separator, paddingBottom: Math.max(insets.bottom, 8) }]}
    >
      <Frosted radius={0} depth={5} seed={21} />
      {state.routes.map((route, index) => {
        const focused = state.index === index;
        const Icon = TAB_ICONS[route.name] || Film;
        const badge = badgesByRoute?.[route.name];

        const onPress = () => {
          Haptics.selectionAsync();
          const event = navigation.emit({ type: 'tabPress', target: route.key, canPreventDefault: true });
          if (focused || event.defaultPrevented) return;
          // More than one tab away: fade-and-jump instead of sliding through
          // every tab in between (see MainTabs in RootNavigator).
          if (onFarTabPress && Math.abs(index - state.index) > 1) onFarTabPress(navigation, route.name);
          else navigation.navigate(route.name);
        };

        return (
          <TouchableOpacity key={route.key} onPress={onPress} style={styles.item} activeOpacity={0.7} accessibilityRole="tab" accessibilityState={{ selected: focused }}>
            <View>
              <Icon size={22} strokeWidth={focused ? 2.25 : 1.75} color={focused ? colors.primary : colors.textSecondary} />
              {badge ? <View style={[styles.dot, { backgroundColor: colors.lost, borderColor: colors.bg }]} /> : null}
            </View>
            <Text style={{ fontFamily: 'Nunito-Bold', fontSize: 11, marginTop: 3, color: focused ? colors.primary : colors.textSecondary }}>
              {descriptors[route.key]?.options?.title ?? route.name}
            </Text>
          </TouchableOpacity>
        );
      })}
    </View>
  );
}

const styles = StyleSheet.create({
  bar: { flexDirection: 'row', borderTopWidth: StyleSheet.hairlineWidth, paddingTop: 8 },
  item: { flex: 1, minHeight: 48, alignItems: 'center', justifyContent: 'center' },
  dot: {
    position: 'absolute', top: -3, right: -7,
    width: 10, height: 10, borderRadius: 5, borderWidth: 2,
  },
});
