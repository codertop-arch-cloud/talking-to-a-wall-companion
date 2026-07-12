import { Question } from '../types';

export const REFLECTION_QUESTIONS: Question[] = [
  {
    id: 'validation_1',
    text: 'The AI validated my feelings or perspectives without introducing alternative viewpoints or constructive counter-arguments.',
    category: 'validation',
  },
  {
    id: 'challenge_1',
    text: 'The conversation introduced a new perspective that genuinely challenged or expanded my initial thinking.',
    category: 'challenge',
  },
  {
    id: 'deference_1',
    text: 'I found myself seeking the AI’s approval or wanting it to tell me what to do, rather than using it as a brainstorming tool.',
    category: 'deference',
  },
  {
    id: 'closure_1',
    text: 'The conversation gave me a quick sense of certainty or closure on a complex, unresolved problem.',
    category: 'closure',
  },
  {
    id: 'validation_2',
    text: 'The AI used highly reassuring language ("You are completely right", "It makes total sense that you feel this way") that made me feel comforted rather than critically engaged.',
    category: 'validation',
  },
  {
    id: 'challenge_2',
    text: 'I actively cross-referenced or verified the AI\'s claims or advice, instead of accepting them at face value.',
    category: 'challenge',
  },
];
