import axios from 'axios';
import { CachedQuote } from '../types';
import { storage } from '../storage/asyncStorage';

const FALLBACK_QUOTES = [
  {
    quote: "The privilege of a lifetime is to become who you truly are.",
    author: "Carl Jung"
  },
  {
    quote: "Thinking is difficult, that’s why most people judge.",
    author: "Carl Jung"
  },
  {
    quote: "We do not see things as they are, we see them as we are.",
    author: "Anaïs Nin"
  },
  {
    quote: "A reliable way to make people believe in falsehoods is frequent repetition, because familiarity is not easily distinguished from truth.",
    author: "Daniel Kahneman"
  },
  {
    quote: "The easiest person to deceive is one's self.",
    author: "Edward Bulwer-Lytton"
  },
  {
    quote: "The test of a first-rate intelligence is the ability to hold two opposed ideas in the mind at the same time, and still retain the ability to function.",
    author: "F. Scott Fitzgerald"
  },
  {
    quote: "Believe nothing, no matter where you read it, or who said it, unless it agrees with your own reason and common sense.",
    author: "Gautama Buddha"
  },
  {
    quote: "When we are no longer able to change a situation, we are challenged to change ourselves.",
    author: "Viktor Frankl"
  }
];

export const quoteService = {
  async getDailyQuote(): Promise<{ quote: string; author: string }> {
    const todayStr = new Date().toISOString().split('T')[0];
    
    // 1. Try checking AsyncStorage cache
    try {
      const cached = await storage.getCachedQuote();
      if (cached && cached.fetchedAt === todayStr) {
        return { quote: cached.quote, author: cached.author };
      }
    } catch (e) {
      console.warn('Failed to fetch cached quote from storage', e);
    }

    // 2. Fetch from public API
    try {
      // zenquotes.io/api/today returns a JSON array of today's quote
      const response = await axios.get('https://zenquotes.io/api/today', {
        timeout: 5000,
        headers: { 'Accept': 'application/json' }
      });
      
      if (response.data && Array.isArray(response.data) && response.data[0]) {
        const item = response.data[0];
        const newQuote: CachedQuote = {
          quote: item.q,
          author: item.a || 'Unknown',
          fetchedAt: todayStr,
        };
        
        await storage.saveCachedQuote(newQuote);
        return { quote: newQuote.quote, author: newQuote.author };
      }
    } catch (e) {
      console.warn('Network quote fetch failed, using curated local fallback', e);
    }

    // 3. Fallback to random local quote
    const index = Math.floor(Math.random() * FALLBACK_QUOTES.length);
    const chosen = FALLBACK_QUOTES[index];
    
    // Save to cache for today so we don't try fetching on every re-render
    try {
      await storage.saveCachedQuote({
        quote: chosen.quote,
        author: chosen.author,
        fetchedAt: todayStr
      });
    } catch (err) {
      console.warn('Failed to cache fallback quote', err);
    }

    return chosen;
  }
};
