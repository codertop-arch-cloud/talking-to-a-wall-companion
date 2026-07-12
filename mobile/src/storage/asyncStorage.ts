import AsyncStorage from '@react-native-async-storage/async-storage';
import { Reflection, UserSettings, CachedQuote } from '../types';

const REFLECTIONS_KEY = '@talking_to_a_wall_reflections';
const SETTINGS_KEY = '@talking_to_a_wall_settings';
const CACHED_QUOTE_KEY = '@talking_to_a_wall_cached_quote';

export const storage = {
  // Reflections
  async getReflections(): Promise<Reflection[]> {
    try {
      const data = await AsyncStorage.getItem(REFLECTIONS_KEY);
      if (data) {
        return JSON.parse(data);
      }
      // Seed mock data on first load to make charts immediately meaningful
      const mockReflections = this.generateMockReflections();
      await this.saveReflections(mockReflections);
      return mockReflections;
    } catch (e) {
      console.error('Failed to load reflections', e);
      return [];
    }
  },

  async saveReflections(reflections: Reflection[]): Promise<void> {
    try {
      await AsyncStorage.setItem(REFLECTIONS_KEY, JSON.stringify(reflections));
    } catch (e) {
      console.error('Failed to save reflections', e);
    }
  },

  async addReflection(reflection: Reflection): Promise<Reflection[]> {
    const list = await this.getReflections();
    // Prepend or append. Usually, keeping them in chronological order or sorted is best.
    const updated = [...list, reflection].sort(
      (a, b) => new Date(a.createdAt).getTime() - new Date(b.createdAt).getTime()
    );
    await this.saveReflections(updated);
    return updated;
  },

  async clearReflections(): Promise<void> {
    try {
      await AsyncStorage.removeItem(REFLECTIONS_KEY);
    } catch (e) {
      console.error('Failed to clear reflections', e);
    }
  },

  // Settings
  async getSettings(): Promise<UserSettings> {
    try {
      const data = await AsyncStorage.getItem(SETTINGS_KEY);
      if (data) {
        return JSON.parse(data);
      }
    } catch (e) {
      console.error('Failed to load settings', e);
    }
    return { theme: 'system' };
  },

  async saveSettings(settings: UserSettings): Promise<void> {
    try {
      await AsyncStorage.setItem(SETTINGS_KEY, JSON.stringify(settings));
    } catch (e) {
      console.error('Failed to save settings', e);
    }
  },

  // Cached Quote of the Day
  async getCachedQuote(): Promise<CachedQuote | null> {
    try {
      const data = await AsyncStorage.getItem(CACHED_QUOTE_KEY);
      if (data) {
        return JSON.parse(data);
      }
    } catch (e) {
      console.error('Failed to load cached quote', e);
    }
    return null;
  },

  async saveCachedQuote(quote: CachedQuote): Promise<void> {
    try {
      await AsyncStorage.setItem(CACHED_QUOTE_KEY, JSON.stringify(quote));
    } catch (e) {
      console.error('Failed to save cached quote', e);
    }
  },

  // Mock data generator for preview and demonstration purposes
  generateMockReflections(): Reflection[] {
    const now = new Date();
    const mockList: Reflection[] = [];
    
    // Create reflections for 5 of the last 7 days
    const dayOffsets = [6, 5, 4, 2, 1]; // Skipping day 3 to show streak gap or variance
    
    dayOffsets.forEach((offset) => {
      const refDate = new Date(now);
      refDate.setDate(now.getDate() - offset);
      refDate.setHours(12 + offset, 15, 0, 0); // Spaced times
      
      const isValidationHeavy = offset % 2 === 0;
      
      mockList.push({
        id: `mock_${offset}`,
        createdAt: refDate.toISOString(),
        answers: {
          validation_1: isValidationHeavy ? 5 : 4,
          challenge_1: isValidationHeavy ? 2 : 4,
          deference_1: isValidationHeavy ? 4 : 2,
          closure_1: isValidationHeavy ? 5 : 3,
          validation_2: isValidationHeavy ? 5 : 3,
          challenge_2: isValidationHeavy ? 2 : 4,
        },
        note: isValidationHeavy 
          ? `Vented about work. The AI agreed with every detail and said I was 100% correct. Felt comforting, but realized later I didn't address the core dispute.`
          : `Used AI to debug an architecture issue. I questioned its suggestion, and we had an active debate that led to a much cleaner custom hook.`,
      });
    });
    
    return mockList;
  }
};
