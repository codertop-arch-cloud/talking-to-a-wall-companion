import React from 'react';
import { createBottomTabNavigator } from '@react-navigation/bottom-tabs';
import { useTheme } from '../hooks/useTheme';
import { HomeScreen } from '../screens/HomeScreen';
import { ReflectionScreen } from '../screens/ReflectionScreen';
import { InsightsScreen } from '../screens/InsightsScreen';
import { LearnScreen } from '../screens/LearnScreen';
import { SettingsScreen } from '../screens/SettingsScreen';
import { Feather } from '@expo/vector-icons';
import { View, StyleSheet, Platform } from 'react-native';

const Tab = createBottomTabNavigator();

export const AppNavigator: React.FC = () => {
  const { theme } = useTheme();

  return (
    <Tab.Navigator
      screenOptions={({ route }) => ({
        headerShown: false,
        tabBarIcon: ({ color, size, focused }) => {
          let iconName: keyof typeof Feather.glyphMap = 'circle';

          if (route.name === 'Home') {
            iconName = 'home';
          } else if (route.name === 'Reflection') {
            iconName = 'edit-3';
          } else if (route.name === 'Insights') {
            iconName = 'bar-chart-2';
          } else if (route.name === 'Learn') {
            iconName = 'book-open';
          } else if (route.name === 'Settings') {
            iconName = 'settings';
          }

          return (
            <View style={[styles.iconWrapper, focused && styles.focusedIconWrapper]}>
              <Feather name={iconName} size={size} color={color} />
            </View>
          );
        },
        tabBarActiveTintColor: theme.colors.primary,
        tabBarInactiveTintColor: theme.colors.textMuted,
        tabBarStyle: {
          backgroundColor: theme.colors.card,
          borderTopColor: theme.colors.border,
          borderTopWidth: 1,
          height: Platform.OS === 'ios' ? 88 : 64,
          paddingBottom: Platform.OS === 'ios' ? 30 : 12,
          paddingTop: 12,
          elevation: 8, // subtle drop shadow for Android
          shadowOpacity: 0.05,
          shadowRadius: 10,
          shadowOffset: { width: 0, height: -4 },
          shadowColor: '#000',
        },
        tabBarLabelStyle: {
          fontSize: 10,
          fontWeight: '500',
          marginTop: 2,
        },
      })}
    >
      <Tab.Screen name="Home" component={HomeScreen} />
      <Tab.Screen name="Reflection" component={ReflectionScreen} />
      <Tab.Screen name="Insights" component={InsightsScreen} />
      <Tab.Screen name="Learn" component={LearnScreen} />
      <Tab.Screen name="Settings" component={SettingsScreen} />
    </Tab.Navigator>
  );
};

const styles = StyleSheet.create({
  iconWrapper: {
    alignItems: 'center',
    justifyContent: 'center',
  },
  focusedIconWrapper: {
    // Subtle scale or visual indicator
  },
});
