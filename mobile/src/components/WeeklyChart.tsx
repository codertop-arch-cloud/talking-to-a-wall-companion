import React from 'react';
import { View, StyleSheet } from 'react-native';
import { useTheme } from '../hooks/useTheme';
import { Body, Subtext } from './Typography';
import { Reflection } from '../types';
import { SPACING, BORDER_RADIUS } from '../constants/theme';
import { REFLECTION_QUESTIONS } from '../constants/questions';

interface WeeklyChartProps {
  reflections: Reflection[];
}

export const WeeklyChart: React.FC<WeeklyChartProps> = ({ reflections }) => {
  const { theme } = useTheme();

  // Get the last 7 days (including today), ordered from Mon to Sun or chronologically
  // Let's do chronologically: 6 days ago -> today
  const last7Days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date();
    d.setDate(d.getDate() - (6 - i));
    return d;
  });

  const getDayData = (date: Date) => {
    const dateStr = date.toLocaleDateString();
    
    // Find reflections on this day
    const dayReflections = reflections.filter((ref) => {
      const refDate = new Date(ref.createdAt);
      return refDate.toLocaleDateString() === dateStr;
    });

    if (dayReflections.length === 0) {
      return { completed: false, validationVal: 0, challengeVal: 0 };
    }

    // Calculate average validation and challenge scores for this day
    let validationSum = 0;
    let validationCount = 0;
    let challengeSum = 0;
    let challengeCount = 0;

    dayReflections.forEach((ref) => {
      Object.entries(ref.answers).forEach(([qId, val]) => {
        const question = REFLECTION_QUESTIONS.find((q) => q.id === qId);
        if (!question) return;

        if (question.category === 'validation') {
          validationSum += val;
          validationCount++;
        } else if (question.category === 'challenge') {
          challengeSum += val;
          challengeCount++;
        }
      });
    });

    // Normalize out of 5 to a height ratio
    const validationVal = validationCount > 0 ? (validationSum / validationCount) : 0;
    const challengeVal = challengeCount > 0 ? (challengeSum / challengeCount) : 0;

    return {
      completed: true,
      validationVal,
      challengeVal,
    };
  };

  const getDayLabel = (date: Date) => {
    const days = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
    // Return single letter for simplicity
    return days[date.getDay()][0];
  };

  const isToday = (date: Date) => {
    return date.toLocaleDateString() === new Date().toLocaleDateString();
  };

  return (
    <View style={styles.container}>
      <View style={styles.chartArea}>
        {last7Days.map((date, idx) => {
          const { completed, validationVal, challengeVal } = getDayData(date);
          const dayName = getDayLabel(date);
          const currentDay = isToday(date);

          // Heights mapping (max height of bar is 100dp)
          const totalVal = validationVal + challengeVal;
          // Scale to max height of 100dp (max possible sum is 5 + 5 = 10)
          const valHeight = totalVal > 0 ? (validationVal / 10) * 100 : 0;
          const chalHeight = totalVal > 0 ? (challengeVal / 10) * 100 : 0;
          const uncompletedHeight = 15; // default dot indicator height

          return (
            <View key={idx} style={styles.barColumn}>
              {/* Bar track container */}
              <View style={styles.barTrack}>
                {completed ? (
                  <View style={styles.barPill}>
                    {/* Validation part (Indigo/Primary) */}
                    {valHeight > 0 && (
                      <View 
                        style={[
                          styles.barSegment, 
                          { 
                            height: valHeight, 
                            backgroundColor: theme.colors.primary 
                          }
                        ]} 
                      />
                    )}
                    {/* Challenge part (Emerald/Accent) */}
                    {chalHeight > 0 && (
                      <View 
                        style={[
                          styles.barSegment, 
                          { 
                            height: chalHeight, 
                            backgroundColor: theme.colors.accent 
                          }
                        ]} 
                      />
                    )}
                  </View>
                ) : (
                  <View 
                    style={[
                      styles.uncompletedDot, 
                      { 
                        height: uncompletedHeight,
                        borderColor: theme.colors.border,
                        backgroundColor: theme.dark ? 'rgba(255,255,255,0.02)' : 'rgba(0,0,0,0.02)'
                      }
                    ]} 
                  />
                )}
              </View>

              {/* Day Label */}
              <Subtext 
                weight={currentDay ? 'bold' : 'regular'}
                color={currentDay ? theme.colors.primary : theme.colors.textMuted}
                style={styles.dayLabel}
              >
                {dayName}
              </Subtext>
            </View>
          );
        })}
      </View>

      {/* Legend */}
      <View style={styles.legendContainer}>
        <View style={styles.legendItem}>
          <View style={[styles.legendColor, { backgroundColor: theme.colors.primary }]} />
          <Subtext style={styles.legendText}>Validation</Subtext>
        </View>
        <View style={styles.legendItem}>
          <View style={[styles.legendColor, { backgroundColor: theme.colors.accent }]} />
          <Subtext style={styles.legendText}>Challenge</Subtext>
        </View>
      </View>
    </View>
  );
};

const styles = StyleSheet.create({
  container: {
    paddingVertical: SPACING.sm,
    width: '100%',
  },
  chartArea: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    height: 140,
    marginBottom: SPACING.md,
    paddingHorizontal: SPACING.xs,
  },
  barColumn: {
    alignItems: 'center',
    flex: 1,
  },
  barTrack: {
    height: 100,
    width: 14,
    justifyContent: 'flex-end',
    alignItems: 'center',
    marginBottom: SPACING.sm,
  },
  barPill: {
    width: '100%',
    borderRadius: BORDER_RADIUS.sm,
    overflow: 'hidden',
    backgroundColor: 'transparent',
    flexDirection: 'column-reverse', // Stacks from bottom up
  },
  barSegment: {
    width: '100%',
  },
  uncompletedDot: {
    width: 10,
    borderRadius: BORDER_RADIUS.round,
    borderWidth: 1,
    borderStyle: 'dashed',
  },
  dayLabel: {
    fontSize: 12,
  },
  legendContainer: {
    flexDirection: 'row',
    justifyContent: 'center',
    marginTop: SPACING.xs,
  },
  legendItem: {
    flexDirection: 'row',
    alignItems: 'center',
    marginHorizontal: SPACING.md,
  },
  legendColor: {
    width: 10,
    height: 10,
    borderRadius: BORDER_RADIUS.sm,
    marginRight: 6,
  },
  legendText: {
    fontSize: 12,
  },
});
