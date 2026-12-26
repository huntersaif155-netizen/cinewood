import React from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet } from 'react-native';
import { Rocket, Download } from 'lucide-react-native';
import { useThemeColors } from '../theme/palette';
import { TYPOGRAPHY } from '../theme/tokens';
import { openApkUrl, setDismissedVersionCode } from '../services/updateService';

export default function UpdateDialog({ visible, update, onDismiss }) {
  const colors = useThemeColors();
  if (!update) return null;
  const forceUpdate = !!update.forceUpdate;

  const handleLater = async () => {
    await setDismissedVersionCode(update.versionCode);
    onDismiss();
  };

  const handleDownload = () => {
    openApkUrl(update.apkUrl);
  };

  return (
    <Modal
      visible={visible}
      transparent
      animationType="fade"
      onRequestClose={() => { if (!forceUpdate) handleLater(); }}
    >
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.border }]}>
          <View style={[styles.iconWrap, { backgroundColor: `${colors.primary}1F`, borderColor: `${colors.primary}4D` }]}>
            <Rocket size={28} color={colors.primary} />
          </View>
          <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text, textAlign: 'center', marginTop: 8 }}>
            New Version Available
          </Text>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, textAlign: 'center', marginTop: 4 }}>
            Version {update.latestVersion} • {update.releaseDate}
          </Text>

          {!!update.changelog && (
            <View style={[styles.changelogBox, { backgroundColor: colors.bg, borderColor: colors.border }]}>
              <Text style={{ ...TYPOGRAPHY.captionBold, color: colors.textSecondary, marginBottom: 4 }}>
                WHAT'S NEW
              </Text>
              <Text style={{ ...TYPOGRAPHY.body, color: colors.text }}>{update.changelog}</Text>
            </View>
          )}

          <TouchableOpacity
            style={[styles.downloadBtn, { backgroundColor: colors.primary }]}
            activeOpacity={0.85}
            onPress={handleDownload}
          >
            <Download size={18} color="#fff" />
            <Text style={styles.downloadText}>Download Update</Text>
          </TouchableOpacity>

          {!forceUpdate && (
            <TouchableOpacity style={styles.laterBtn} activeOpacity={0.7} onPress={handleLater}>
              <Text style={{ ...TYPOGRAPHY.body, color: colors.textSecondary }}>Later</Text>
            </TouchableOpacity>
          )}

          {forceUpdate && (
            <Text style={{ ...TYPOGRAPHY.caption, color: colors.lost, textAlign: 'center', marginTop: 8 }}>
              This update is required to continue.
            </Text>
          )}
        </View>
      </View>
    </Modal>
  );
}

const styles = StyleSheet.create({
  backdrop: { flex: 1, backgroundColor: 'rgba(3, 8, 15, 0.85)', alignItems: 'center', justifyContent: 'center', padding: 24 },
  card: {
    width: '100%', maxWidth: 360, borderRadius: 22,
    borderWidth: 1, padding: 24, alignItems: 'center',
  },
  iconWrap: {
    width: 56, height: 56, borderRadius: 999,
    alignItems: 'center', justifyContent: 'center', borderWidth: 1,
  },
  changelogBox: {
    width: '100%', borderRadius: 16,
    borderWidth: 1, padding: 16, marginTop: 16,
  },
  downloadBtn: {
    flexDirection: 'row', alignItems: 'center', justifyContent: 'center', gap: 8,
    width: '100%', paddingVertical: 14,
    borderRadius: 16, marginTop: 24,
  },
  downloadText: { color: '#fff', ...TYPOGRAPHY.bodyBold },
  laterBtn: { paddingVertical: 12, marginTop: 4 },
});
