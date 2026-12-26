import React, { useCallback, useState } from 'react';
import { View, Text, TouchableOpacity, Modal, Dimensions, ActivityIndicator, Alert } from 'react-native';
import { Image } from 'expo-image';
import { AnimatePresence, MotiView } from 'moti';
import { ChevronDown, Settings2 } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { useFocusEffect } from '@react-navigation/native';
import { auth } from '../services/firebase';
import { getSavedAccounts, switchToAccount, forgetAccount } from '../services/accountSwitcher';
import { useGoogleSignIn } from '../services/googleAuth';
import { TYPOGRAPHY, RADIUS, SPACING, shadow } from '../theme/tokens';

const MENU_WIDTH = 260;
const ROW_HEIGHT = 56;

// Quick, one-tap account switcher that lives right next to the display
// name on the Profile screen — the full accounts list (add/remove) still
// lives on SwitchAccountScreen; this is just the fast path for "I have 2-3
// accounts on this device, let me hop to the other one" without leaving
// the tab. Reuses the same accountSwitcher service SwitchAccountScreen
// does, so an account forgotten/added there is reflected here too.
export default function AccountSwitchDropdown({ displayName, colors, navigation, textStyle }) {
  const [open, setOpen] = useState(false);
  const [anchor, setAnchor] = useState(null); // { x, y } of the chevron tap, for popover placement
  const [accounts, setAccounts] = useState([]);
  const [switchingUid, setSwitchingUid] = useState(null);

  // Refreshed on every focus (cheap local AsyncStorage read, not a network
  // call) so an account added/removed on SwitchAccountScreen shows up here
  // next time this tab is visited, without needing this component to poll.
  useFocusEffect(
    useCallback(() => {
      getSavedAccounts().then(setAccounts);
    }, [])
  );

  const { promptAsync: googlePromptAsync } = useGoogleSignIn((err) => {
    setSwitchingUid(null);
    Alert.alert("Couldn't switch accounts", err.message || 'Please try again.');
  });

  const currentUid = auth.currentUser?.uid;
  // Current account always on top, exactly as asked — everything else
  // keeps the order accountSwitcher.js already hands back (most-recently-
  // used first).
  const ordered = [...accounts].sort((a, b) => {
    if (a.uid === currentUid) return -1;
    if (b.uid === currentUid) return 1;
    return 0;
  });

  const handleOpen = (e) => {
    Haptics.selectionAsync();
    setAnchor({ x: e.nativeEvent.pageX, y: e.nativeEvent.pageY });
    setOpen(true);
  };
  const handleClose = () => setOpen(false);

  const handleSwitch = async (account) => {
    if (account.uid === currentUid || switchingUid) return;
    Haptics.selectionAsync();
    setSwitchingUid(account.uid);
    const result = await switchToAccount(account.uid);
    if (result.ok) {
      // onAuthStateChanged in RootNavigator drives the actual screen swap;
      // closing the popover here just clears our own UI state so it isn't
      // still sitting open, mid-animation, once that swap lands.
      setSwitchingUid(null);
      setOpen(false);
      return;
    }
    if (result.needsGoogle) {
      await googlePromptAsync();
      setSwitchingUid(null);
      return;
    }
    setSwitchingUid(null);
    setAccounts((prev) => prev.filter((a) => a.uid !== account.uid));
    Alert.alert('Sign-in expired', result.error || 'Please log in again.');
  };

  const handleManage = () => {
    setOpen(false);
    navigation.navigate('SwitchAccount');
  };

  const { width: screenW, height: screenH } = Dimensions.get('window');
  const menuRows = ordered.length + 1; // + "Manage accounts" footer row
  const menuHeight = menuRows * ROW_HEIGHT + 8;
  let left = 16;
  let top = 60;
  if (anchor) {
    left = Math.min(Math.max(anchor.x - MENU_WIDTH / 2, 12), screenW - MENU_WIDTH - 12);
    const spaceBelow = screenH - anchor.y - 40;
    top = spaceBelow > menuHeight + 20 ? anchor.y + 14 : Math.max(anchor.y - menuHeight - 14, 50);
  }

  return (
    <>
      <TouchableOpacity
        onPress={handleOpen}
        hitSlop={{ top: 8, bottom: 8, left: 4, right: 8 }}
        style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}
        activeOpacity={0.7}
      >
        <Text style={textStyle} numberOfLines={1}>{displayName}</Text>
        <ChevronDown size={16} color={colors.textSecondary} style={{ marginTop: 2 }} />
      </TouchableOpacity>

      <Modal visible={open} transparent animationType="none" onRequestClose={handleClose}>
        <AnimatePresence>
          {open && (
            <View style={{ flex: 1 }}>
              <TouchableOpacity style={{ flex: 1 }} activeOpacity={1} onPress={handleClose} />
              <MotiView
                from={{ opacity: 0, scale: 0.92, translateY: -6 }}
                animate={{ opacity: 1, scale: 1, translateY: 0 }}
                exit={{ opacity: 0, scale: 0.92, translateY: -6 }}
                transition={{ type: 'timing', duration: 180 }}
                style={{
                  position: 'absolute', top, left, width: MENU_WIDTH,
                  borderRadius: RADIUS.md, borderWidth: 1, overflow: 'hidden',
                  backgroundColor: colors.surface, borderColor: colors.border,
                  ...shadow(colors, 'float'),
                }}
              >
                {ordered.map((account, idx) => {
                  const isCurrent = account.uid === currentUid;
                  const isSwitching = switchingUid === account.uid;
                  return (
                    <TouchableOpacity
                      key={account.uid}
                      onPress={() => handleSwitch(account)}
                      disabled={isCurrent || !!switchingUid}
                      activeOpacity={isCurrent ? 1 : 0.7}
                      style={{
                        flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
                        paddingHorizontal: SPACING.md, height: ROW_HEIGHT,
                        borderBottomWidth: idx < ordered.length - 1 ? 1 : 0,
                        borderBottomColor: colors.border,
                        backgroundColor: isCurrent ? `${colors.primary}14` : 'transparent',
                      }}
                    >
                      {account.photoURL ? (
                        <Image source={{ uri: account.photoURL }} style={{ width: 32, height: 32, borderRadius: 16 }} contentFit="cover" cachePolicy="memory-disk" />
                      ) : (
                        <View style={{ width: 32, height: 32, borderRadius: 16, alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary }}>
                          <Text style={{ color: '#fff', ...TYPOGRAPHY.captionBold }}>
                            {(account.name || '?')[0].toUpperCase()}
                          </Text>
                        </View>
                      )}
                      <View style={{ flex: 1 }}>
                        <Text style={{ ...TYPOGRAPHY.bodySmallBold, color: colors.text }} numberOfLines={1}>
                          {account.email || account.name}
                        </Text>
                        {isCurrent && (
                          <Text style={{ ...TYPOGRAPHY.micro, color: colors.primary, marginTop: 1 }}>Current</Text>
                        )}
                      </View>
                      {isSwitching && <ActivityIndicator size="small" color={colors.primary} />}
                    </TouchableOpacity>
                  );
                })}

                <TouchableOpacity
                  onPress={handleManage}
                  style={{
                    flexDirection: 'row', alignItems: 'center', gap: SPACING.sm,
                    paddingHorizontal: SPACING.md, height: ROW_HEIGHT,
                  }}
                >
                  <Settings2 size={16} color={colors.textSecondary} />
                  <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary }}>Manage accounts</Text>
                </TouchableOpacity>
              </MotiView>
            </View>
          )}
        </AnimatePresence>
      </Modal>
    </>
  );
}
