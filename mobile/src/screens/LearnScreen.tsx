import React, { useState } from 'react';
import { StyleSheet, ScrollView, View, TouchableOpacity, Modal } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../hooks/useTheme';
import { Title, Heading, Body, Subtext } from '../components/Typography';
import { FrostedCard } from '../components/FrostedCard';
import { Button } from '../components/Button';
import { COGNITIVE_BIASES, REFLECTION_ARTICLES } from '../constants/biases';
import { SPACING, BORDER_RADIUS } from '../constants/theme';
import { Feather } from '@expo/vector-icons';
import { Article, Bias } from '../types';

export const LearnScreen: React.FC = () => {
  const { theme } = useTheme();
  const [activeTab, setActiveTab] = useState<'biases' | 'articles'>('biases');
  const [selectedArticle, setSelectedArticle] = useState<Article | null>(null);
  const [selectedBias, setSelectedBias] = useState<Bias | null>(null);

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]} edges={['top']}>
      {/* Header */}
      <View style={styles.header}>
        <Title style={styles.title}>Learn</Title>
      </View>

      {/* Tabs */}
      <View style={[styles.tabBar, { borderBottomColor: theme.colors.border }]}>
        <TouchableOpacity 
          activeOpacity={0.8}
          onPress={() => setActiveTab('biases')}
          style={[styles.tabItem, activeTab === 'biases' && { borderBottomColor: theme.colors.primary }]}
        >
          <Heading level={3} weight={activeTab === 'biases' ? 'semibold' : 'medium'} style={activeTab === 'biases' ? undefined : { color: theme.colors.textMuted }}>
            Cognitive Biases
          </Heading>
        </TouchableOpacity>
        <TouchableOpacity 
          activeOpacity={0.8}
          onPress={() => setActiveTab('articles')}
          style={[styles.tabItem, activeTab === 'articles' && { borderBottomColor: theme.colors.primary }]}
        >
          <Heading level={3} weight={activeTab === 'articles' ? 'semibold' : 'medium'} style={activeTab === 'articles' ? undefined : { color: theme.colors.textMuted }}>
            Articles
          </Heading>
        </TouchableOpacity>
      </View>

      <ScrollView contentContainerStyle={styles.scrollContent} showsVerticalScrollIndicator={false}>
        {activeTab === 'biases' ? (
          // Biases List
          <View style={styles.listContainer}>
            <Subtext style={styles.tabIntro}>
              Understanding these five psychological concepts will help you notice how chatbot conversations subtly alter your decision-making.
            </Subtext>
            {COGNITIVE_BIASES.map((bias) => (
              <TouchableOpacity 
                key={bias.id}
                activeOpacity={0.9}
                onPress={() => setSelectedBias(bias)}
              >
                <FrostedCard style={styles.biasCard}>
                  <View style={styles.biasHeader}>
                    <Heading level={3} weight="semibold" style={styles.biasName}>
                      {bias.name}
                    </Heading>
                    <Feather name="arrow-right-circle" size={18} color={theme.colors.primary} />
                  </View>
                  <Body numberOfLines={2} style={styles.biasDef}>
                    {bias.definition}
                  </Body>
                </FrostedCard>
              </TouchableOpacity>
            ))}
          </View>
        ) : (
          // Articles List
          <View style={styles.listContainer}>
            {REFLECTION_ARTICLES.map((article) => (
              <TouchableOpacity 
                key={article.id}
                activeOpacity={0.9}
                onPress={() => setSelectedArticle(article)}
              >
                <FrostedCard style={styles.articleCard}>
                  <View style={styles.articleHeader}>
                    <Heading level={3} weight="semibold" style={styles.articleTitle}>
                      {article.title}
                    </Heading>
                    <Subtext style={[styles.readTime, { color: theme.colors.primary }]}>
                      {article.readTime}
                    </Subtext>
                  </View>
                  <Body style={styles.articleSummary}>{article.summary}</Body>
                  <Subtext style={styles.readMoreText}>Read Article</Subtext>
                </FrostedCard>
              </TouchableOpacity>
            ))}
          </View>
        )}
      </ScrollView>

      {/* Bias Detail Modal */}
      <Modal
        visible={selectedBias !== null}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setSelectedBias(null)}
      >
        {selectedBias && (
          <SafeAreaView style={[styles.modalContainer, { backgroundColor: theme.colors.background }]}>
            <View style={styles.modalHeader}>
              <Heading level={3} weight="semibold" style={styles.modalTitleText}>
                Bias Profile
              </Heading>
              <TouchableOpacity 
                onPress={() => setSelectedBias(null)}
                style={[styles.closeBtn, { backgroundColor: theme.colors.border }]}
              >
                <Feather name="x" size={18} color={theme.colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.modalScroll} showsVerticalScrollIndicator={false}>
              <Title style={styles.modalMainTitle}>{selectedBias.name}</Title>
              
              <Heading level={3} weight="semibold" style={styles.sectionHeader}>
                Definition
              </Heading>
              <Body style={styles.modalBodyText}>
                {selectedBias.definition}
              </Body>

              <Heading level={3} weight="semibold" style={[styles.sectionHeader, { color: theme.colors.warn }]}>
                The AI Amplification
              </Heading>
              <Body style={styles.modalBodyText}>
                {selectedBias.aiImpact}
              </Body>

              <Heading level={3} weight="semibold" style={styles.sectionHeader}>
                Everyday Example
              </Heading>
              <Body style={[styles.modalBodyText, { fontStyle: 'italic' }]}>
                "{selectedBias.example}"
              </Body>

              <Heading level={3} weight="semibold" style={[styles.sectionHeader, { color: theme.colors.accent }]}>
                Coping Strategy
              </Heading>
              <Body style={styles.modalBodyText}>
                {selectedBias.copingStrategy}
              </Body>
            </ScrollView>
          </SafeAreaView>
        )}
      </Modal>

      {/* Article Detail Modal */}
      <Modal
        visible={selectedArticle !== null}
        animationType="slide"
        presentationStyle="pageSheet"
        onRequestClose={() => setSelectedArticle(null)}
      >
        {selectedArticle && (
          <SafeAreaView style={[styles.modalContainer, { backgroundColor: theme.colors.background }]}>
            <View style={styles.modalHeader}>
              <Heading level={3} weight="semibold" style={styles.modalTitleText}>
                Perspective
              </Heading>
              <TouchableOpacity 
                onPress={() => setSelectedArticle(null)}
                style={[styles.closeBtn, { backgroundColor: theme.colors.border }]}
              >
                <Feather name="x" size={18} color={theme.colors.text} />
              </TouchableOpacity>
            </View>

            <ScrollView contentContainerStyle={styles.modalScroll} showsVerticalScrollIndicator={false}>
              <Subtext style={[styles.articleMeta, { color: theme.colors.primary }]}>
                {selectedArticle.readTime}
              </Subtext>
              <Title style={styles.modalMainTitle}>{selectedArticle.title}</Title>
              
              <Body style={styles.articleMainSummary}>
                {selectedArticle.summary}
              </Body>

              <View style={[styles.divider, { backgroundColor: theme.colors.border }]} />

              <Body style={styles.articleContent}>
                {selectedArticle.content}
              </Body>
            </ScrollView>
          </SafeAreaView>
        )}
      </Modal>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  header: {
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.sm,
    paddingBottom: SPACING.xs,
  },
  title: {
    fontSize: 28,
  },
  tabBar: {
    flexDirection: 'row',
    paddingHorizontal: SPACING.md,
    borderBottomWidth: 1,
  },
  tabItem: {
    paddingVertical: SPACING.sm,
    marginRight: SPACING.lg,
    borderBottomWidth: 2,
    borderBottomColor: 'transparent',
  },
  scrollContent: {
    paddingHorizontal: SPACING.md,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xl,
  },
  tabIntro: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: SPACING.md,
    paddingHorizontal: SPACING.xs,
  },
  listContainer: {
    paddingBottom: SPACING.md,
  },
  biasCard: {
    padding: SPACING.md,
    marginVertical: SPACING.xs,
  },
  biasHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'center',
    marginBottom: 4,
  },
  biasName: {
    fontSize: 16,
  },
  biasDef: {
    fontSize: 13,
    lineHeight: 18,
  },
  articleCard: {
    padding: SPACING.md,
    marginVertical: SPACING.xs,
  },
  articleHeader: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-start',
    marginBottom: SPACING.xs,
  },
  articleTitle: {
    fontSize: 16,
    flex: 1,
    marginRight: SPACING.md,
  },
  readTime: {
    fontSize: 11,
    textTransform: 'uppercase',
  },
  articleSummary: {
    fontSize: 13,
    lineHeight: 18,
    marginBottom: SPACING.sm,
  },
  readMoreText: {
    fontSize: 12,
    fontWeight: '600',
    textTransform: 'uppercase',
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
  modalScroll: {
    paddingHorizontal: SPACING.lg,
    paddingTop: SPACING.md,
    paddingBottom: SPACING.xxl,
  },
  modalMainTitle: {
    fontSize: 28,
    lineHeight: 34,
    marginBottom: SPACING.md,
  },
  sectionHeader: {
    fontSize: 16,
    marginTop: SPACING.lg,
    marginBottom: SPACING.xs,
    textTransform: 'uppercase',
    letterSpacing: 0.8,
  },
  modalBodyText: {
    fontSize: 15,
    lineHeight: 22,
  },
  articleMeta: {
    fontSize: 11,
    textTransform: 'uppercase',
    marginBottom: 6,
  },
  articleMainSummary: {
    fontSize: 16,
    lineHeight: 22,
    fontStyle: 'italic',
    marginBottom: SPACING.md,
  },
  divider: {
    height: 1,
    marginVertical: SPACING.md,
  },
  articleContent: {
    fontSize: 15,
    lineHeight: 24,
  },
});
