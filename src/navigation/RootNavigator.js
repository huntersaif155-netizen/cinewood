import React, { useEffect, useState, useRef, useCallback, createContext, useContext, useSyncExternalStore } from 'react';
import { ActivityIndicator, Platform, StyleSheet, View } from 'react-native';
import { NavigationContainer, DarkTheme, DefaultTheme, createNavigationContainerRef } from '@react-navigation/native';
import BottomTabBar from './BottomTabBar';
import { createNativeStackNavigator } from '@react-navigation/native-stack';
import { createMaterialTopTabNavigator } from '@react-navigation/material-top-tabs';
import { Film, Compass, MessageCircle, User } from 'lucide-react-native';
import { onAuthStateChanged } from 'firebase/auth';
import AsyncStorage from '@react-native-async-storage/async-storage';
import { auth } from '../services/firebase';
import { ensureUserProfile, listenToUserChats, listenToLatestActivityTimestamp, getUserProfile, addRating, editRating, markOnboardingComplete } from '../services/db';
import { recomputeAndPersistBadgeStats } from '../services/badges';
import { scheduleDailyDigestIfDue } from '../services/digest';
import { checkAndAnnounceMonthlyWrapped } from '../services/wrapped';
import { startQueueAutoFlush } from '../services/offlineQueue';
import { attachDeepLinkHandler } from '../services/deepLinking';
import { startPresenceTracking } from '../services/presence';
import { registerForPushNotificationsAsync, attachNotificationResponseHandler } from '../services/notifications';
import { getLastSeenActivity, subscribeActivitySeen } from '../services/activitySeen';
import { rememberAccount } from '../services/accountSwitcher';
import { subscribeAccountDeleted } from '../services/accountDeletionFlag';
import { useThemeColors } from '../theme/palette';
import { useTheme } from '../theme/ThemeContext';
import { fetchLatestUpdate, isNewerVersion, getDismissedVersionCode } from '../services/updateService';
import { applyLatestBadgeThresholds } from '../services/badgeConfig';
import UpdateDialog from '../components/UpdateDialog';
import WhatsNewModal from '../components/WhatsNewModal';
import { MorphHost } from '../components/CardMorph';
import { SearchMorphHost } from '../components/SearchMorph';
import { QuickActionsHost } from '../components/QuickActions';
import Animated, { useSharedValue, useAnimatedStyle, withTiming, runOnJS } from 'react-native-reanimated';
import { subscribeTabSwipeLock, isTabSwipeLocked } from '../services/tabSwipeLock';
import UsernamePromptModal from '../components/UsernamePromptModal';
import InvitePromptModal from '../components/InvitePromptModal';
import { INVITE_PROMPT_PENDING_KEY } from '../config/referral';
import OnboardingScreen from '../screens/OnboardingScreen';
import { logScreenView, setAnalyticsUser } from '../services/analytics';

import LoginScreen from '../screens/LoginScreen';
import SignupScreen from '../screens/SignupScreen';
import HomeScreen from '../screens/HomeScreen';
import LeaderboardScreen from '../screens/LeaderboardScreen';
import ContentDetailScreen from '../screens/ContentDetailScreen';
import EpisodesScreen from '../screens/EpisodesScreen';
import ProfileScreen from '../screens/ProfileScreen';
import BadgesScreen from '../screens/BadgesScreen';
import WrappedScreen from '../screens/WrappedScreen';
import NotificationsScreen from '../screens/NotificationsScreen';
import PublicProfileScreen from '../screens/PublicProfileScreen';
import FriendsScreen from '../screens/FriendsScreen';
import PeopleOnCinewoodScreen from '../screens/PeopleOnCinewoodScreen';
import TMDbSearchScreen from '../screens/TMDbSearchScreen';
import FranchiseScreen from '../screens/FranchiseScreen';
import ExploreScreen from '../screens/ExploreScreen';
import CfinderScreen from '../screens/CfinderScreen';
import CinetuneScreen from '../screens/CinetuneScreen';
import CfinderSharedResultScreen from '../screens/CfinderSharedResultScreen';
import ExploreCategoryScreen from '../screens/ExploreCategoryScreen';
import SettingsScreen from '../screens/SettingsScreen';
import AccountSettingsScreen from '../screens/AccountSettingsScreen';
import ProfileSettingsScreen from '../screens/ProfileSettingsScreen';
import ColorModeScreen from '../screens/ColorModeScreen';
import ThemeScreen from '../screens/ThemeScreen';
import PrivacySettingsScreen from '../screens/PrivacySettingsScreen';
import SwitchAccountScreen from '../screens/SwitchAccountScreen';
import FeedbackScreen from '../screens/FeedbackScreen';
import AppUpdatesScreen from '../screens/AppUpdatesScreen';
import DeveloperToolsScreen from '../screens/DeveloperToolsScreen';
import DeleteAccountScreen from '../screens/DeleteAccountScreen';
import AccountDeletedScreen from '../screens/AccountDeletedScreen';
import ChatsListScreen from '../screens/ChatsListScreen';
import ChatScreen from '../screens/ChatScreen';
import AttachContentScreen from '../screens/AttachContentScreen';
import NewGroupScreen from '../screens/NewGroupScreen';
import RatingsGridScreen from '../screens/RatingsGridScreen';
import WatchlistGridScreen from '../screens/WatchlistGridScreen';
import ImportExportScreen from '../screens/ImportExportScreen';
import ImdbImportScreen from '../screens/ImdbImportScreen';
import ActorScreen from '../screens/ActorScreen';
import CinewoodLibraryScreen from '../screens/CinewoodLibraryScreen';
import CompatibilityScreen from '../screens/CompatibilityScreen';
import MyListsScreen from '../screens/MyListsScreen';
import CreateListModal from '../screens/CreateListModal';
import ListDetailScreen from '../screens/ListDetailScreen';
import AddToListScreen from '../screens/AddToListScreen';
import CollectionsScreen from '../screens/CollectionsScreen';
import FollowedPeopleScreen from '../screens/FollowedPeopleScreen';
import ArenaScreen from '../screens/ArenaScreen';
import DuelDetailScreen from '../screens/DuelDetailScreen';
import JudgeDirectoryScreen from '../screens/JudgeDirectoryScreen';
import JudgeProfileScreen from '../screens/JudgeProfileScreen';
import MyDuelsScreen from '../screens/MyDuelsScreen';

const AuthStack = createNativeStackNavigator();
const HomeStack = createNativeStackNavigator();
const ExploreStack = createNativeStackNavigator();
const ProfileStack = createNativeStackNavigator();
const ChatsStack = createNativeStackNavigator();
const Tabs = createMaterialTopTabNavigator();

// Every tab's content sits inside one of these. Tapping a tab that is more than
// one step away (Home to Profile) used to slide the pager through every tab in
// between. Now that case fades the content out, jumps straight to the target
// without any sliding, and fades back in, so it reads as one clean transition.
// The fade value is shared through context so the render functions below stay
// stable (a changing render function would remount the tab's navigator).
const SceneFadeContext = createContext(null);
function FadeScene({ children }) {
  const opacity = useContext(SceneFadeContext);
  const style = useAnimatedStyle(() => ({ opacity: opacity ? opacity.value : 1 }));
  return <Animated.View style={[{ flex: 1 }, style]}>{children}</Animated.View>;
}

function AuthNavigator() {
  return (
    <AuthStack.Navigator screenOptions={{ headerShown: false }}>
      <AuthStack.Screen name="Login" component={LoginScreen} />
      <AuthStack.Screen name="Signup" component={SignupScreen} />
    </AuthStack.Navigator>
  );
}

function HomeStackNavigator({ onStackStateChange }) {
  const colors = useThemeColors();
  return (
    <HomeStack.Navigator
      // Reports whether this stack is sitting at its own root screen, so
      // SwipeableTabs (see navigation/SwipeableTabs.js) knows whether a
      // horizontal drag here should switch tabs or be left alone for the
      // pushed screen's own gestures, same rule WhatsApp/Instagram use:
      // swipe-between-tabs only works from each tab's home screen.
      screenListeners={onStackStateChange ? { state: (e) => onStackStateChange(e.data.state.index === 0) } : undefined}
      screenOptions={{
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.text,
      }}
    >
      <HomeStack.Screen name="HomeFeed" component={HomeScreen} options={{ title: 'Home' }} />
      <HomeStack.Screen name="Leaderboard" component={LeaderboardScreen} options={{ title: 'Leaderboard' }} />
      <HomeStack.Screen name="Arena" component={ArenaScreen} options={{ title: 'Duels' }} />
      <HomeStack.Screen
        name="DuelDetail"
        component={DuelDetailScreen}
        options={({ route }) => ({ title: route.params?.contentName || 'Duel' })}
      />
      {/* Registered here too (not just ProfileStack), same reasoning as
          ListDetail/AddToList above, DuelDetailScreen's "invite a judge"
          button navigates here from within the Home stack, so JudgeDirectory
          and JudgeProfile need to exist in whichever stack that screen is
          mounted in. */}
      <HomeStack.Screen name="JudgeDirectory" component={JudgeDirectoryScreen} options={{ title: 'Judges' }} />
      <HomeStack.Screen name="JudgeProfile" component={JudgeProfileScreen} options={{ title: '' }} />

      <HomeStack.Screen name="ContentDetail" component={ContentDetailScreen} options={contentDetailOptions} />
      <HomeStack.Screen name="Badges" component={BadgesScreen} options={{ title: 'Badges' }} />
      <HomeStack.Screen name="Episodes" component={EpisodesScreen} options={{ title: 'Episodes' }} />
      <HomeStack.Screen
        name="ExploreCategory"
        component={ExploreCategoryScreen}
        options={({ route }) => ({ title: route.params?.filterLabel || 'Explore' })}
      />
      <HomeStack.Screen name="Actor" component={ActorScreen} options={{ title: '' }} />
      <HomeStack.Screen
        name="Notifications"
        component={NotificationsScreen}
        options={{ title: 'Activity' }}
      />
      <HomeStack.Screen
        name="PublicProfile"
        component={PublicProfileScreen}
        options={({ route }) => ({ title: route.params?.userName ?? 'Profile' })}
      />
      <HomeStack.Screen
        name="Compatibility"
        component={CompatibilityScreen}
        options={{ title: 'Taste Compatibility' }}
      />
      <HomeStack.Screen
        name="Friends"
        component={FriendsScreen}
        options={{ title: 'Friends' }}
      />
      <HomeStack.Screen
        name="PeopleOnCinewood"
        component={PeopleOnCinewoodScreen}
        options={{ title: 'People on Cinewood' }}
      />
      <HomeStack.Screen
        name="TMDbSearch"
        component={TMDbSearchScreen}
        // animation: 'none', the search pill morphs into this screen's own
        // bar instead (see components/SearchMorph.js). Leaving native-stack's
        // own transition on would play both at once.
        options={{ headerShown: false, animation: 'none' }}
      />
      <HomeStack.Screen
        name="Franchise"
        component={FranchiseScreen}
        options={{ title: '' }}
      />
      <HomeStack.Screen
        name="Chat"
        component={ChatScreen}
        options={{ title: '' }}
      />
      <HomeStack.Screen
        name="AttachContent"
        component={AttachContentScreen}
        options={{ title: 'Attach a title' }}
      />
      <HomeStack.Screen name="RatingsGrid" component={RatingsGridScreen} options={{ title: '' }} />
      <HomeStack.Screen name="WatchlistGrid" component={WatchlistGridScreen} options={{ title: '' }} />
      {/* Registered here (not just in ProfileStack) so a shared cinewood://list/
          link, which always lands on the Home stack, see deepLinking.js,
          opens correctly no matter where the recipient is in the app. If the
          recipient happens to be the list's own owner, ListDetail's internal
          edit/add-titles navigation needs these two screens present in
          whichever stack it's mounted in, so they're registered alongside it. */}
      <HomeStack.Screen name="ListDetail" component={ListDetailScreen} options={{ title: '' }} />
      <HomeStack.Screen
        name="CreateList"
        component={CreateListModal}
        options={{ title: '', presentation: 'modal' }}
      />
      <HomeStack.Screen name="AddToList" component={AddToListScreen} options={{ title: 'Add titles' }} />
      {/* Reachable from the bell/inbox and from a push notification tap,
          Wrapped is no longer opened from Profile under normal navigation
          (see ProfileScreen), but the route stays valid wherever it's
          launched from. */}
      <HomeStack.Screen name="Wrapped" component={WrappedScreen} options={{ headerShown: false }} />
    </HomeStack.Navigator>
  );
}

function ExploreStackNavigator({ onStackStateChange }) {
  const colors = useThemeColors();
  return (
    <ExploreStack.Navigator
      screenListeners={onStackStateChange ? { state: (e) => onStackStateChange(e.data.state.index === 0) } : undefined}
      screenOptions={{
        animation: 'slide_from_right',
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.text,
      }}
    >
      <ExploreStack.Screen name="ExploreHome" component={ExploreScreen} options={{ headerShown: false }} />
      <ExploreStack.Screen name="Cfinder" component={CfinderScreen} options={{ headerShown: false }} />
      <ExploreStack.Screen name="Cinetune" component={CinetuneScreen} options={{ headerShown: false, presentation: 'modal' }} />
      <ExploreStack.Screen name="TMDbSearch" component={TMDbSearchScreen} options={{ headerShown: false, animation: 'none' }} />
      <ExploreStack.Screen name="Franchise" component={FranchiseScreen} options={{ title: '' }} />
      <ExploreStack.Screen
        name="ExploreCategory"
        component={ExploreCategoryScreen}
        options={({ route }) => ({ title: route.params?.filterLabel || 'Explore' })}
      />
      <ExploreStack.Screen name="ContentDetail" component={ContentDetailScreen} options={contentDetailOptions} />
      <ExploreStack.Screen name="Episodes" component={EpisodesScreen} options={{ title: 'Episodes' }} />
      <ExploreStack.Screen name="Actor" component={ActorScreen} options={{ title: '' }} />
      {/* Wasn't previously needed in this stack until ListDetail (below)
          started calling navigate('PublicProfile', ...) internally. */}
      <ExploreStack.Screen
        name="PublicProfile"
        component={PublicProfileScreen}
        options={({ route }) => ({ title: route.params?.userName ?? 'Profile' })}
      />
      <ExploreStack.Screen name="Collections" component={CollectionsScreen} options={{ title: 'Collections' }} />
      <ExploreStack.Screen name="ListDetail" component={ListDetailScreen} options={{ title: '' }} />
      <ExploreStack.Screen
        name="CreateList"
        component={CreateListModal}
        options={{ title: '', presentation: 'modal' }}
      />
      <ExploreStack.Screen name="AddToList" component={AddToListScreen} options={{ title: 'Add titles' }} />
    </ExploreStack.Navigator>
  );
}

function ProfileStackNavigator({ onStackStateChange }) {
  const colors = useThemeColors();
  return (
    <ProfileStack.Navigator
      screenListeners={onStackStateChange ? { state: (e) => onStackStateChange(e.data.state.index === 0) } : undefined}
      screenOptions={{
        animation: 'slide_from_right',
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.text,
      }}
    >
      <ProfileStack.Screen name="ProfileHome" component={ProfileScreen} options={{ title: 'Profile' }} />
      <ProfileStack.Screen name="MyDuels" component={MyDuelsScreen} options={{ title: 'My Duels' }} />
      <ProfileStack.Screen name="JudgeDirectory" component={JudgeDirectoryScreen} options={{ title: 'Judges' }} />
      <ProfileStack.Screen name="JudgeProfile" component={JudgeProfileScreen} options={{ title: '' }} />
      <ProfileStack.Screen name="Badges" component={BadgesScreen} options={{ title: 'Badges' }} />
      <ProfileStack.Screen name="Wrapped" component={WrappedScreen} options={{ headerShown: false }} />
      <ProfileStack.Screen name="Settings" component={SettingsScreen} options={{ title: 'Settings' }} />
      <ProfileStack.Screen name="AccountSettings" component={AccountSettingsScreen} options={{ title: 'Account Settings' }} />
      <ProfileStack.Screen name="ProfileSettings" component={ProfileSettingsScreen} options={{ title: 'Profile' }} />
      <ProfileStack.Screen name="ColorMode" component={ColorModeScreen} options={{ title: 'Color Mode' }} />
      <ProfileStack.Screen name="Theme" component={ThemeScreen} options={{ title: 'Theme' }} />
      <ProfileStack.Screen name="PrivacySettings" component={PrivacySettingsScreen} options={{ title: 'Privacy' }} />
      <ProfileStack.Screen name="ImportExport" component={ImportExportScreen} options={{ title: 'Import & Export' }} />
      <ProfileStack.Screen name="ImdbImport" component={ImdbImportScreen} options={{ title: 'Import IMDb Library' }} />
      <ProfileStack.Screen name="CinewoodLibrary" component={CinewoodLibraryScreen} options={{ title: 'Cinewood Library' }} />
      {/* These three weren't previously registered in ProfileStack, it had
          always relied on ProfileScreen's own cross-stack
          navigate('Home', { screen: 'ContentDetail', ... }) calls instead.
          MyLists/ListDetail/FollowedPeople's internal navigation (opening a
          title, a person, or someone's profile from inside this stack) needs
          same-stack targets to resolve, so they're added here too, same
          registration as HomeStack/ExploreStack/ChatsStack above. */}
      <ProfileStack.Screen name="ContentDetail" component={ContentDetailScreen} options={contentDetailOptions} />
      <ProfileStack.Screen name="Actor" component={ActorScreen} options={{ title: '' }} />
      <ProfileStack.Screen
        name="PublicProfile"
        component={PublicProfileScreen}
        options={({ route }) => ({ title: route.params?.userName ?? 'Profile' })}
      />
      <ProfileStack.Screen name="MyLists" component={MyListsScreen} options={{ title: 'My Lists' }} />
      <ProfileStack.Screen name="ListDetail" component={ListDetailScreen} options={{ title: '' }} />
      <ProfileStack.Screen
        name="CreateList"
        component={CreateListModal}
        options={{ title: '', presentation: 'modal' }}
      />
      <ProfileStack.Screen name="AddToList" component={AddToListScreen} options={{ title: 'Add titles' }} />
      <ProfileStack.Screen name="FollowedPeople" component={FollowedPeopleScreen} options={{ title: 'People I Follow' }} />
      <ProfileStack.Screen name="SwitchAccount" component={SwitchAccountScreen} options={{ title: 'Switch Account' }} />
      <ProfileStack.Screen name="Feedback" component={FeedbackScreen} options={{ title: 'Complaint / Suggestion' }} />
      <ProfileStack.Screen name="AppUpdates" component={AppUpdatesScreen} options={{ title: 'App Updates' }} />
      <ProfileStack.Screen name="DeveloperTools" component={DeveloperToolsScreen} options={{ title: "Developer's Tools" }} />
      <ProfileStack.Screen
        name="DeleteAccount"
        component={DeleteAccountScreen}
        options={{ title: 'Delete Account', presentation: 'modal' }}
      />
    </ProfileStack.Navigator>
  );
}

function ChatsStackNavigator({ onStackStateChange }) {
  const colors = useThemeColors();
  return (
    <ChatsStack.Navigator
      screenListeners={onStackStateChange ? { state: (e) => onStackStateChange(e.data.state.index === 0) } : undefined}
      screenOptions={{
        animation: 'slide_from_right',
        headerStyle: { backgroundColor: colors.surface },
        headerTintColor: colors.text,
      }}
    >
      <ChatsStack.Screen name="ChatsList" component={ChatsListScreen} options={{ title: 'Chats' }} />
      <ChatsStack.Screen name="Chat" component={ChatScreen} options={{ title: '' }} />
      <ChatsStack.Screen name="CfinderSharedResult" component={CfinderSharedResultScreen} options={{ headerShown: false }} />
      <ChatsStack.Screen name="AttachContent" component={AttachContentScreen} options={{ title: 'Attach a title' }} />
      <ChatsStack.Screen name="NewGroup" component={NewGroupScreen} options={{ title: 'New group' }} />
      <ChatsStack.Screen name="ContentDetail" component={ContentDetailScreen} options={contentDetailOptions} />
      <ChatsStack.Screen name="Badges" component={BadgesScreen} options={{ title: 'Badges' }} />
      <ChatsStack.Screen name="Episodes" component={EpisodesScreen} options={{ title: 'Episodes' }} />
      <ChatsStack.Screen
        name="ExploreCategory"
        component={ExploreCategoryScreen}
        options={({ route }) => ({ title: route.params?.filterLabel || 'Explore' })}
      />
      <ChatsStack.Screen name="Actor" component={ActorScreen} options={{ title: '' }} />
      <ChatsStack.Screen
        name="PublicProfile"
        component={PublicProfileScreen}
        options={({ route }) => ({ title: route.params?.userName ?? 'Profile' })}
      />
      <ChatsStack.Screen
        name="Compatibility"
        component={CompatibilityScreen}
        options={{ title: 'Taste Compatibility' }}
      />
      {/* A Wrapped message card shared in a chat opens here, the sender's
          Wrapped, computed live via computeWrapped(ownerId, ...). */}
      <ChatsStack.Screen name="Wrapped" component={WrappedScreen} options={{ headerShown: false }} />
    </ChatsStack.Navigator>
  );
}

function MainTabs({ hasPendingUpdate }) {
  const [unreadChats, setUnreadChats] = useState(0);
  const [hasUnreadActivity, setHasUnreadActivity] = useState(false);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    const unsub = listenToUserChats(uid, (chats) => {
      const count = chats.filter((c) => {
        if (!c.lastMessage || c.lastMessage.senderId === uid) return false;
        const lastReadTs = c.lastRead?.[uid];
        return !lastReadTs?.toDate || (c.lastMessage.createdAt?.toDate && c.lastMessage.createdAt.toDate() > lastReadTs.toDate());
      }).length;
      setUnreadChats(count);
    });
    return unsub;
  }, []);

  useEffect(() => {
    const uid = auth.currentUser?.uid;
    if (!uid) return;
    let lastSeen = 0;
    let latest = 0;
    const recompute = () => setHasUnreadActivity(latest > lastSeen);

    getLastSeenActivity().then((v) => { lastSeen = v; recompute(); });
    const unsubSeen = subscribeActivitySeen((v) => { lastSeen = v; recompute(); });
    const unsubActivity = listenToLatestActivityTimestamp(uid, (ts) => { latest = ts; recompute(); });

    return () => { unsubSeen(); unsubActivity(); };
  }, []);

  // Swipe here is native pager-view, the same engine Instagram/WhatsApp
  // build their own tab swiping on, via @react-navigation/material-top-
  // tabs, not a hand-built gesture. That's what gives the actual behavior
  // asked for: the screen tracks the finger continuously while dragging,
  // and on release either completes the transition or springs back based
  // on where it was let go, all handled natively rather than approximated.
  //
  // swipeEnabled is tracked per-tab (rootStateByTab) rather than as one
  // shared flag, and gated on which tab is CURRENTLY focused, pushing
  // into a nested screen on one tab (a chat thread, a content detail
  // page) disables swipe for that tab specifically, the same "swipe only
  // works from each tab's home screen" rule WhatsApp/Instagram themselves
  // follow, without also disabling it on a different tab that's still at
  // its own root.
  const [rootStateByTab, setRootStateByTab] = useState({ Home: true, Explore: true, Chats: true, Profile: true });
  const [activeTab, setActiveTab] = useState('Home');

  // Stable handler identities matter here: MainTabs re-renders on every
  // badge-count change (unreadChats, hasUnreadActivity), and Tabs.Screen
  // below uses the children render-prop form (needed to pass
  // onStackStateChange through). If that render function's identity
  // changed on every render, React Navigation would treat it as a new
  // screen and remount the nested stack, resetting whichever tab you're
  // on back to its root every time an unrelated badge updates. useCallback
  // with an empty dependency array keeps each one stable for the life of
  // the component instead.
  const onHomeStackState = useCallback((isAtRoot) => {
    setRootStateByTab((prev) => (prev.Home === isAtRoot ? prev : { ...prev, Home: isAtRoot }));
  }, []);
  const onExploreStackState = useCallback((isAtRoot) => {
    setRootStateByTab((prev) => (prev.Explore === isAtRoot ? prev : { ...prev, Explore: isAtRoot }));
  }, []);
  const onChatsStackState = useCallback((isAtRoot) => {
    setRootStateByTab((prev) => (prev.Chats === isAtRoot ? prev : { ...prev, Chats: isAtRoot }));
  }, []);
  const onProfileStackState = useCallback((isAtRoot) => {
    setRootStateByTab((prev) => (prev.Profile === isAtRoot ? prev : { ...prev, Profile: isAtRoot }));
  }, []);

  const renderHome = useCallback(() => <FadeScene><HomeStackNavigator onStackStateChange={onHomeStackState} /></FadeScene>, [onHomeStackState]);
  const renderExplore = useCallback(() => <FadeScene><ExploreStackNavigator onStackStateChange={onExploreStackState} /></FadeScene>, [onExploreStackState]);
  const renderChats = useCallback(() => <FadeScene><ChatsStackNavigator onStackStateChange={onChatsStackState} /></FadeScene>, [onChatsStackState]);
  const renderProfile = useCallback(() => <FadeScene><ProfileStackNavigator onStackStateChange={onProfileStackState} /></FadeScene>, [onProfileStackState]);

  // Swiping is switched off while a finger is on a card carousel (see
  // services/tabSwipeLock.js), so a sideways drag on a poster row can never
  // flip the tab underneath it.
  const swipeLocked = useSyncExternalStore(subscribeTabSwipeLock, isTabSwipeLocked);

  const sceneOpacity = useSharedValue(1);
  const [instantSwitch, setInstantSwitch] = useState(false);
  const jumpingRef = useRef(false);
  const requestFarTab = useCallback((navigation, routeName) => {
    if (jumpingRef.current) return;
    jumpingRef.current = true;
    setInstantSwitch(true); // pager jumps without sliding through the tabs in between
    const jump = () => {
      navigation.navigate(routeName);
      setTimeout(() => {
        sceneOpacity.value = withTiming(1, { duration: 200 });
        setTimeout(() => { setInstantSwitch(false); jumpingRef.current = false; }, 260);
      }, 70);
    };
    sceneOpacity.value = withTiming(0, { duration: 110 }, (finished) => {
      if (finished) runOnJS(jump)();
    });
  }, [sceneOpacity]);

  const renderTabBar = useCallback((props) => (
    <BottomTabBar
      {...props}
      onFarTabPress={requestFarTab}
      badgesByRoute={{ Home: hasUnreadActivity, Chats: unreadChats > 0, Profile: hasPendingUpdate }}
    />
  ), [hasUnreadActivity, unreadChats, hasPendingUpdate, requestFarTab]);

  return (
    <SceneFadeContext.Provider value={sceneOpacity}>
    <Tabs.Navigator
      tabBarPosition="bottom"
      screenListeners={{ state: (e) => {
        const s = e.data.state;
        setActiveTab(s.routes[s.index]?.name);
      } }}
      screenOptions={{
        swipeEnabled: rootStateByTab[activeTab] !== false && !swipeLocked,
        animationEnabled: !instantSwitch,
        // Only Home is built at startup. Each other tab is built on its first
        // visit and then stays mounted, so its state and scroll are kept.
        lazy: true,
        lazyPreloadDistance: 0,
      }}
      tabBar={renderTabBar}
    >
      <Tabs.Screen name="Home" options={{ title: 'Home' }}>{renderHome}</Tabs.Screen>
      <Tabs.Screen name="Explore" options={{ title: 'Explore' }}>{renderExplore}</Tabs.Screen>
      <Tabs.Screen name="Chats" options={{ title: 'Chats' }}>{renderChats}</Tabs.Screen>
      <Tabs.Screen name="Profile" options={{ title: 'Profile' }}>{renderProfile}</Tabs.Screen>
    </Tabs.Navigator>
    </SceneFadeContext.Provider>
  );
}

const styles = StyleSheet.create({
  tabDot: {
    minWidth: 8,
    height: 8,
    borderRadius: 4,
    paddingHorizontal: 0,
    top: 2,
  },
});

const navigationRef = createNavigationContainerRef();

// Pushes that come from the card-morph (see components/CardMorph.js) pass
// `morph: true`: the overlay is already covering the screen with the detail
// skeleton, so that one push must not also slide in. The detail screen flips
// this back to the default animation right after it mounts, so going BACK
// still gets the normal pop transition.
const contentDetailOptions = ({ route }) => ({
  title: '',
  animation: route.params?.morph ? 'none' : 'slide_from_right',
  // The reverse morph takes over back navigation (see ContentDetailScreen's
  // beforeRemove hook). On iOS the native swipe-back can't be intercepted, so
  // it's off for morph-opened screens; header back still works.
  gestureEnabled: !(Platform.OS === 'ios' && route.params?.morph),
});

// See the hasUsername check in the auth-state effect below for why this
// exists, a local mirror of "this account has a username", so a bad
// Firestore read can never re-trigger the one-time username prompt.
const USERNAME_SET_KEY = (uid) => `cinewood_username_set_${uid}`;
// Same idea, for onboarding, see the "instant open" optimistic-launch
// comment below for why this pair of local flags exists.
const ONBOARDING_DONE_KEY = (uid) => `cinewood_onboarding_done_${uid}`;

export default function RootNavigator() {
  const colors = useThemeColors();
  const { scheme } = useTheme();
  const [user, setUser] = useState(undefined); // undefined = loading
  const [pendingUpdate, setPendingUpdate] = useState(null);
  const [showUpdateDialog, setShowUpdateDialog] = useState(false);
  const [needsOnboarding, setNeedsOnboarding] = useState(false);
  const [setupReadyFor, setSetupReadyFor] = useState(null);
  const [justDeletedAccount, setJustDeletedAccount] = useState(false);
  const [needsUsername, setNeedsUsername] = useState(false);
  const [needsInvitePrompt, setNeedsInvitePrompt] = useState(false);

  // Runs once needsUsername resolves to false (existing user, or a brand
  // new one who just finished the username modal), checks whether this
  // account still has a pending "who invited you?" prompt from signup.
  const checkInvitePrompt = (uid) => {
    AsyncStorage.getItem(INVITE_PROMPT_PENDING_KEY(uid)).then((pending) => {
      if (pending) setNeedsInvitePrompt(true);
    }).catch(() => {});
  };

  useEffect(() => {
    // Fires just before the deleted account's auth session actually goes
    // away, so we're already primed to show the goodbye screen instead of
    // bouncing straight to the login screen.
    const unsub = subscribeAccountDeleted(() => setJustDeletedAccount(true));
    return unsub;
  }, []);

  // Built here (not as a module-level const) so it can react to the
  // manual light/dark toggle instead of being frozen at import time.
  const navTheme = {
    ...(scheme === 'dark' ? DarkTheme : DefaultTheme),
    colors: {
      ...(scheme === 'dark' ? DarkTheme.colors : DefaultTheme.colors),
      background: colors.bg,
      card: colors.surface,
      text: colors.text,
      border: colors.border,
      primary: colors.primary,
    },
  };

  useEffect(() => {
    let stopPresence = null;
    let profileCheckGeneration = 0;
    const unsub = onAuthStateChanged(auth, (u) => {
      const checkGeneration = ++profileCheckGeneration;
      setUser(u);
      setSetupReadyFor(null);
      setNeedsOnboarding(false);
      setNeedsUsername(false);
      setNeedsInvitePrompt(false);
      if (stopPresence) { stopPresence(); stopPresence = null; }
      if (u) {
        setJustDeletedAccount(false);

        // Instant-open fast path: for anyone who's already finished setup
        // on this device before, don't make the ENTIRE app shell (the
        // middle spinner, blocking MainTabs/HomeScreen from mounting at
        // all) wait on a two-step Firestore round trip
        // (ensureUserProfile write, then getUserProfile read) just to
        // confirm two booleans that almost certainly haven't changed.
        // Unlock immediately from the on-device flags instead; the real
        // chain below still runs in the background and will correct this
        // (re-show a modal) in the rare case the cache is wrong, e.g. a
        // fresh install, or a username that got reset server-side.
        Promise.all([
          AsyncStorage.getItem(USERNAME_SET_KEY(u.uid)).catch(() => null),
          AsyncStorage.getItem(ONBOARDING_DONE_KEY(u.uid)).catch(() => null),
        ]).then(([cachedUsernameSet, cachedOnboardingDone]) => {
          if (checkGeneration !== profileCheckGeneration) return;
          if (cachedUsernameSet && cachedOnboardingDone) {
            setNeedsOnboarding(false);
            setNeedsUsername(false);
            setSetupReadyFor(u.uid);
          }
        }).catch(() => {});

        // Complete profile creation before reading setup state, otherwise a
        // first-login read can race the profile write and incorrectly make
        // onboarding/username appear incomplete. Still runs unconditionally
        // (even after the fast path above already unlocked the app), this
        // is the authoritative check, the fast path above is only ever a
        // head start, never a replacement for it.
        const profileSetupPromise = ensureUserProfile(u);
        registerForPushNotificationsAsync(u.uid).catch(() => {});
        // No Cloud Functions deployment to hand a real monthly scheduler
        // to (see src/services/wrapped.js), each device checks once per
        // launch, deterministically gated so it can't double-announce.
        checkAndAnnounceMonthlyWrapped(u.uid, u.displayName).catch(() => {});
        stopPresence = startPresenceTracking(u.uid);
        const isGoogle = u.providerData.some((p) => p.providerId === 'google.com');
        if (isGoogle) {
          rememberAccount({
            uid: u.uid, email: u.email, name: u.displayName, photoURL: u.photoURL, authType: 'google',
          }).catch(() => {});
        }
        setAnalyticsUser(u.uid);

        // Once-a-day summary of unread activity as a single local
        // notification instead of leaving it to individual pings, see
        // services/digest.js for what this can and can't do without a
        // real backend job behind it. scheduleDailyDigestIfDue no-ops on
        // its own once one's already gone out today, so this is safe to
        // just call unconditionally here.
        scheduleDailyDigestIfDue(u.uid);

        // One-time backfill: badgeStats.moviesRatedCount/showsRatedCount/
        // totalRuntimeMinutes (see services/badges.js) are new fields that
        // only increment going forward from NEW ratings, an existing
        // account with a long rating history had none of them set, which
        // is why the Leaderboard showed 0 for someone whose own Profile
        // correctly shows hundreds of hours watched. This recomputes them
        // from the account's full existing rating history once per
        // device, not on every launch, recomputeAndPersistBadgeStats
        // reads every rating, which isn't something to redo each open.
        const BACKFILL_KEY = `badge_stats_backfilled_v1_${u.uid}`;
        AsyncStorage.getItem(BACKFILL_KEY).then((done) => {
          if (done) return;
          recomputeAndPersistBadgeStats(u.uid)
            .then(() => AsyncStorage.setItem(BACKFILL_KEY, 'true'))
            .catch(() => {});
        }).catch(() => {});

        profileSetupPromise
          .then(() => getUserProfile(u.uid))
          .then(async (profile) => {
            if (checkGeneration !== profileCheckGeneration) return;

            let onboardingDone;
            if (typeof profile?.onboardingComplete === 'boolean') {
              onboardingDone = profile.onboardingComplete;
            } else {
              // A profile that predates the onboarding marker belongs to an
              // established account. Migrate it as complete rather than
              // replaying setup on every login or reinstall.
              onboardingDone = true;
              await markOnboardingComplete(u.uid).catch((error) => {
                console.warn('[RootNavigator] could not migrate onboarding marker', {
                  uid: u.uid,
                  message: error?.message || String(error),
                });
              });
            }

            let hasUsername = !!profile?.username;
            // Local safety net: once a username is confirmed set for this
            // uid, remember it on-device so a transient read glitch (stale
            // cache, a dropped network blip right at cold start) can never
            // re-trigger the "pick a username" modal for an account that
            // already has one. This is belt-and-suspenders on top of the
            // Firestore read above, not a replacement for it, a brand-new
            // device/install still falls through to the real check.
            if (hasUsername) {
              AsyncStorage.setItem(USERNAME_SET_KEY(u.uid), 'true').catch(() => {});
            } else {
              const locallyKnownSet = await AsyncStorage.getItem(USERNAME_SET_KEY(u.uid)).catch(() => null);
              if (locallyKnownSet) hasUsername = true;
            }
            // Mirrors USERNAME_SET_KEY just below, this is what the fast
            // path above reads next launch to skip the network round trip.
            if (onboardingDone) {
              AsyncStorage.setItem(ONBOARDING_DONE_KEY(u.uid), 'true').catch(() => {});
            }
            setNeedsOnboarding(!onboardingDone);
            setNeedsUsername(!hasUsername);
            setSetupReadyFor(u.uid);
            checkInvitePrompt(u.uid);
          })
          .catch((error) => {
            if (checkGeneration !== profileCheckGeneration) return;
            console.error('[RootNavigator] account setup status could not be loaded', {
              uid: u.uid,
              message: error?.message || String(error),
            });
            // Do not show mandatory setup screens based on an unavailable
            // profile read. Let the signed-in user into the app; the next
            // successful auth/profile check will reconcile setup from Firestore.
            setNeedsOnboarding(false);
            setNeedsUsername(false);
            setSetupReadyFor(u.uid);
            checkInvitePrompt(u.uid);
          });
      }
    });
    return () => {
      profileCheckGeneration += 1;
      unsub();
      if (stopPresence) stopPresence();
    };
  }, []);

  const finishOnboarding = async () => {
    const uid = auth.currentUser?.uid;
    if (!uid) throw new Error('Sign in again to finish setting up your account.');
    await markOnboardingComplete(uid);
    AsyncStorage.setItem(ONBOARDING_DONE_KEY(uid), 'true').catch(() => {});
    setNeedsOnboarding(false);
  };

  // Auto-tracks screen views for Firebase Analytics, a no-op until the
  // native @react-native-firebase/analytics module is set up (see
  // src/services/analytics.js). Standard React Navigation recipe: compare
  // the current route name on every nav state change against the last one
  // logged, so a screen only fires once per visit, not once per re-render.
  const routeNameRef = useRef();

  // Handle a tap on a delivered push notification (app backgrounded/killed).
  useEffect(() => {
    console.log('[RootNavigator] attaching notification response handler');
    const detach = attachNotificationResponseHandler(navigationRef);
    return () => {
      console.log('[RootNavigator] detaching notification response handler');
      detach();
    };
  }, []);

  // Handle a tap on a cinewood:// share link (e.g. from ShareCardModal's
  // "Copy link", pasted into a DM). Same navigationRef-based pattern as
  // the notification handler above.
  useEffect(() => {
    console.log('[RootNavigator] attaching deep-link handler');
    const detach = attachDeepLinkHandler(navigationRef);
    return () => {
      console.log('[RootNavigator] detaching deep-link handler');
      detach();
    };
  }, []);

  // Replay any ratings that failed to save while offline (queued by
  // ContentDetailScreen), flushes immediately on app open and again on
  // every reconnect. Registered once here rather than per-screen since a
  // queued rating should sync even if the user has since left that screen.
  useEffect(() => {
    startQueueAutoFlush({
      addRating: (payload) => addRating(payload),
      editRating: (payload) => editRating(payload.contentId, payload.ratingId, payload.updates),
    });
  }, []);

  // Picks up any admin-adjusted badge thresholds (Dev Panel -> Badges) once
  // per app session, before badges get evaluated anywhere. A one-time read
  // rather than a live listener, this is a rarely-changed setting, not
  // something that needs to update mid-session on every device.
  useEffect(() => {
    if (!user) return;
    applyLatestBadgeThresholds();
  }, [user]);

  useEffect(() => {
    if (!user) return;
    (async () => {
      const update = await fetchLatestUpdate();
      if (!update || !isNewerVersion(update)) return;

      if (update.forceUpdate) {
        setPendingUpdate(update);
        setShowUpdateDialog(true);
        return;
      }

      const dismissedCode = await getDismissedVersionCode();
      if (dismissedCode === Number(update.versionCode)) return;

      setPendingUpdate(update);
      setShowUpdateDialog(true);
    })();
  }, [user]);

  if (user === undefined) return null;

  return (
    <NavigationContainer
      ref={navigationRef}
      theme={navTheme}
      onReady={() => {
        const route = navigationRef.getCurrentRoute();
        routeNameRef.current = route?.name;
        console.log('[RootNavigator] NavigationContainer ready', {
          routeName: route?.name,
          rootState: navigationRef.getRootState?.(),
        });
      }}
      onStateChange={() => {
        const previousRouteName = routeNameRef.current;
        const currentRouteName = navigationRef.getCurrentRoute()?.name;
        console.log('[RootNavigator] navigation state changed', {
          previousRouteName,
          currentRouteName,
          rootState: navigationRef.getRootState?.(),
        });
        if (currentRouteName && previousRouteName !== currentRouteName) {
          logScreenView(currentRouteName);
        }
        routeNameRef.current = currentRouteName;
      }}
    >
      {user ? (
        setupReadyFor !== user.uid
          ? (
            <View style={{ flex: 1, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.bg }}>
              <ActivityIndicator color={colors.primary} />
            </View>
          )
          : needsOnboarding
            ? <OnboardingScreen onDone={finishOnboarding} />
            : (
            <>
              <MainTabs key={user.uid} hasPendingUpdate={!!(pendingUpdate && showUpdateDialog)} />
              <UsernamePromptModal
                visible={needsUsername}
                userId={user.uid}
                onDone={() => {
                  const uid = auth.currentUser?.uid;
                  if (uid) {
                    AsyncStorage.setItem(USERNAME_SET_KEY(uid), 'true').catch(() => {});
                    checkInvitePrompt(uid);
                  }
                  setNeedsUsername(false);
                }}
              />
              <InvitePromptModal
                visible={needsInvitePrompt}
                userId={user.uid}
                onDone={() => {
                  const uid = auth.currentUser?.uid;
                  if (uid) AsyncStorage.removeItem(INVITE_PROMPT_PENDING_KEY(uid)).catch(() => {});
                  setNeedsInvitePrompt(false);
                }}
              />
            </>
          )
      ) : justDeletedAccount ? (
        <AccountDeletedScreen onContinue={() => setJustDeletedAccount(false)} />
      ) : <AuthNavigator />}
      <WhatsNewModal enabled={!!user && !showUpdateDialog} />
      <UpdateDialog
        visible={showUpdateDialog}
        update={pendingUpdate}
        onDismiss={() => setShowUpdateDialog(false)}
      />
      {user ? <MorphHost /> : null}
      {user ? <SearchMorphHost /> : null}
      {user ? <QuickActionsHost navigationRef={navigationRef} /> : null}
    </NavigationContainer>
  );
}
