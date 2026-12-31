import React, { useState } from 'react';
import { View, Text, Pressable, Modal, TextInput, Alert, ActivityIndicator, ScrollView } from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { updateProfile } from 'firebase/auth';
import { Camera, Pencil, Trash2 } from 'lucide-react-native';
import * as Haptics from 'expo-haptics';
import { auth } from '../services/firebase';
import { uploadProfilePicture, ensureUserProfile, updateUserBio, getUserProfile } from '../services/db';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import KeyboardScreen from '../components/KeyboardScreen';
import SettingsRow from '../components/SettingsRow';

const AVATAR_SIZE = 84;

export default function ProfileSettingsScreen() {
  const colors = useThemeColors();
  const [user, setUser] = useState(auth.currentUser);
  const [uploadingPhoto, setUploadingPhoto] = useState(false);
  const [photoSheetVisible, setPhotoSheetVisible] = useState(false);
  const [renameVisible, setRenameVisible] = useState(false);
  const [newName, setNewName] = useState(user?.displayName || '');
  const [savingName, setSavingName] = useState(false);
  const [bio, setBio] = useState('');
  const [bioLoaded, setBioLoaded] = useState(false);
  const [bioVisible, setBioVisible] = useState(false);
  const [newBio, setNewBio] = useState('');
  const [savingBio, setSavingBio] = useState(false);

  React.useEffect(() => {
    if (!user || bioLoaded) return;
    getUserProfile(user.uid).then((profile) => {
      setBio(profile?.bio || '');
      setBioLoaded(true);
    }).catch(() => setBioLoaded(true));
  }, [user?.uid]);

  const refreshUser = () => setUser({ ...auth.currentUser });

  const choosePhotoAction = () => { Haptics.selectionAsync(); setPhotoSheetVisible(true); };

  const pickAndUploadPhoto = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert('Permission needed', 'Allow photo access to change your picture.');

    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.7,
      allowsEditing: true,
      aspect: [1, 1],
    });
    if (result.canceled) return;

    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Light);
    setUploadingPhoto(true);
    try {
      const url = await uploadProfilePicture(result.assets[0].uri);
      await updateProfile(auth.currentUser, { photoURL: url });
      await ensureUserProfile(auth.currentUser);
      refreshUser();
    } catch (err) {
      Alert.alert('Upload failed', err.message);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const removePhoto = async () => {
    Haptics.impactAsync(Haptics.ImpactFeedbackStyle.Medium);
    setUploadingPhoto(true);
    try {
      await updateProfile(auth.currentUser, { photoURL: null });
      await ensureUserProfile(auth.currentUser);
      refreshUser();
    } catch (err) {
      Alert.alert("Couldn't remove photo", err.message);
    } finally {
      setUploadingPhoto(false);
    }
  };

  const openRename = () => { Haptics.selectionAsync(); setNewName(user?.displayName || ''); setRenameVisible(true); };

  const saveRename = async () => {
    const trimmed = newName.trim();
    if (!trimmed) return Alert.alert('Name required', "Your name can't be empty.");
    setSavingName(true);
    try {
      await updateProfile(auth.currentUser, { displayName: trimmed });
      await ensureUserProfile(auth.currentUser);
      refreshUser();
      setRenameVisible(false);
    } catch (err) {
      Alert.alert('Failed to rename', err.message);
    } finally {
      setSavingName(false);
    }
  };

  const openBio = () => { Haptics.selectionAsync(); setNewBio(bio); setBioVisible(true); };

  const saveBio = async () => {
    setSavingBio(true);
    try {
      await updateUserBio(user.uid, newBio);
      setBio(newBio.trim());
      setBioVisible(false);
    } catch (err) {
      Alert.alert("Couldn't save bio", err.message);
    } finally {
      setSavingBio(false);
    }
  };

  return (
    <View style={{ flex: 1, backgroundColor: colors.bg }}>
      <ScrollView contentContainerStyle={{ paddingTop: 24, paddingBottom: 40 }}>
        <View style={{ alignItems: 'center', marginBottom: 24 }}>
          <Pressable onPress={choosePhotoAction} style={{ width: AVATAR_SIZE, height: AVATAR_SIZE }}>
            {user?.photoURL ? (
              <Image
                source={{ uri: user.photoURL }}
                style={{ width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: AVATAR_SIZE / 2 }}
              />
            ) : (
              <View
                style={{
                  width: AVATAR_SIZE, height: AVATAR_SIZE, borderRadius: AVATAR_SIZE / 2,
                  alignItems: 'center', justifyContent: 'center', backgroundColor: colors.primary,
                }}
              >
                <Text style={{ color: '#fff', ...TYPOGRAPHY.display }}>
                  {(user?.displayName || user?.email || '?')[0].toUpperCase()}
                </Text>
              </View>
            )}
            <View
              style={{
                position: 'absolute', bottom: -2, right: -2, width: 26, height: 26, borderRadius: 13,
                alignItems: 'center', justifyContent: 'center',
                backgroundColor: colors.primary, borderWidth: 2, borderColor: colors.bg,
              }}
            >
              {uploadingPhoto ? <ActivityIndicator size="small" color="#fff" /> : <Camera size={12} color="#fff" />}
            </View>
          </Pressable>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 8 }}>
            Tap your photo to change it
          </Text>
        </View>

        <SettingsRow Icon={Pencil} label="Display Name" value={user?.displayName || 'Not set'} index={0} onPress={openRename} />
        <SettingsRow Icon={Pencil} label="Bio" value={bio || 'Not set'} index={1} onPress={openBio} />
      </ScrollView>

      <Modal visible={renameVisible} transparent animationType="fade" onRequestClose={() => setRenameVisible(false)}>
        <KeyboardScreen style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 20 }}>
          <View style={{ borderRadius: 16, borderWidth: 1, padding: 20, backgroundColor: colors.surface, borderColor: colors.surface }}>
            <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>Edit name</Text>
            <TextInput
              style={{
                marginTop: 16, borderRadius: 12, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 12,
                fontSize: 16, backgroundColor: colors.bg, borderColor: colors.separator, color: colors.text, fontFamily: 'Nunito',
              }}
              value={newName}
              onChangeText={setNewName}
              placeholder="Your name"
              placeholderTextColor={colors.textSecondary}
              autoFocus
              maxLength={40}
            />
            <View style={{ flexDirection: 'row', gap: 12, marginTop: 20 }}>
              <Pressable
                style={{ flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border }}
                onPress={() => setRenameVisible(false)}
              >
                <Text style={{ fontFamily: 'Nunito-Bold', color: colors.textSecondary }}>Cancel</Text>
              </Pressable>
              <Pressable
                style={{ flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 12, backgroundColor: colors.primary }}
                onPress={saveRename}
                disabled={savingName}
              >
                {savingName ? <ActivityIndicator size="small" color="#fff" /> : <Text style={{ fontFamily: 'Nunito-Bold', color: '#fff' }}>Save</Text>}
              </Pressable>
            </View>
          </View>
        </KeyboardScreen>
      </Modal>

      <Modal visible={bioVisible} transparent animationType="fade" onRequestClose={() => setBioVisible(false)}>
        <KeyboardScreen style={{ flex: 1, backgroundColor: 'rgba(0,0,0,0.6)', justifyContent: 'center', padding: 20 }}>
          <View style={{ borderRadius: 16, borderWidth: 1, padding: 20, backgroundColor: colors.surface, borderColor: colors.surface }}>
            <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text }}>Edit bio</Text>
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, marginTop: 2 }}>
              A line or two so your friends know it's you.
            </Text>
            <TextInput
              style={{
                marginTop: 16, borderRadius: 12, borderWidth: 1, paddingHorizontal: 16, paddingVertical: 12,
                fontSize: 16, backgroundColor: colors.bg, borderColor: colors.separator, color: colors.text, fontFamily: 'Nunito',
                minHeight: 80, textAlignVertical: 'top',
              }}
              value={newBio}
              onChangeText={setNewBio}
              placeholder="Popcorn enthusiast. Horror movie coward."
              placeholderTextColor={colors.textSecondary}
              autoFocus
              multiline
              maxLength={200}
            />
            <View style={{ flexDirection: 'row', gap: 12, marginTop: 20 }}>
              <Pressable
                style={{ flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 12, borderWidth: 1, borderColor: colors.border }}
                onPress={() => setBioVisible(false)}
              >
                <Text style={{ fontFamily: 'Nunito-Bold', color: colors.textSecondary }}>Cancel</Text>
              </Pressable>
              <Pressable
                style={{ flex: 1, alignItems: 'center', paddingVertical: 12, borderRadius: 12, backgroundColor: colors.primary }}
                onPress={saveBio}
                disabled={savingBio}
              >
                {savingBio ? <ActivityIndicator size="small" color="#fff" /> : <Text style={{ fontFamily: 'Nunito-Bold', color: '#fff' }}>Save</Text>}
              </Pressable>
            </View>
          </View>
        </KeyboardScreen>
      </Modal>

      <Modal visible={photoSheetVisible} transparent animationType="fade" onRequestClose={() => setPhotoSheetVisible(false)}>
        <Pressable
          style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.55)' }}
          onPress={() => setPhotoSheetVisible(false)}
        >
          <View
            style={{
              borderTopLeftRadius: 24, borderTopRightRadius: 24, borderWidth: 1, borderBottomWidth: 0,
              paddingHorizontal: 20, paddingTop: 16, paddingBottom: 32,
              backgroundColor: colors.surface, borderColor: colors.surface,
            }}
          >
            <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary, textAlign: 'center', paddingVertical: 8, letterSpacing: 0.5 }}>
              Profile photo
            </Text>
            <Pressable
              style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14 }}
              onPress={() => { setPhotoSheetVisible(false); pickAndUploadPhoto(); }}
            >
              <Camera size={18} color={colors.primary} />
              <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.text }}>Change photo</Text>
            </Pressable>
            {user?.photoURL && (
              <Pressable
                style={{ flexDirection: 'row', alignItems: 'center', gap: 12, paddingVertical: 14, borderTopWidth: 1, borderColor: colors.border }}
                onPress={() => { setPhotoSheetVisible(false); removePhoto(); }}
              >
                <Trash2 size={18} color={colors.lost} />
                <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.lost }}>Remove photo</Text>
              </Pressable>
            )}
            <Pressable
              style={{ marginTop: 8, paddingVertical: 14, alignItems: 'center', borderTopWidth: 1, borderColor: colors.border }}
              onPress={() => setPhotoSheetVisible(false)}
            >
              <Text style={{ ...TYPOGRAPHY.bodyBold, color: colors.textSecondary }}>Cancel</Text>
            </Pressable>
          </View>
        </Pressable>
      </Modal>
    </View>
  );
}
