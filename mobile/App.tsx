import React from 'react';
import { StatusBar } from 'expo-status-bar';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { NavigationContainer } from '@react-navigation/native';
import { ThemeProvider, useTheme } from './src/hooks/useTheme';
import { ReflectionsProvider } from './src/hooks/useReflections';
import { AppNavigator } from './src/navigation/AppNavigator';

// Internal main component to consume useTheme hook safely
const MainAppContent: React.FC = () => {
  const { isDark } = useTheme();

  return (
    <NavigationContainer>
      <AppNavigator />
      <StatusBar style={isDark ? 'light' : 'dark'} />
    </NavigationContainer>
  );
};

export default function App() {
  return (
    <SafeAreaProvider>
      <ThemeProvider>
        <ReflectionsProvider>
          <MainAppContent />
        </ReflectionsProvider>
      </ThemeProvider>
    </SafeAreaProvider>
  );
}
