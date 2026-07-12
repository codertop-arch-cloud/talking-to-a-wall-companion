import React, { createContext, useContext, useState, useEffect } from 'react';
import { Reflection, AppMetrics } from '../types';
import { storage } from '../storage/asyncStorage';
import { REFLECTION_QUESTIONS } from '../constants/questions';

interface ReflectionsContextType {
  reflections: Reflection[];
  metrics: AppMetrics;
  loading: boolean;
  addReflection: (answers: { [qId: string]: number }, note?: string) => Promise<void>;
  clearAllData: () => Promise<void>;
  refreshReflections: () => Promise<void>;
}

const ReflectionsContext = createContext<ReflectionsContextType | undefined>(undefined);

export const ReflectionsProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const [reflections, setReflections] = useState<Reflection[]>([]);
  const [metrics, setMetrics] = useState<AppMetrics>({
    totalReflections: 0,
    reflectionStreak: 0,
    validationRatio: 0,
    challengeRatio: 0,
    recentTrends: [],
  });
  const [loading, setLoading] = useState(true);

  const calculateMetrics = (data: Reflection[]) => {
    const totalReflections = data.length;
    if (totalReflections === 0) {
      setMetrics({
        totalReflections: 0,
        reflectionStreak: 0,
        validationRatio: 0,
        challengeRatio: 0,
        recentTrends: ['No reflections recorded yet. Complete today\'s reflection to start tracking.'],
      });
      return;
    }

    // 1. Calculate Streak
    const streak = calculateStreak(data);

    // 2. Ratios
    // Validation questions: validation_1, validation_2
    // Challenge questions: challenge_1, challenge_2
    // A response is counted as "high" validation/challenge if score is 4 or 5
    let totalValidationAnswers = 0;
    let highValidationAnswers = 0;
    let totalChallengeAnswers = 0;
    let highChallengeAnswers = 0;
    let totalDeferenceScores = 0;
    let totalDeferenceCount = 0;
    let totalClosureScores = 0;
    let totalClosureCount = 0;

    data.forEach((ref) => {
      Object.entries(ref.answers).forEach(([qId, val]) => {
        const question = REFLECTION_QUESTIONS.find((q) => q.id === qId);
        if (!question) return;

        if (question.category === 'validation') {
          totalValidationAnswers++;
          if (val >= 4) highValidationAnswers++;
        } else if (question.category === 'challenge') {
          totalChallengeAnswers++;
          if (val >= 4) highChallengeAnswers++;
        } else if (question.category === 'deference') {
          totalDeferenceScores += val;
          totalDeferenceCount++;
        } else if (question.category === 'closure') {
          totalClosureScores += val;
          totalClosureCount++;
        }
      });
    });

    const validationRatio = totalValidationAnswers > 0 
      ? Math.round((highValidationAnswers / totalValidationAnswers) * 100) 
      : 0;

    const challengeRatio = totalChallengeAnswers > 0 
      ? Math.round((highChallengeAnswers / totalChallengeAnswers) * 100) 
      : 0;

    // 3. Trends
    const recentTrends: string[] = [];
    const avgDeference = totalDeferenceCount > 0 ? totalDeferenceScores / totalDeferenceCount : 0;
    const avgClosure = totalClosureCount > 0 ? totalClosureScores / totalClosureCount : 0;

    // Take the 3 most recent reflections to detect current trends
    const recentReflections = [...data].slice(-3);
    let recentValSum = 0;
    let recentValCount = 0;
    let recentChalSum = 0;
    let recentChalCount = 0;

    recentReflections.forEach(ref => {
      Object.entries(ref.answers).forEach(([qId, val]) => {
        const question = REFLECTION_QUESTIONS.find((q) => q.id === qId);
        if (!question) return;
        if (question.category === 'validation') {
          recentValSum += val;
          recentValCount++;
        } else if (question.category === 'challenge') {
          recentChalSum += val;
          recentChalCount++;
        }
      });
    });

    const recentValAvg = recentValCount > 0 ? recentValSum / recentValCount : 0;
    const recentChalAvg = recentChalCount > 0 ? recentChalSum / recentChalCount : 0;

    if (recentValAvg >= 4.0 && recentChalAvg <= 2.5) {
      recentTrends.push('Critical Drift: High validation combined with low challenge in recent chats. You are entering an agreement loop.');
    } else if (validationRatio > 70 && challengeRatio < 30) {
      recentTrends.push('Echo Chamber Alert: The AI is validating your assumptions without offering opposing viewpoints.');
    }

    if (avgDeference >= 3.5) {
      recentTrends.push('Deference Loop: You are relying on the AI to direct your actions rather than treating it as a conversational partner.');
    }

    if (avgClosure >= 3.5) {
      recentTrends.push('Certainty Trap: Chats are providing quick, clean answers to complex problems. Watch for simplified conclusions.');
    }

    if (recentTrends.length === 0) {
      recentTrends.push('Healthy Engagement: Your recent interactions show a balanced ratio of confirmation and critical challenge.');
    }

    setMetrics({
      totalReflections,
      reflectionStreak: streak,
      validationRatio,
      challengeRatio,
      recentTrends,
    });
  };

  const calculateStreak = (data: Reflection[]): number => {
    if (data.length === 0) return 0;

    // Get unique dates in local time, sorted from most recent to oldest
    const uniqueDates = Array.from(
      new Set(
        data.map((ref) => {
          const date = new Date(ref.createdAt);
          return date.toLocaleDateString();
        })
      )
    ).map(dStr => new Date(dStr)).sort((a, b) => b.getTime() - a.getTime());

    const todayStr = new Date().toLocaleDateString();
    const yesterdayStr = new Date(Date.now() - 86400000).toLocaleDateString();

    const mostRecentDate = uniqueDates[0];
    const mostRecentDateStr = mostRecentDate.toLocaleDateString();

    // If there is no reflection today or yesterday, streak is broken (0)
    if (mostRecentDateStr !== todayStr && mostRecentDateStr !== yesterdayStr) {
      return 0;
    }

    let currentStreak = 1;
    for (let i = 0; i < uniqueDates.length - 1; i++) {
      const current = uniqueDates[i];
      const next = uniqueDates[i + 1];
      
      const diffTime = current.getTime() - next.getTime();
      const diffDays = Math.round(diffTime / 86400000);

      if (diffDays === 1) {
        currentStreak++;
      } else if (diffDays > 1) {
        break; // Streak broken
      }
      // If diffDays is 0 (same day, though we filtered unique), just ignore
    }

    return currentStreak;
  };

  const refreshReflections = async () => {
    setLoading(true);
    const data = await storage.getReflections();
    setReflections(data);
    calculateMetrics(data);
    setLoading(false);
  };

  useEffect(() => {
    refreshReflections();
  }, []);

  const addReflection = async (answers: { [qId: string]: number }, note?: string) => {
    const newRef: Reflection = {
      id: `reflection_${Date.now()}`,
      createdAt: new Date().toISOString(),
      answers,
      note,
    };
    const updated = await storage.addReflection(newRef);
    setReflections(updated);
    calculateMetrics(updated);
  };

  const clearAllData = async () => {
    await storage.clearReflections();
    setReflections([]);
    setMetrics({
      totalReflections: 0,
      reflectionStreak: 0,
      validationRatio: 0,
      challengeRatio: 0,
      recentTrends: ['Data cleared. Start reflecting to build insights.'],
    });
  };

  return (
    <ReflectionsContext.Provider 
      value={{ reflections, metrics, loading, addReflection, clearAllData, refreshReflections }}
    >
      {children}
    </ReflectionsContext.Provider>
  );
};

export const useReflections = () => {
  const context = useContext(ReflectionsContext);
  if (!context) {
    throw new Error('useReflections must be used within a ReflectionsProvider');
  }
  return context;
};
