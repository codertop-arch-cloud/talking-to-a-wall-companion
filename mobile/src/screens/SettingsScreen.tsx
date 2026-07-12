import React, { useState } from 'react';
import { StyleSheet, ScrollView, View, Alert, TouchableOpacity, Modal, TextInput } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../hooks/useTheme';
import { useReflections } from '../hooks/useReflections';
import { Title, Heading, Body, Subtext } from '../components/Typography';
import { FrostedCard } from '../components/FrostedCard';
import { Button } from '../components/Button';
import { SPACING, BORDER_RADIUS } from '../constants/theme';
import { Feather } from '@expo/vector-icons';

export const SettingsScreen: React.FC = () => {
  const { theme, themeMode, setThemeMode } = useTheme();
  const { reflections, clearAllData } = useReflections();
  const [exportModalVisible, setExportModalVisible] = useState(false);
  const [exportJson, setExportJson] = useState('');

  const handleExportData = () => {
    try {
      const dataStr = JSON.stringify(reflections, null, 2);
      setExportJson(dataStr);
      setExportModalVisible(true);
    } catch (e) {
      Alert.alert('Export Failed', 'Unable to format your reflection data.');
    }
  };

  const handleClearData = () => {
    Alert.alert(
      'Clear All Data',
      'This will permanently delete all your reflection logs and metrics. This action cannot be undone. Are you sure?',
      [
        { text: 'Cancel', style: 'cancel' },
        { 
          text: 'Delete Everything', 
          style: 'destructive',
          onPress: async () => {
            await clearAllData();
            Alert.alert('Data Cleared', 'Your history has been completely deleted.');
          }
        }
      ]
    );
  };

  const themeOptions = [
    { label: 'Light', value: 'light' as const, icon: 'sun' as const },
    { label: 'Dark', value: 'dark' as const, icon: 'moon' as const },
    { label: 'System', value: 'system' as const, icon: 'monitor' as const },
  ];

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <View style={styles.header}>
          <Title style={styles.title}>Settings</Title>
        </View>

        {/* Theme Section */}
        <Heading level={3} weight="semibold" style={styles.sectionTitle}>
          Appearance
        </Heading>
        <FrostedCard style={styles.card}>
          <View style={styles.themeRow}>
            {themeOptions.map((opt) => {
              const isActive = themeMode === opt.value;
              return (
                <TouchableOpacity
                  key={opt.value}
                  activeOpacity={0.8}
                  onPress={() => setThemeMode(opt.value)}
                  style={[
                    styles.themeBtn,
                    { borderColor: theme.colors.border },
                    isActive && { backgroundColor: theme.colors.primaryMuted, borderColor: theme.colors.primary },
                  ]}
                >
                  <Feather 
                    name={opt.icon} 
                    size={16} 
                    color={isActive ? theme.colors.primary : theme.colors.textSecondary} 
                  />
                  <Body 
                    weight={isActive ? 'semibold' : 'regular'} 
                    style={[
                      styles.themeBtnLabel,
                      { color: isActive ? theme.colors.primary : theme.colors.textSecondary }
                    ]}
                  >
                    {opt.label}
                  </Body>
                </TouchableOpacity>
              );
            })}
          </View>
        </FrostedCard>

        {/* Data Section */}
        <Heading level={3} weight="semibold" style={styles.sectionTitle}>
          Data Management
        </Heading>
        <FrostedCard style={styles.card}>
          <TouchableOpacity 
            activeOpacity={0.7} 
            onPress={handleExportData}
            style={[styles.settingsRow, { borderBottomWidth: 1, borderBottomColor: theme.colors.border }]}
          >
            <View style={styles.rowLabelGroup}>
              <Feather name="download" size={18} color={theme.colors.textSecondary} style={styles.rowIcon} />
              <Body>Export Reflections JSON</Body>
            </View>
            <Feather name="chevron-right" size={16} color={theme.colors.textMuted} />
          </TouchableOpacity>

          <TouchableOpacity 
            activeOpacity={0.7} 
            onPress={handleClearData}
            style={styles.settingsRow}
          >
            <View style={styles.rowLabelGroup}>
              <Feather name="trash-2" size={18} color={theme.colors.warn} style={styles.rowIcon} />
              <Body color={theme.colors.warn}>Clear All History</Body>
            </View>
            <Feather name="chevron-right" size={16} color={theme.colors.textMuted} />
          </TouchableOpacity>
        </FrostedCard>

        {/* About Section */}
        <Heading level={3} weight="semibold" style={styles.sectionTitle}>
          About
        </Heading>
        <FrostedCard style={styles.card}>
          <Heading level={3} weight="semibold" style={styles.aboutHeader}>
            Talking To A Wall Mobile
          </Heading>
          <Body style={styles.aboutText}>
            This application is the mobile companion to the "Talking To A Wall" Chrome Extension. 
          </Body>
          <Body style={styles.aboutText}>
            Unlike typical AI apps, our goal is NOT to facilitate chatting with AI. Instead, we provide tools to inspect, verify, and limit the cognitive impact of highly agreeable chatbots.
          </Body>
          <Body style={styles.aboutText}>
            Use this space to daily review your mental agency and reintroduce healthy epistemic friction into your digital life.
          </Body>
          <View style={[styles.divider, { backgroundColor: theme.colors.border }]} />
          <Subtext style={styles.versionText}>
            Version 1.0.0 • Made for Independent Thought
          </Subtext>
        </FrostedCard>
      </ScrollView>

      {/* Export Data Modal */}
      <Modal
        visible={exportModalVisible}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setExportModalVisible(false)}
      >
        <SafeAreaView style={[styles.modalContainer, { backgroundColor: theme.colors.background }]}>
          <View style={styles.modalHeader}>
            <Heading level={3} weight="semibold" style={styles.modalTitleText}>
              Export Data
            </Heading>
            <TouchableOpacity 
              onPress={() => setExportModalVisible(false)}
              style={[styles.closeBtn, { backgroundColor: theme.colors.border }]}
            >
              <Feather name="x" size={18} color={theme.colors.text} />
            </TouchableOpacity>
          </View>
          
          <View style={styles.modalContent}>
            <Subtext style={styles.exportDesc}>
              Select and copy the JSON payload below to back up or migrate your reflections.
            </Subtext>
            <TextInput
              value={exportJson}
              editable={false}
              multiline
              selectTextOnFocus
              style={[
                styles.jsonInput, 
                { 
                  borderColor: theme.colors.border, 
                  color: theme.colors.text,
                  backgroundColor: theme.dark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.02)'
                }
              ]}
            />
            <Button
              title="Done"
              onPress={() => setExportModalVisible(false)}
              style={styles.doneBtn}
            />
          </View>
        </SafeAreaView>
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  scrollContent: {
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xl,
  },
  header: {
    marginBottom: SPACING.lg,
  },
  title: {
    fontSize: 28,
  },
  sectionTitle: {
    fontSize: 14,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    marginTop: SPACING.lg,
    marginBottom: SPACING.sm,
    paddingHorizontal: SPACING.xs,
  },
  card: {
    padding: 0,
    overflow: 'hidden',
  },
  themeRow: {
    flexDirection: 'row',
    padding: SPACING.sm,
    justifyContent: 'space-between',
  },
  themeBtn: {
    flex: 1,
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'center',
    paddingVertical: SPACING.sm,
    borderWidth: 1,
    borderRadius: BORDER_RADIUS.md,
    marginHorizontal: SPACING.xs,
  },
  themeBtnLabel: {
    marginLeft: 6,
    fontSize: 13,
  },
  settingsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    padding: SPACING.md,
  },
  rowLabelGroup: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  rowIcon: {
    marginRight: SPACING.md,
  },
  aboutHeader: {
    fontSize: 16,
    marginTop: SPACING.md,
    marginBottom: SPACING.sm,
    paddingHorizontal: SPACING.md,
  },
  aboutText: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: SPACING.sm,
    paddingHorizontal: SPACING.md,
  },
  divider: {
    height: 1,
    marginVertical: SPACING.md,
    marginHorizontal: SPACING.md,
  },
  versionText: {
    textAlign: 'center',
    marginBottom: SPACING.md,
    fontSize: 12,
  },
  modalContainer: {
    flex: 1,
  },
  modalHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0,0,0,0.05)',
  },
  modalTitleText: {
    fontSize: 14,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  closeBtn: {
    width: 28,
    height: 28,
    borderRadius: BORDER_RADIUS.round,
    justifyContent: 'center',
    alignItems: 'center',
  },
  modalContent: {
    flex: 1,
    padding: SPACING.lg,
  },
  exportDesc: {
    marginBottom: SPACING.md,
    fontSize: 13,
  },
  jsonInput: {
    flex: 1,
    borderWidth: 1,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    fontFamily: 'Courier',
    fontSize: 12,
    textAlignVertical: 'top',
    marginBottom: SPACING.md,
  },
  doneBtn: {
    height: 48,
  },
});
