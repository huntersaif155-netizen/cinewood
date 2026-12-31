import React, { useEffect, useState, useCallback } from 'react';
import {
  View, Text, TextInput, TouchableOpacity, StyleSheet, ScrollView,
  Switch, Alert, ActivityIndicator, KeyboardAvoidingView, Platform,
} from 'react-native';
import { FileText, PlusCircle, Eye, Sparkles, CloudUpload, Trash2 } from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import {
  fetchRawUpdateDoc, publishUpdate, announceUpdate, deleteUpdateDoc, isNewerVersion, CURRENT_VERSION_CODE,
} from '../services/updateService';

const EMPTY_FORM = {
  latestVersion: '',
  versionCode: '',
  apkUrl: '',
  changelog: '',
  releaseDate: '',
  active: true,
  forceUpdate: false,
};

export default function DeveloperSettingsScreen() {
  const colors = useThemeColors();
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [form, setForm] = useState(EMPTY_FORM);
  const [existing, setExisting] = useState(false);
  const [showPreview, setShowPreview] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    const data = await fetchRawUpdateDoc();
    if (data) {
      setForm({
        latestVersion: data.latestVersion ?? '',
        versionCode: data.versionCode != null ? String(data.versionCode) : '',
        apkUrl: data.apkUrl ?? '',
        changelog: data.changelog ?? '',
        releaseDate: data.releaseDate ?? '',
        active: data.active ?? true,
        forceUpdate: data.forceUpdate ?? false,
      });
      setExisting(true);
    } else {
      setForm(EMPTY_FORM);
      setExisting(false);
    }
    setLoading(false);
  }, []);

  useEffect(() => { load(); }, [load]);

  const set = (key, value) => setForm((f) => ({ ...f, [key]: value }));

  const validate = () => {
    if (!form.latestVersion.trim()) return 'Version (e.g. 1.2) is required.';
    if (!form.versionCode.trim() || Number.isNaN(Number(form.versionCode))) return 'Version code must be a number.';
    if (!form.apkUrl.trim()) return 'APK URL is required.';
    return null;
  };

  const handlePublish = async () => {
    const error = validate();
    if (error) {
      Alert.alert('Missing info', error);
      return;
    }
    setSaving(true);
    try {
      await publishUpdate({
        latestVersion: form.latestVersion.trim(),
        versionCode: Number(form.versionCode),
        apkUrl: form.apkUrl.trim(),
        changelog: form.changelog.trim(),
        releaseDate: form.releaseDate.trim(),
        active: form.active,
        forceUpdate: form.forceUpdate,
      });
      setExisting(true);
      let note = existing ? 'Update saved.' : 'Update published.';
      if (form.active) {
        try {
          const sent = await announceUpdate({
            versionCode: Number(form.versionCode),
            apkUrl: form.apkUrl.trim(),
          });
          if (sent !== null) note += ` Notification sent to ${sent} device${sent === 1 ? '' : 's'}.`;
        } catch (e) {
          note += ' The notification could not be sent, tap save again to retry.';
        }
      }
      Alert.alert('Published', note);
    } catch (e) {
      Alert.alert('Error', 'Could not publish the update. Check Firestore rules and connection.');
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = () => {
    Alert.alert(
      'Delete update?',
      'This removes the published update document. You can recreate the same version number afterwards.',
      [
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Delete',
          style: 'destructive',
          onPress: async () => {
            setSaving(true);
            try {
              await deleteUpdateDoc();
              setForm(EMPTY_FORM);
              setExisting(false);
              Alert.alert('Deleted', 'The update document was removed.');
            } catch (e) {
              Alert.alert('Error', 'Could not delete the update.');
            } finally {
              setSaving(false);
            }
          },
        },
      ]
    );
  };

  const previewData = {
    ...form,
    versionCode: Number(form.versionCode) || 0,
  };
  const previewIsNewer = isNewerVersion(previewData);

  if (loading) {
    return (
      <View style={[styles.center, { backgroundColor: colors.bg }]}>
        <ActivityIndicator color={colors.primary} />
      </View>
    );
  }

  return (
    <KeyboardAvoidingView
      style={{ flex: 1 }}
      behavior={Platform.OS === 'ios' ? 'padding' : undefined}
    >
      <ScrollView style={[styles.container, { backgroundColor: colors.bg }]} contentContainerStyle={{ padding: 24 }}>
        <View style={[styles.statusBadge, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
          {existing ? (
            <FileText size={14} color={colors.primary} />
          ) : (
            <PlusCircle size={14} color={colors.primary} />
          )}
          <Text style={[styles.statusText, { color: colors.textSecondary }]}>
            {existing ? 'Editing existing update document' : 'No update document yet, publishing will create one'}
          </Text>
        </View>

        <Field label="Version (e.g. 1.2, 1.2.1, 2.0)" colors={colors}>
          <TextInput
            style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.surface, color: colors.text }]}
            value={form.latestVersion}
            onChangeText={(v) => set('latestVersion', v)}
            placeholder="1.2"
            placeholderTextColor={colors.textSecondary}
            autoCapitalize="none"
          />
        </Field>

        <Field label="Version code (integer, must be entered manually)" colors={colors}>
          <TextInput
            style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.surface, color: colors.text }]}
            value={form.versionCode}
            onChangeText={(v) => set('versionCode', v.replace(/[^0-9]/g, ''))}
            placeholder={`Currently installed: ${CURRENT_VERSION_CODE}`}
            placeholderTextColor={colors.textSecondary}
            keyboardType="number-pad"
          />
        </Field>

        <Field label="APK URL" colors={colors}>
          <TextInput
            style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.surface, color: colors.text }]}
            value={form.apkUrl}
            onChangeText={(v) => set('apkUrl', v)}
            placeholder="https://drive.google.com/..."
            placeholderTextColor={colors.textSecondary}
            autoCapitalize="none"
          />
        </Field>

        <Field label="Release date" colors={colors}>
          <TextInput
            style={[styles.input, { backgroundColor: colors.surface, borderColor: colors.surface, color: colors.text }]}
            value={form.releaseDate}
            onChangeText={(v) => set('releaseDate', v)}
            placeholder="e.g. 2026-07-30"
            placeholderTextColor={colors.textSecondary}
          />
        </Field>

        <Field label="What's new / changelog" colors={colors}>
          <TextInput
            style={[styles.input, styles.textArea, { backgroundColor: colors.surface, borderColor: colors.surface, color: colors.text }]}
            value={form.changelog}
            onChangeText={(v) => set('changelog', v)}
            placeholder="Bug fixes, new profile design, faster chat..."
            placeholderTextColor={colors.textSecondary}
            multiline
          />
        </Field>

        <View style={[styles.switchRow, { borderBottomColor: colors.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 15, color: colors.text, fontFamily: 'Nunito-Bold' }}>Active</Text>
            <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito' }}>Users only see this update when it's active.</Text>
          </View>
          <Switch
            value={form.active}
            onValueChange={(v) => set('active', v)}
            trackColor={{ false: colors.border, true: colors.primary }}
          />
        </View>

        <View style={[styles.switchRow, { borderBottomColor: colors.border }]}>
          <View style={{ flex: 1 }}>
            <Text style={{ fontSize: 15, color: colors.text, fontFamily: 'Nunito-Bold' }}>Force update</Text>
            <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito' }}>Blocks the app until the user updates.</Text>
          </View>
          <Switch
            value={form.forceUpdate}
            onValueChange={(v) => set('forceUpdate', v)}
            trackColor={{ false: colors.border, true: colors.lost }}
          />
        </View>

        <TouchableOpacity
          style={[styles.previewBtn, { borderColor: colors.primary }]}
          activeOpacity={0.8}
          onPress={() => setShowPreview((s) => !s)}
        >
          <Eye size={18} color={colors.primary} />
          <Text style={[styles.previewBtnText, { color: colors.primary }]}>{showPreview ? 'Hide preview' : 'Preview update'}</Text>
        </TouchableOpacity>

        {showPreview && (
          <View style={[styles.previewCard, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
            <View style={[styles.badge, { backgroundColor: `${colors.primary}1F`, borderColor: colors.primary }]}>
              <Sparkles size={14} color={colors.primary} />
              <Text style={[styles.badgeText, { color: colors.primary }]}>{previewIsNewer ? 'New Version' : 'Not newer than installed build'}</Text>
            </View>
            <Text style={{ ...TYPOGRAPHY.heading, color: colors.text, marginTop: 8 }}>{form.latestVersion || 'Version'}</Text>
            <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito', marginTop: 2 }}>Released {form.releaseDate || '-'}</Text>
            {!!form.changelog && (
              <View style={[styles.changelogBox, { backgroundColor: colors.bg, borderColor: colors.separator }]}>
                <Text style={{ fontSize: 13, color: colors.textSecondary, fontFamily: 'Nunito-Bold', marginBottom: 6 }}>
                  WHAT'S NEW
                </Text>
                <Text style={{ fontSize: 15, color: colors.text, fontFamily: 'Nunito' }}>{form.changelog}</Text>
              </View>
            )}
            {form.forceUpdate && (
              <Text style={{ fontSize: 13, color: colors.lost, marginTop: 8, fontFamily: 'Nunito' }}>
                This will force-block users until they update.
              </Text>
            )}
          </View>
        )}

        <TouchableOpacity
          style={[styles.publishBtn, { backgroundColor: colors.primary }, saving && { opacity: 0.6 }]}
          activeOpacity={0.85}
          onPress={handlePublish}
          disabled={saving}
        >
          {saving ? (
            <ActivityIndicator color="#fff" />
          ) : (
            <>
              <CloudUpload size={18} color="#fff" />
              <Text style={styles.publishBtnText}>{existing ? 'Save changes' : 'Publish update'}</Text>
            </>
          )}
        </TouchableOpacity>

        {existing && (
          <TouchableOpacity
            style={[styles.deleteBtn, { borderColor: colors.lost }]}
            activeOpacity={0.8}
            onPress={handleDelete}
            disabled={saving}
          >
            <Trash2 size={18} color={colors.lost} />
            <Text style={[styles.deleteBtnText, { color: colors.lost }]}>Delete update</Text>
          </TouchableOpacity>
        )}
      </ScrollView>
    </KeyboardAvoidingView>
  );
}

function Field({ label, children, colors }) {
  return (
    <View style={{ marginBottom: 16 }}>
      <Text style={{ fontSize: 12, marginBottom: 6, fontFamily: 'Nunito-Bold', color: colors.textSecondary }}>
        {label.toUpperCase()}
      </Text>
      {children}
    </View>
  );
}

const styles = StyleSheet.create({
  container: { flex: 1 },
  center: { flex: 1, alignItems: 'center', justifyContent: 'center' },
  statusBadge: {
    flexDirection: 'row', alignItems: 'center', gap: 6,
    borderRadius: 16, borderWidth: 1,
    paddingHorizontal: 16, paddingVertical: 8, marginBottom: 24,
  },
  statusText: { fontSize: 12, flex: 1, fontFamily: 'Nunito' },
  input: {
    borderRadius: 16, borderWidth: 1,
    paddingHorizontal: 16, paddingVertical: 12, ...TYPOGRAPHY.body,
  },
  textArea: { minHeight: 90, textAlignVertical: 'top' },
  switchRow: {
    flexDirection: 'row', alignItems: 'center', gap: 16,
    paddingVertical: 8, borderBottomWidth: 1,
    marginBottom: 8,
  },
  previewBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 6,
    borderWidth: 1, borderRadius: 16,
    paddingVertical: 12, marginTop: 16,
  },
  previewBtnText: { fontFamily: 'Nunito-Bold' },
  previewCard: {
    borderRadius: 22, borderWidth: 1,
    padding: 24, marginTop: 16,
  },
  badge: {
    flexDirection: 'row', alignItems: 'center', gap: 4,
    paddingHorizontal: 10, paddingVertical: 4, borderRadius: 999, borderWidth: 1,
    alignSelf: 'flex-start',
  },
  badgeText: { ...TYPOGRAPHY.captionBold },
  changelogBox: {
    borderRadius: 16, borderWidth: 1,
    padding: 16, marginTop: 24,
  },
  publishBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    paddingVertical: 14, borderRadius: 16, marginTop: 32,
  },
  publishBtnText: { color: '#fff', ...TYPOGRAPHY.bodyBold },
  deleteBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    borderWidth: 1, paddingVertical: 14, borderRadius: 16, marginTop: 16,
  },
  deleteBtnText: { ...TYPOGRAPHY.bodyBold },
});
