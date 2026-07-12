export interface Reflection {
  id: string;
  createdAt: string; // ISO String
  answers: { [questionId: string]: number }; // questionId -> response value (1 to 5)
  note?: string; // Additional text thoughts from the user
}

export type QuestionCategory = 'validation' | 'challenge' | 'deference' | 'closure';

export interface Question {
  id: string;
  text: string;
  category: QuestionCategory;
}

export interface Bias {
  id: string;
  name: string;
  definition: string;
  aiImpact: string; // How AI conversational dynamics exacerbate this bias
  copingStrategy: string; // How to counter it
  example: string; // Everyday scenario
}

export interface Article {
  id: string;
  title: string;
  summary: string;
  content: string;
  readTime: string;
}

export interface DailySummary {
  date: string; // YYYY-MM-DD
  completed: boolean;
  reflectionsCount: number;
}

export interface AppMetrics {
  totalReflections: number;
  reflectionStreak: number;
  validationRatio: number; // Percentage of reflections indicating high validation (answers 4-5 on validation questions)
  challengeRatio: number; // Percentage of reflections indicating high challenge (answers 4-5 on challenge questions)
  recentTrends: string[]; // List of drift warnings/observations
}

export interface UserSettings {
  theme: 'light' | 'dark' | 'system';
}

export interface CachedQuote {
  quote: string;
  author: string;
  fetchedAt: string; // YYYY-MM-DD
}
