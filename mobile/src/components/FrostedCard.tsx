import React from 'react';
import { View, ViewProps, StyleSheet } from 'react-native';
import { useTheme } from '../hooks/useTheme';
import { BORDER_RADIUS, SPACING } from '../constants/theme';

interface FrostedCardProps extends ViewProps {
  children: React.ReactNode;
}

export const FrostedCard: React.FC<FrostedCardProps> = ({ children, style, ...props }) => {
  const { theme } = useTheme();

  return (
    <View 
      style={[
        styles.card, 
        { 
          backgroundColor: theme.colors.card, 
          borderColor: theme.colors.border,
          shadowColor: theme.colors.cardShadow,
        }, 
        style
      ]} 
      {...props}
    >
      {children}
    </View>
  );
};

const styles = StyleSheet.create({
  card: {
    borderRadius: BORDER_RADIUS.lg,
    borderWidth: 1,
    padding: SPACING.md,
    marginVertical: SPACING.sm,
    shadowOffset: { width: 0, height: 4 },
    shadowOpacity: 1,
    shadowRadius: 12,
    elevation: 2, // Android shadow support
  },
});
