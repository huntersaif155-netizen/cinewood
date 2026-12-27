import Animated, { FadeInDown } from 'react-native-reanimated';
import { Sparkles } from 'lucide-react-native';
import React from 'react';
import { Modal, View, Text, TouchableOpacity, StyleSheet, ScrollView } from 'react-native';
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
      animationType="slide"
      onRequestClose={() => { if (!forceUpdate) handleLater(); }}
    >
      <View style={styles.backdrop}>
        <View style={[styles.card, { backgroundColor: colors.surface, borderColor: colors.surface }]}>
          <View style={[styles.iconWrap, { backgroundColor: `${colors.primary}1F`, borderColor: `${colors.primary}4D` }]}>
            <Rocket size={28} color={colors.primary} />
          </View>
          <Text style={{ ...TYPOGRAPHY.headingSmall, color: colors.text, textAlign: 'center', marginTop: 8 }}>
            A new Cinewood is here
          </Text>
          <Text style={{ ...TYPOGRAPHY.caption, color: colors.textSecondary, textAlign: 'center', marginTop: 4 }}>
            Version {update.latestVersion} • {update.releaseDate}
          </Text>

          {!!update.changelog && (
            <ScrollView style={{ maxHeight: 260, alignSelf: 'stretch', marginTop: 16 }} showsVerticalScrollIndicator={false}>
              {update.changelog.split('\n').map((line) => line.trim()).filter(Boolean).map((line, i) => {
                // "Title:" or "*Title*" becomes a heading, everything else a highlight card.
                const heading = /^\*.*\*:?$/.test(line) || line.endsWith(':');
                const text = line.replace(/^[-•*]\s*/, '').replace(/\*/g, '').replace(/:$/, '');
                return heading ? (
                  <Text key={i} style={{ ...TYPOGRAPHY.title, color: colors.text, marginTop: 8, marginBottom: 8 }}>{text}</Text>
                ) : (
                  <Animated.View key={i} entering={FadeInDown.delay(i * 60)} style={{ flexDirection: 'row', gap: 10, padding: 12, marginBottom: 8, borderRadius: 14, backgroundColor: colors.bg }}>
                    <Sparkles size={16} color={colors.primary} />
                    <Text style={{ ...TYPOGRAPHY.bodySmall, color: colors.text, flex: 1 }}>{text}</Text>
                  </Animated.View>
                );
              })}
            </ScrollView>
          )}

          <TouchableOpacity
            style={[styles.downloadBtn, { backgroundColor: colors.primary }]}
            activeOpacity={0.85}
            onPress={handleDownload}
          >
            <Download size={18} color="#fff" />
            <Text style={styles.downloadText}>Update now</Text>
          </TouchableOpacity>

          {!forceUpdate && (
            <TouchableOpacity style={styles.laterBtn} activeOpacity={0.7} onPress={handleLater}>
              <Text style={{ ...TYPOGRAPHY.body, color: colors.textSecondary }}>Skip for now</Text>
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
