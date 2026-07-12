import React, { useCallback } from 'react';
import { StyleSheet, ScrollView, View } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../hooks/useTheme';
import { useReflections } from '../hooks/useReflections';
import { Title, Heading, Body, Subtext } from '../components/Typography';
import { FrostedCard } from '../components/FrostedCard';
import { WeeklyChart } from '../components/WeeklyChart';
import { SPACING, BORDER_RADIUS } from '../constants/theme';
import { Feather } from '@expo/vector-icons';
import { useFocusEffect } from '@react-navigation/native';

export const InsightsScreen: React.FC = () => {
  const { theme } = useTheme();
  const { reflections, metrics, refreshReflections } = useReflections();

  useFocusEffect(
    useCallback(() => {
      refreshReflections();
    }, [])
  );

  // Filter notes that are not empty
  const reflectionNotes = [...reflections]
    .filter((ref) => ref.note && ref.note.trim() !== '')
    .sort((a, b) => new Date(b.createdAt).getTime() - new Date(a.createdAt).getTime());

  // Determine trend severity and colors
  const getTrendStyle = (trend: string) => {
    if (trend.startsWith('Critical') || trend.includes('Alert')) {
      return {
        bg: theme.colors.warnMuted,
        border: theme.colors.warn,
        icon: 'alert-triangle' as const,
        iconColor: theme.colors.warn,
      };
    }
    if (trend.includes('Deference') || trend.includes('Certainty')) {
      return {
        bg: theme.colors.primaryMuted,
        border: theme.colors.primary,
        icon: 'info' as const,
        iconColor: theme.colors.primary,
      };
    }
    return {
      bg: theme.colors.accentMuted,
      border: theme.colors.accent,
      icon: 'check-circle' as const,
      iconColor: theme.colors.accent,
    };
  };

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]} edges={['top']}>
      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {/* Header */}
        <View style={styles.header}>
          <Title style={styles.title}>Insights</Title>
        </View>

        {/* Weekly Chart Section */}
        <FrostedCard style={styles.sectionCard}>
          <Heading level={3} weight="semibold" style={styles.sectionTitle}>
            Weekly Reflection History
          </Heading>
          <Subtext style={styles.sectionSub}>
            Daily balance of conversational Validation and Challenge.
          </Subtext>
          <WeeklyChart reflections={reflections} />
        </FrostedCard>

        {/* Metrics Grid */}
        <View style={styles.metricsRow}>
          <FrostedCard style={styles.metricCell}>
            <Heading level={1} color={theme.colors.primary} style={styles.metricVal}>
              {metrics.validationRatio}%
            </Heading>
            <Heading level={3} weight="medium" style={styles.metricLabel}>
              Validation Ratio
            </Heading>
            <Subtext style={styles.metricDesc}>
              Chatbot agreement rate without critical feedback.
            </Subtext>
          </FrostedCard>

          <FrostedCard style={styles.metricCell}>
            <Heading level={1} color={theme.colors.accent} style={styles.metricVal}>
              {metrics.challengeRatio}%
            </Heading>
            <Heading level={3} weight="medium" style={styles.metricLabel}>
              Challenge Ratio
            </Heading>
            <Subtext style={styles.metricDesc}>
              Frequency of chats introducing opposing insights.
            </Subtext>
          </FrostedCard>
        </View>

        {/* Conversation Trends / Drift Warnings */}
        <Heading level={3} weight="semibold" style={styles.listHeader}>
          Active Trends & Warnings
        </Heading>
        {metrics.recentTrends.map((trend, idx) => {
          const styleConfig = getTrendStyle(trend);
          return (
            <View 
              key={idx} 
              style={[
                styles.trendAlert, 
                { 
                  backgroundColor: styleConfig.bg, 
                  borderColor: styleConfig.border 
                }
              ]}
            >
              <Feather 
                name={styleConfig.icon} 
                size={20} 
                color={styleConfig.iconColor} 
                style={styles.trendIcon} 
              />
              <Body style={styles.trendText}>
                {trend}
              </Body>
            </View>
          );
        })}

        {/* Reflection Notes History */}
        <Heading level={3} weight="semibold" style={styles.listHeader}>
          Recent Notes
        </Heading>
        {reflectionNotes.length > 0 ? (
          reflectionNotes.map((ref) => (
            <FrostedCard key={ref.id} style={styles.noteCard}>
              <View style={styles.noteHeader}>
                <Subtext weight="semibold">
                  {new Date(ref.createdAt).toLocaleDateString('en-US', {
                    month: 'short',
                    day: 'numeric',
                    hour: '2-digit',
                    minute: '2-digit',
                  })}
                </Subtext>
                <View style={styles.noteRatingRow}>
                  <Subtext style={styles.ratingBadge}>
                    Val: {Math.round(
                      ((ref.answers.validation_1 + ref.answers.validation_2) / 10) * 100
                    )}%
                  </Subtext>
                  <View style={styles.ratingSpacer} />
                  <Subtext style={styles.ratingBadge}>
                    Chal: {Math.round(
                      ((ref.answers.challenge_1 + ref.answers.challenge_2) / 10) * 100
                    )}%
                  </Subtext>
                </View>
              </View>
              <Body style={styles.noteText}>{ref.note}</Body>
            </FrostedCard>
          ))
        ) : (
          <FrostedCard style={styles.emptyNotesCard}>
            <Subtext style={styles.emptyNotesText}>
              Notes you type at the end of reflections will appear here.
            </Subtext>
          </FrostedCard>
        )}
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
  title: {
    fontSize: 28,
  },
  sectionCard: {
    padding: SPACING.md,
    marginBottom: SPACING.md,
  },
  sectionTitle: {
    fontSize: 18,
    marginBottom: 2,
  },
  sectionSub: {
    fontSize: 13,
    marginBottom: SPACING.md,
  },
  metricsRow: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    marginBottom: SPACING.sm,
  },
  metricCell: {
    flex: 1,
    marginHorizontal: SPACING.xs,
    marginVertical: 0,
    padding: SPACING.md,
  },
  metricVal: {
    fontSize: 32,
    lineHeight: 38,
    marginBottom: 2,
  },
  metricLabel: {
    fontSize: 14,
    marginBottom: 4,
  },
  metricDesc: {
    fontSize: 11,
    lineHeight: 15,
  },
  listHeader: {
    fontSize: 18,
    marginTop: SPACING.lg,
    marginBottom: SPACING.sm,
  },
  trendAlert: {
    flexDirection: 'row',
    padding: SPACING.md,
    borderRadius: BORDER_RADIUS.md,
    borderWidth: 1,
    marginBottom: SPACING.sm,
    alignItems: 'flex-start',
  },
  trendIcon: {
    marginRight: SPACING.md,
    marginTop: 2,
  },
  trendText: {
    flex: 1,
    fontSize: 13,
    lineHeight: 18,
  },
  noteCard: {
    padding: SPACING.md,
    marginVertical: SPACING.xs,
  },
  noteHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: SPACING.sm,
    borderBottomWidth: 1,
    borderBottomColor: 'rgba(0, 0, 0, 0.03)',
    paddingBottom: 4,
  },
  noteRatingRow: {
    flexDirection: 'row',
  },
  ratingBadge: {
    fontSize: 10,
    textTransform: 'uppercase',
  },
  ratingSpacer: {
    width: 8,
  },
  noteText: {
    fontSize: 14,
    lineHeight: 20,
  },
  emptyNotesCard: {
    padding: SPACING.lg,
    alignItems: 'center',
  },
  emptyNotesText: {
    textAlign: 'center',
    fontSize: 13,
  },
});
