import React, { useState } from 'react';
import { StyleSheet, View, TextInput, ScrollView, Dimensions, KeyboardAvoidingView, Platform } from 'react-native';
import { SafeAreaView } from 'react-native-safe-area-context';
import { useTheme } from '../hooks/useTheme';
import { useReflections } from '../hooks/useReflections';
import { Title, Heading, Body, Subtext } from '../components/Typography';
import { FrostedCard } from '../components/FrostedCard';
import { Button } from '../components/Button';
import { REFLECTION_QUESTIONS } from '../constants/questions';
import { SPACING, BORDER_RADIUS } from '../constants/theme';
import { Feather } from '@expo/vector-icons';
import { useNavigation } from '@react-navigation/native';
import { BottomTabNavigationProp } from '@react-navigation/bottom-tabs';

type TabParamList = {
  Home: undefined;
  Reflection: undefined;
  Insights: undefined;
  Learn: undefined;
  Settings: undefined;
};

const OPTIONS = [
  { label: 'Strongly Disagree', value: 1 },
  { label: 'Disagree', value: 2 },
  { label: 'Neutral', value: 3 },
  { label: 'Agree', value: 4 },
  { label: 'Strongly Agree', value: 5 },
];

export const ReflectionScreen: React.FC = () => {
  const { theme } = useTheme();
  const { addReflection } = useReflections();
  const navigation = useNavigation<BottomTabNavigationProp<TabParamList>>();

  const [currentStep, setCurrentStep] = useState(0); // 0 to questions.length - 1, and questions.length is note entry
  const [answers, setAnswers] = useState<{ [qId: string]: number }>({});
  const [note, setNote] = useState('');
  const [submitting, setSubmitting] = useState(false);

  const totalQuestions = REFLECTION_QUESTIONS.length;
  const isOnNoteStep = currentStep === totalQuestions;

  const handleSelectOption = (value: number) => {
    const currentQuestion = REFLECTION_QUESTIONS[currentStep];
    setAnswers((prev) => ({
      ...prev,
      [currentQuestion.id]: value,
    }));
    
    // Automatically advance to the next question after a brief delay
    setTimeout(() => {
      setCurrentStep((prev) => Math.min(prev + 1, totalQuestions));
    }, 200);
  };

  const handleBack = () => {
    setCurrentStep((prev) => Math.max(prev - 1, 0));
  };

  const handleNext = () => {
    if (isOnNoteStep) return;
    // Ensure current question is answered before advancing manually
    const currentQuestion = REFLECTION_QUESTIONS[currentStep];
    if (answers[currentQuestion.id] === undefined) return;
    setCurrentStep((prev) => Math.min(prev + 1, totalQuestions));
  };

  const handleSubmit = async () => {
    setSubmitting(true);
    try {
      await addReflection(answers, note);
      // Reset state
      setAnswers({});
      setNote('');
      setCurrentStep(0);
      // Navigate to Insights
      navigation.navigate('Insights');
    } catch (e) {
      console.error('Failed to submit reflection', e);
    } finally {
      setSubmitting(false);
    }
  };

  const renderProgressBar = () => {
    const progress = (currentStep / (totalQuestions + 1)) * 100;
    return (
      <View style={styles.progressContainer}>
        <View style={[styles.progressTrack, { backgroundColor: theme.colors.border }]}>
          <View style={[styles.progressBar, { width: `${progress}%`, backgroundColor: theme.colors.primary }]} />
        </View>
        <Subtext style={styles.progressText}>
          {isOnNoteStep ? 'Final Thoughts' : `Question ${currentStep + 1} of ${totalQuestions}`}
        </Subtext>
      </View>
    );
  };

  const currentQuestion = REFLECTION_QUESTIONS[currentStep];
  const isCurrentQuestionAnswered = currentQuestion ? answers[currentQuestion.id] !== undefined : false;

  return (
    <SafeAreaView style={[styles.container, { backgroundColor: theme.colors.background }]} edges={['top']}>
      <KeyboardAvoidingView 
        behavior={Platform.OS === 'ios' ? 'padding' : 'height'} 
        style={styles.keyboardView}
      >
        <View style={styles.header}>
          <Title style={styles.title}>Reflect</Title>
        </View>

        {renderProgressBar()}

        <ScrollView contentContainerStyle={styles.scrollContent} keyboardShouldPersistTaps="handled">
          {!isOnNoteStep ? (
            // Question Step
            <View style={styles.stepContainer}>
              <FrostedCard style={styles.questionCard}>
                <Subtext weight="semibold" style={[styles.categoryTag, { color: theme.colors.primary }]}>
                  {currentQuestion.category.toUpperCase()}
                </Subtext>
                <Heading level={2} style={styles.questionText}>
                  {currentQuestion.text}
                </Heading>
              </FrostedCard>

              {/* Options List */}
              <View style={styles.optionsContainer}>
                {OPTIONS.map((opt) => {
                  const isSelected = answers[currentQuestion.id] === opt.value;
                  return (
                    <Button
                      key={opt.value}
                      title={opt.label}
                      variant={isSelected ? 'primary' : 'ghost'}
                      onPress={() => handleSelectOption(opt.value)}
                      style={[
                        styles.optionBtn,
                        !isSelected && { borderColor: theme.colors.border }
                      ]}
                      textStyle={!isSelected ? { color: theme.colors.textSecondary } : undefined}
                    />
                  );
                })}
              </View>
            </View>
          ) : (
            // Notes Step
            <View style={styles.stepContainer}>
              <FrostedCard style={styles.noteCard}>
                <Heading level={2} style={styles.noteTitle}>
                  Any additional thoughts?
                </Heading>
                <Body style={styles.noteSubtitle}>
                  Write down any specific details about the conversation, how it made you feel, or what actions you plan to take.
                </Body>
                
                <TextInput
                  placeholder="Type your reflection note here..."
                  placeholderTextColor={theme.colors.textMuted}
                  value={note}
                  onChangeText={setNote}
                  multiline
                  numberOfLines={6}
                  style={[
                    styles.noteInput,
                    { 
                      borderColor: theme.colors.border, 
                      color: theme.colors.text,
                      backgroundColor: theme.dark ? 'rgba(255,255,255,0.01)' : 'rgba(0,0,0,0.01)'
                    }
                  ]}
                />
              </FrostedCard>

              <Button
                title="Save & Submit Reflection"
                onPress={handleSubmit}
                loading={submitting}
                style={styles.submitBtn}
              />
            </View>
          )}
        </ScrollView>

        {/* Navigation Buttons footer */}
        <View style={[styles.footer, { borderTopColor: theme.colors.border }]}>
          <Button
            title="Back"
            variant="ghost"
            disabled={currentStep === 0}
            onPress={handleBack}
            style={styles.footerBtn}
          />
          {!isOnNoteStep && (
            <Button
              title="Next"
              variant="secondary"
              disabled={!isCurrentQuestionAnswered}
              onPress={handleNext}
              style={styles.footerBtn}
            />
          )}
        </View>
      </KeyboardAvoidingView>
    </SafeAreaView>
  );
};

const styles = StyleSheet.create({
  container: {
    flex: 1,
  },
  keyboardView: {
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
  progressContainer: {
    paddingHorizontal: SPACING.md,
    marginVertical: SPACING.sm,
  },
  progressTrack: {
    height: 4,
    width: '100%',
    borderRadius: BORDER_RADIUS.sm,
    overflow: 'hidden',
    marginBottom: 6,
  },
  progressBar: {
    height: '100%',
    borderRadius: BORDER_RADIUS.sm,
  },
  progressText: {
    fontSize: 12,
    textAlign: 'right',
  },
  scrollContent: {
    paddingHorizontal: SPACING.md,
    paddingBottom: SPACING.xl,
  },
  stepContainer: {
    marginTop: SPACING.sm,
  },
  questionCard: {
    padding: SPACING.lg,
    marginBottom: SPACING.md,
    minHeight: 140,
    justifyContent: 'center',
  },
  categoryTag: {
    fontSize: 10,
    letterSpacing: 1.2,
    marginBottom: SPACING.sm,
  },
  questionText: {
    fontSize: 18,
    lineHeight: 26,
  },
  optionsContainer: {
    marginBottom: SPACING.lg,
  },
  optionBtn: {
    marginVertical: SPACING.xs,
    height: 48,
  },
  noteCard: {
    padding: SPACING.lg,
    marginBottom: SPACING.md,
  },
  noteTitle: {
    fontSize: 20,
    marginBottom: SPACING.xs,
  },
  noteSubtitle: {
    fontSize: 14,
    lineHeight: 20,
    marginBottom: SPACING.md,
  },
  noteInput: {
    borderWidth: 1,
    borderRadius: BORDER_RADIUS.md,
    padding: SPACING.md,
    fontSize: 15,
    lineHeight: 22,
    height: 140,
    textAlignVertical: 'top',
  },
  submitBtn: {
    marginTop: SPACING.sm,
  },
  footer: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    paddingHorizontal: SPACING.md,
    paddingVertical: SPACING.sm,
    borderTopWidth: 1,
  },
  footerBtn: {
    flex: 1,
    marginHorizontal: SPACING.xs,
    height: 44,
  },
});
