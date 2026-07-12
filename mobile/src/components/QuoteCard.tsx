import React, { useEffect, useState } from 'react';
import { StyleSheet, View, ActivityIndicator } from 'react-native';
import { FrostedCard } from './FrostedCard';
import { Body, Subtext, Heading } from './Typography';
import { quoteService } from '../services/quoteService';
import { useTheme } from '../hooks/useTheme';
import { SPACING } from '../constants/theme';

export const QuoteCard: React.FC = () => {
  const { theme } = useTheme();
  const [loading, setLoading] = useState(true);
  const [quoteData, setQuoteData] = useState<{ quote: string; author: string } | null>(null);

  useEffect(() => {
    const fetchQuote = async () => {
      try {
        const data = await quoteService.getDailyQuote();
        setQuoteData(data);
      } catch (err) {
        console.error(err);
      } finally {
        setLoading(false);
      }
    };
    fetchQuote();
  }, []);

  if (loading) {
    return (
      <FrostedCard style={styles.loadingContainer}>
        <ActivityIndicator color={theme.colors.primary} size="small" />
        <Subtext style={styles.loadingText}>Fetching today's reflection quote...</Subtext>
      </FrostedCard>
    );
  }

  if (!quoteData) return null;

  return (
    <FrostedCard style={styles.card}>
      <View style={styles.quoteMarkContainer}>
        <Heading level={1} color={theme.colors.primaryMuted} style={styles.quoteMark}>
          “
        </Heading>
      </View>
      <Heading level={3} weight="medium" style={styles.quoteText}>
        {quoteData.quote}
      </Heading>
      <Body style={[styles.authorText, { color: theme.colors.textMuted }]}>
        — {quoteData.author}
      </Body>
      <View style={[styles.divider, { backgroundColor: theme.colors.border }]} />
      <Subtext style={styles.hintText}>
        Take a breath. Reflect on how your digital chats have shaped your perspective today.
      </Subtext>
    </FrostedCard>
  );
};

const styles = StyleSheet.create({
  card: {
    padding: SPACING.lg,
    alignItems: 'center',
    position: 'relative',
    overflow: 'hidden',
  },
  loadingContainer: {
    height: 120,
    justifyContent: 'center',
    alignItems: 'center',
  },
  loadingText: {
    marginTop: SPACING.sm,
  },
  quoteMarkContainer: {
    marginBottom: -SPACING.xs,
  },
  quoteMark: {
    fontSize: 54,
    lineHeight: 54,
    height: 35,
    fontFamily: 'Georgia',
    textAlign: 'center',
  },
  quoteText: {
    textAlign: 'center',
    fontStyle: 'italic',
    lineHeight: 26,
    paddingHorizontal: SPACING.xs,
    marginBottom: SPACING.sm,
  },
  authorText: {
    fontSize: 14,
    fontStyle: 'normal',
    marginBottom: SPACING.md,
  },
  divider: {
    height: 1,
    width: '40%',
    marginBottom: SPACING.md,
  },
  hintText: {
    textAlign: 'center',
    fontSize: 13,
    lineHeight: 18,
    fontStyle: 'italic',
  },
});
