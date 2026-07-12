import React, { useCallback } from 'react';
import { StyleSheet, ScrollView, View, TouchableOpacity } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../hooks/useTheme';
import { useReflections } from '../hooks/useReflections';
import { Title, Heading, Body, Subtext } from '../components/Typography';
import { FrostedCard } from '../components/FrostedCard';
import { Button } from '../components/Button';
import { QuoteCard } from '../components/QuoteCard';
import { SPACING, BORDER_RADIUS } from '../constants/theme';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect, useNavigation } from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';

type TabParamList = {
  Home: undefined;
  Reflection: undefined;
  Insights: undefined;
  Learn: undefined;
  Settings: undefined;
};

export const HomeScreen: React.FC = () => {
  const { theme } = useTheme();
  const { reflections, metrics, refreshReflections } = useReflections();
  const navigation = useNavigation<BottomTabNavigationProp<TabParamList>>();

  // Refresh data whenever screen comes into focus
  useFocusEffect(
    useCallback(() => {
      refreshReflections();
    }, [])
  );

  const getGreeting = () => {
    const hr = new Date().getHours();
    if (hr < 12) return 'Good morning';
    if (hr < 17) return 'Good afternoon';
    return 'Good evening';
  };

  // Check if today's reflection is complete
  const todayStr = new Date().toLocaleDateString();
  const isReflectionCompleteToday = reflections.some(
    (ref) => new Date(ref.createdAt).toLocaleDateString() === todayStr
  );

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <View style={styles.header}>
          <Subtext weight="medium" style={styles.dateSub}>
            {new Date().toLocaleDateString('en-US', { weekday: 'long', month: 'short', day: 'numeric' })}
          </Subtext>
          <Title style={styles.title}>{getGreeting()}</Title>
        </View>

        {/* Reflection Status Card */}
        <FrostedCard style={styles.statusCard}>
          {isReflectionCompleteToday ? (
            <View style={styles.statusCompleted}>
              <View style={[styles.statusIconContainer, { backgroundColor: theme.colors.accentMuted }]}>
                <Feather name="check" size={24} color={theme.colors.accent} />
              </View>
              <View style={styles.statusTextContainer}>
                <Heading level={3} weight="semibold">Today's Reflection Complete</Heading>
                <Body style={styles.statusDesc}>
                  You've checked in today. Your reflection has been logged in Insights.
                </Body>
              </View>
            </View>
          ) : (
            <View style={styles.statusPending}>
              <View style={[styles.statusIconContainer, { backgroundColor: theme.colors.primaryMuted }]}>
                <Feather name="activity" size={24} color={theme.colors.primary} />
              </View>
              <View style={styles.statusTextContainer}>
                <Heading level={3} weight="semibold">Reflection Pending</Heading>
                <Body style={styles.statusDesc}>
                  Take 2 minutes to examine how your recent chatbot chats affected your thinking.
                </Body>
              </View>
            </View>
          )}
          
          {!isReflectionCompleteToday && (
            <Button
              title="Begin Daily Reflection"
              onPress={() => navigation.navigate('Reflection')}
              style={styles.actionBtn}
            />
          )}
        </FrostedCard>

        {/* Stats Grid */}
        <View style={styles.statsRow}>
          {/* Streak Card */}
          <FrostedCard style={styles.statCell}>
            <View style={styles.statHeader}>
              <Feather name="zap" size={16} color={theme.colors.warn} />
              <Subtext weight="semibold" style={styles.statLabel}>Streak</Subtext>
            </View>
            <Heading level={1} style={styles.statValue}>
              {metrics.reflectionStreak}
              <Subtext style={styles.statUnit}> days</Subtext>
            </Heading>
          </FrostedCard>

          {/* Validation Card */}
          <FrostedCard style={styles.statCell}>
            <View style={styles.statHeader}>
              <Feather name="shield" size={16} color={theme.colors.primary} />
              <Subtext weight="semibold" style={styles.statLabel}>Validation</Subtext>
            </View>
            <Heading level={1} style={styles.statValue}>
              {metrics.validationRatio}
              <Subtext style={styles.statUnit}>%</Subtext>
            </Heading>
          </FrostedCard>
        </View>

        {/* Daily Quote Card */}
        <QuoteCard />

        {/* Short About CTA */}
        <TouchableOpacity 
          activeOpacity={0.8}
          onPress={() => navigation.navigate('Learn')}
          style={styles.learnCTA}
        >
          <FrostedCard style={styles.ctaCard}>
            <View style={styles.ctaContent}>
              <View style={styles.ctaTextContainer}>
                <Heading level={3} weight="semibold" style={styles.ctaTitle}>
                  Why are we here?
                </Heading>
                <Body style={styles.ctaDesc}>
                  Learn how conversational friction collapse alters cognitive independence.
                </Body>
              </View>
              <Feather name="chevron-right" size={20} color={theme.colors.textSecondary} />
            </View>
          </FrostedCard>
        </TouchableOpacity>
      </ScrollView>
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
  dateSub: {
    textTransform: 'uppercase',
    letterSpacing: 1.2,
    fontSize: 12,
    marginBottom: SPACING.xs,
  },
  title: {
    fontSize: 32,
    lineHeight: 38,
  },
  statusCard: {
    padding: SPACING.md,
    marginBottom: SPACING.md,
  },
  statusCompleted: {
    flexDirection: 'row',
    alignItems: 'center',
  },
  statusPending: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.md,
  },
  statusIconContainer: {
    width: 48,
    height: 48,
    borderRadius: BORDER_RADIUS.md,
    justifyContent: 'center',
    alignItems: 'center',
    marginRight: SPACING.md,
  },
  statusTextContainer: {
    flex: 1,
  },
  statusDesc: {
    marginTop: 4,
    fontSize: 14,
    lineHeight: 20,
  },
  actionBtn: {
    marginTop: SPACING.xs,
  },
  statsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.md,
  },
  statCell: {
    flex: 1,
    marginHorizontal: SPACING.xs,
    marginVertical: 0,
    padding: SPACING.md,
  },
  statHeader: {
    flexDirection: 'row',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  statLabel: {
    marginLeft: 6,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
    fontSize: 10,
  },
  statValue: {
    fontSize: 28,
    lineHeight: 32,
  },
  statUnit: {
    fontSize: 14,
    fontWeight: 'normal',
  },
  learnCTA: {
    marginVertical: SPACING.xs,
  },
  ctaCard: {
    padding: SPACING.md,
  },
  ctaContent: {
    flexDirection: 'row',
    alignItems: 'center',
    justifyContent: 'space-between',
  },
  ctaTextContainer: {
    flex: 1,
    marginRight: SPACING.md,
  },
  ctaTitle: {
    fontSize: 16,
  },
  ctaDesc: {
    fontSize: 13,
    lineHeight: 18,
    marginTop: 2,
  },
});
