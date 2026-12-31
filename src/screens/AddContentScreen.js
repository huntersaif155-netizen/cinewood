import React, { useState } from 'react';
import { View, Text, TextInput, TouchableOpacity, StyleSheet, Alert, ScrollView, ActivityIndicator } from 'react-native';
import { Image } from 'expo-image';
import * as ImagePicker from 'expo-image-picker';
import { colors, spacing, radius, typography } from '../theme/theme';
import GenreChips from '../components/GenreChips';
import {
  addContent,
  logActivity,
  uploadThumbnail,
  updateContentThumbnail,
  searchContentByName,
} from '../services/db';
import { auth } from '../services/firebase';

export default function AddContentScreen({ navigation }) {
  const [name, setName] = useState('');
  const [year, setYear] = useState('');
  const [thumbnailUri, setThumbnailUri] = useState(null);
  const [genres, setGenres] = useState([]);
  const [saving, setSaving] = useState(false);
  const [checking, setChecking] = useState(false);

  const pickImage = async () => {
    const perm = await ImagePicker.requestMediaLibraryPermissionsAsync();
    if (!perm.granted) return Alert.alert('Permission needed', 'Allow photo access to add a thumbnail.');
    const result = await ImagePicker.launchImageLibraryAsync({
      mediaTypes: ImagePicker.MediaTypeOptions.Images,
      quality: 0.7,
    });
    if (!result.canceled) setThumbnailUri(result.assets[0].uri);
  };

  const toggleGenre = (g) => {
    setGenres((prev) => (prev.includes(g) ? prev.filter((x) => x !== g) : [...prev, g]));
  };

  const handleSave = async () => {
    if (!name.trim()) return Alert.alert('Missing name', 'Give it a title.');
    if (!year.trim() || isNaN(Number(year)))
      return Alert.alert('Invalid year', 'Enter a valid release year.');

    // Check for duplicates first
    setChecking(true);
    let existing = [];
    try {
      existing = await searchContentByName(name.trim());
    } finally {
      setChecking(false);
    }

    if (existing.length > 0) {
      Alert.alert(
        'Already in the library',
        `"${existing[0].name}" is already in the collection. Would you like to view it instead?`,
        [
          {
            text: 'View it',
            onPress: () =>
              navigation.replace('ContentDetail', { contentId: existing[0].id }),
          },
          { text: 'Add anyway', onPress: () => doSave() },
          { text: 'Cancel', style: 'cancel' },
        ]
      );
      return;
    }

    doSave();
  };

  const doSave = async () => {
    setSaving(true);
    try {
      const user = auth.currentUser;
      const ref = await addContent({
        name: name.trim(),
        thumbnailUrl: null,
        year: Number(year),
        genres,
        addedBy: user?.uid,
      });

      if (thumbnailUri) {
        const sharedUrl = await uploadThumbnail(thumbnailUri);
        await updateContentThumbnail(ref.id, sharedUrl);
      }

      await logActivity({
        type: 'added_content',
        userId: user?.uid,
        userName: user?.displayName || 'Someone',
        contentId: ref.id,
        contentName: name.trim(),
      });
      navigation.replace('ContentDetail', { contentId: ref.id });
    } catch (err) {
      Alert.alert('Failed to save', err.message);
    } finally {
      setSaving(false);
    }
  };

  const busy = saving || checking;

  return (
    <ScrollView style={styles.container} contentContainerStyle={{ padding: spacing.lg }}>
      <Text style={[typography.h1, { marginBottom: spacing.lg }]}>Add new content</Text>

      <Text style={typography.caption}>Name</Text>
      <TextInput
        style={styles.input}
        placeholder="e.g. Obsession"
        placeholderTextColor={colors.textSecondary}
        value={name}
        onChangeText={setName}
      />

      <Text style={typography.caption}>Thumbnail</Text>
      <TouchableOpacity style={styles.thumbPicker} onPress={pickImage}>
        {thumbnailUri ? (
          <Image source={{ uri: thumbnailUri }} style={styles.thumbPreview} />
        ) : (
          <Text style={{ color: colors.textSecondary }}>Tap to choose an image</Text>
        )}
      </TouchableOpacity>

      <Text style={typography.caption}>Release year</Text>
      <TextInput
        style={styles.input}
        placeholder="e.g. 2024"
        placeholderTextColor={colors.textSecondary}
        keyboardType="number-pad"
        value={year}
        onChangeText={setYear}
      />

      <Text style={[typography.caption, { marginBottom: spacing.sm }]}>Genres</Text>
      <GenreChips selected={genres} onToggle={toggleGenre} />

      <TouchableOpacity style={styles.button} onPress={handleSave} disabled={busy}>
        {busy ? (
          <ActivityIndicator color={colors.background} />
        ) : (
          <Text style={styles.buttonText}>Save Content</Text>
        )}
      </TouchableOpacity>
    </ScrollView>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1, backgroundColor: colors.background },
  input: {
    backgroundColor: colors.surface,
    borderColor: colors.border,
    borderWidth: 1,
    borderRadius: radius.md,
    padding: spacing.md,
    color: colors.textPrimary,
    marginTop: spacing.xs,
    marginBottom: spacing.md,
  },
  thumbPicker: {
    height: 160,
    borderRadius: radius.md,
    borderWidth: 1,
    borderColor: colors.border,
    borderStyle: 'dashed',
    backgroundColor: colors.surface,
    alignItems: 'center',
    justifyContent: 'center',
    marginTop: spacing.xs,
    marginBottom: spacing.md,
    overflow: 'hidden',
  },
  thumbPreview: { width: '100%', height: '100%' },
  button: {
    backgroundColor: colors.accentBlue,
    borderRadius: radius.md,
    padding: spacing.md,
    alignItems: 'center',
    marginTop: spacing.lg,
    marginBottom: spacing.xl,
  },
  buttonText: { color: colors.background, fontWeight: '700', fontSize: 16 },
});
