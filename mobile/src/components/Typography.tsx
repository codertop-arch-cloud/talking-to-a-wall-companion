import React from 'react';
import { Text, TextProps, StyleSheet } from 'react-native';
import { useTheme } from '../hooks/useTheme';
import { TYPOGRAPHY } from '../constants/theme';

interface CustomTextProps extends TextProps {
  children: React.ReactNode;
  weight?: keyof typeof TYPOGRAPHY.weights;
  color?: string;
}

export const Title: React.FC<CustomTextProps> = ({ 
  children, 
  style, 
  weight = 'bold', 
  color, 
  ...props 
}) => {
  const { theme } = useTheme();
  return (
    <Text 
      style={[
        styles.title, 
        { 
          color: color || theme.colors.text,
          fontWeight: TYPOGRAPHY.weights[weight],
        }, 
        style
      ]} 
      {...props}
    >
      {children}
    </Text>
  );
};

export const Heading: React.FC<CustomTextProps & { level?: 1 | 2 | 3 }> = ({ 
  children, 
  style, 
  weight = 'semibold', 
  level = 2,
  color, 
  ...props 
}) => {
  const { theme } = useTheme();
  
  let fontSize = TYPOGRAPHY.sizes.h2;
  let lineHeight = TYPOGRAPHY.lineHeights.h2;
  if (level === 1) {
    fontSize = TYPOGRAPHY.sizes.h1;
    lineHeight = TYPOGRAPHY.lineHeights.h1;
  } else if (level === 3) {
    fontSize = TYPOGRAPHY.sizes.h3;
    lineHeight = TYPOGRAPHY.lineHeights.h3;
  }

  return (
    <Text 
      style={[
        { 
          fontSize,
          lineHeight,
          color: color || theme.colors.text,
          fontWeight: TYPOGRAPHY.weights[weight],
        }, 
        style
      ]} 
      {...props}
    >
      {children}
    </Text>
  );
};

export const Body: React.FC<CustomTextProps> = ({ 
  children, 
  style, 
  weight = 'regular', 
  color, 
  ...props 
}) => {
  const { theme } = useTheme();
  return (
    <Text 
      style={[
        styles.body, 
        { 
          color: color || theme.colors.textSecondary,
          fontWeight: TYPOGRAPHY.weights[weight],
        }, 
        style
      ]} 
      {...props}
    >
      {children}
    </Text>
  );
};

export const Subtext: React.FC<CustomTextProps> = ({ 
  children, 
  style, 
  weight = 'regular', 
  color, 
  ...props 
}) => {
  const { theme } = useTheme();
  return (
    <Text 
      style={[
        styles.subtext, 
        { 
          color: color || theme.colors.textMuted,
          fontWeight: TYPOGRAPHY.weights[weight],
        }, 
        style
      ]} 
      {...props}
    >
      {children}
    </Text>
  );
};

const styles = StyleSheet.create({
  title: {
    fontSize: TYPOGRAPHY.sizes.hero,
    lineHeight: TYPOGRAPHY.lineHeights.hero,
  },
  body: {
    fontSize: TYPOGRAPHY.sizes.body,
    lineHeight: TYPOGRAPHY.lineHeights.body,
  },
  subtext: {
    fontSize: TYPOGRAPHY.sizes.subtext,
    lineHeight: TYPOGRAPHY.lineHeights.subtext,
  },
});
