import React from 'react';
import { TouchableOpacity, Text, StyleSheet, ActivityIndicator, StyleProp, ViewStyle, TextStyle } from 'react-native';
import { useTheme } from '../hooks/useTheme';
import { BORDER_RADIUS, SPACING, TYPOGRAPHY } from '../constants/theme';

interface ButtonProps {
  onPress: () => void;
  title: string;
  variant?: 'primary' | 'secondary' | 'ghost';
  disabled?: boolean;
  loading?: boolean;
  style?: StyleProp<ViewStyle>;
  textStyle?: StyleProp<TextStyle>;
}

export const Button: React.FC<ButtonProps> = ({
  onPress,
  title,
  variant = 'primary',
  disabled = false,
  loading = false,
  style,
  textStyle,
}) => {
  const { theme } = useTheme();

  // Determine styles based on variant
  let buttonBg = theme.colors.primary;
  let borderCol = 'transparent';
  let textColor = theme.dark ? '#1C1C1E' : '#FFFFFF'; // Contrast text for primary

  if (variant === 'secondary') {
    buttonBg = theme.colors.primaryMuted;
    textColor = theme.colors.primary;
  } else if (variant === 'ghost') {
    buttonBg = 'transparent';
    borderCol = theme.colors.border;
    textColor = theme.colors.text;
  }

  if (disabled) {
    buttonBg = theme.dark ? 'rgba(255,255,255,0.05)' : 'rgba(0,0,0,0.05)';
    textColor = theme.colors.textMuted;
    borderCol = 'transparent';
  }

  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={disabled || loading}
      activeOpacity={0.8}
      style={[
        styles.button,
        {
          backgroundColor: buttonBg,
          borderColor: borderCol,
          borderWidth: variant === 'ghost' ? 1 : 0,
        },
        style,
      ]}
    >
      {loading ? (
        <ActivityIndicator color={textColor} size="small" />
      ) : (
        <Text
          style={[
            styles.text,
            {
              color: textColor,
              fontWeight: TYPOGRAPHY.weights.semibold,
            },
            textStyle,
          ]}
        >
          {title}
        </Text>
      )}
    </TouchableOpacity>
  );
};

const styles = StyleSheet.create({
  button: {
    height: 50,
    borderRadius: BORDER_RADIUS.md,
    justifyContent: 'center',
    alignItems: 'center',
    paddingHorizontal: SPACING.lg,
    marginVertical: SPACING.xs,
    flexDirection: 'row',
  },
  text: {
    fontSize: TYPOGRAPHY.sizes.body,
  },
});
