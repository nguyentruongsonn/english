/**
 * Local Storage & State Management
 * Handles persistent user progress, SRS levels, daily streak, and personal notes.
 * Automatically falls back to in-memory store in non-browser (Node.js test) environments.
 */

import { calculateNextReview, formatDate } from './srs.js';

const STORAGE_KEY = 'english_pwa_progress_v1';
const CUSTOM_VOCAB_KEY = 'english_custom_vocabularies';

// In-memory fallback for unit testing in Node
let memoryStore = {};

function getStore() {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      const raw = window.localStorage.getItem(STORAGE_KEY);
      return raw ? JSON.parse(raw) : null;
    } catch (e) {
      console.warn('Error reading localStorage, using memory store fallback', e);
      return memoryStore[STORAGE_KEY] || null;
    }
  }
  return memoryStore[STORAGE_KEY] || null;
}

function setStore(data) {
  if (typeof window !== 'undefined' && window.localStorage) {
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(data));
      return;
    } catch (e) {
      console.warn('Error writing localStorage, using memory store fallback', e);
    }
  }
  memoryStore[STORAGE_KEY] = JSON.parse(JSON.stringify(data));
}

function initDefaultProgress() {
  return {
    streak: {
      count: 0,
      last_study_date: null
    },
    settings: {
      reminder_enabled: false,
      reminder_time: '20:00',
      speech_voice: 'en-US',
      speech_rate: 1.0,
      sound_enabled: true,
      cache_ttl_hours: 24,
      daily_word_count: 5,
      daily_topic_id: 'all'
    },
    words: {} // wordId -> { level, interval_days, next_review_date, repetitions, user_note, history: [] }
  };
}

export const Storage = {
  getProgress() {
    let data = getStore();
    if (!data) {
      data = initDefaultProgress();
      setStore(data);
    }
    if (!data.words) data.words = {};
    if (!data.streak) data.streak = { count: 0, last_study_date: null };
    if (!data.settings) data.settings = initDefaultProgress().settings;
    return data;
  },

  saveProgress(data) {
    setStore(data);
  },

  getWordProgress(wordId) {
    const progress = this.getProgress();
    return progress.words[wordId] || null;
  },

  saveWordRating(wordId, rating = 'good') {
    const progress = this.getProgress();
    const existing = progress.words[wordId] || {
      level: 0,
      interval_days: 1,
      repetitions: 0,
      next_review_date: formatDate(),
      history: [],
      user_note: ''
    };

    const srsResult = calculateNextReview(existing.level, rating);
    const updated = {
      ...existing,
      level: srsResult.nextLevel,
      interval_days: srsResult.intervalDays,
      next_review_date: srsResult.nextReviewDate,
      repetitions: existing.repetitions + 1,
      history: [...(existing.history || []), rating]
    };

    progress.words[wordId] = updated;
    this.saveProgress(progress);
    this.recordStudyActivity();
    return updated;
  },

  saveWordNote(wordId, note) {
    const progress = this.getProgress();
    if (!progress.words[wordId]) {
      progress.words[wordId] = {
        level: 0,
        interval_days: 1,
        repetitions: 0,
        next_review_date: formatDate(),
        history: [],
        user_note: ''
      };
    }
    progress.words[wordId].user_note = (note || '').trim();
    this.saveProgress(progress);
  },

  getWordNote(wordId) {
    const word = this.getWordProgress(wordId);
    return word ? (word.user_note || '') : '';
  },

  isWordBookmarked(wordId) {
    const word = this.getWordProgress(wordId);
    return Boolean(word && word.bookmarked);
  },

  toggleWordBookmark(wordId) {
    const progress = this.getProgress();
    if (!progress.words[wordId]) {
      progress.words[wordId] = {
        level: 0,
        interval_days: 1,
        repetitions: 0,
        next_review_date: formatDate(),
        history: [],
        user_note: '',
        bookmarked: false
      };
    }
    const nextState = !Boolean(progress.words[wordId].bookmarked);
    progress.words[wordId].bookmarked = nextState;
    if (nextState) {
      // Marked for next study session -> ensure it stays due for review
      progress.words[wordId].next_review_date = formatDate();
    }
    this.saveProgress(progress);
    return nextState;
  },

  getBookmarkedWordIds() {
    const progress = this.getProgress();
    return Object.entries(progress.words || {})
      .filter(([, wp]) => wp && Boolean(wp.bookmarked))
      .map(([wordId]) => wordId);
  },

  recordMistakeWord(wordId) {
    const progress = this.getProgress();
    if (!progress.words[wordId]) {
      progress.words[wordId] = {
        level: 0,
        interval_days: 1,
        repetitions: 0,
        next_review_date: formatDate(),
        history: [],
        user_note: '',
        bookmarked: false
      };
    }
    progress.words[wordId].needs_mistake_review = true;
    progress.words[wordId].wrong_count = (progress.words[wordId].wrong_count || 0) + 1;
    progress.words[wordId].next_review_date = formatDate();
    this.saveProgress(progress);
    return progress.words[wordId];
  },

  clearMistakeWord(wordId) {
    const progress = this.getProgress();
    if (progress.words[wordId]?.needs_mistake_review) {
      progress.words[wordId].needs_mistake_review = false;
      this.saveProgress(progress);
    }
  },

  getMistakeWordIds() {
    const progress = this.getProgress();
    return Object.entries(progress.words || {})
      .filter(([, wp]) => wp && Boolean(wp.needs_mistake_review))
      .map(([wordId]) => wordId);
  },

  getDueWords(vocabularies = []) {
    const progress = this.getProgress();
    const today = formatDate();

    return vocabularies.filter(vocab => {
      const wordProg = progress.words[vocab.id];
      if (!wordProg) {
        // Never learned yet -> eligible for learning/review
        return true;
      }
      return wordProg.next_review_date <= today;
    });
  },

  getStreak() {
    const progress = this.getProgress();
    const today = formatDate();
    const lastDate = progress.streak.last_study_date;

    if (!lastDate) {
      return { count: 0, isStudiedToday: false };
    }

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = formatDate(yesterday);

    if (lastDate === today) {
      return { count: progress.streak.count, isStudiedToday: true };
    } else if (lastDate === yesterdayStr) {
      return { count: progress.streak.count, isStudiedToday: false };
    } else {
      // Streak broken
      return { count: 0, isStudiedToday: false };
    }
  },

  recordStudyActivity() {
    const progress = this.getProgress();
    const today = formatDate();
    const lastDate = progress.streak.last_study_date;

    if (lastDate === today) {
      // Already recorded for today
      return { count: progress.streak.count, isNewDay: false };
    }

    const yesterday = new Date();
    yesterday.setDate(yesterday.getDate() - 1);
    const yesterdayStr = formatDate(yesterday);

    let newCount = 1;
    if (lastDate === yesterdayStr) {
      newCount = (progress.streak.count || 0) + 1;
    }

    progress.streak = {
      count: newCount,
      last_study_date: today
    };
    this.saveProgress(progress);
    return { count: newCount, isNewDay: true };
  },

  updateStreak() {
    // Kept for backward compatibility
    return { streak: this.getStreak().count, isNewDay: false };
  },

  getSettings() {
    const progress = this.getProgress();
    return progress.settings;
  },

  saveSettings(newSettings) {
    const progress = this.getProgress();
    progress.settings = { ...progress.settings, ...newSettings };
    this.saveProgress(progress);
    return progress.settings;
  },

  getNotedWordIds() {
    const progress = this.getProgress();
    return Object.entries(progress.words || {})
      .filter(([, wp]) => wp && typeof wp.user_note === 'string' && wp.user_note.trim().length > 0)
      .map(([wordId]) => wordId);
  },

  getCustomVocabularies() {
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        const raw = window.localStorage.getItem(CUSTOM_VOCAB_KEY);
        const parsed = raw ? JSON.parse(raw) : [];
        return Array.isArray(parsed) ? parsed : [];
      } catch (e) {
        console.warn('Error reading custom vocabularies:', e);
        return Array.isArray(memoryStore[CUSTOM_VOCAB_KEY]) ? memoryStore[CUSTOM_VOCAB_KEY] : [];
      }
    }
    return Array.isArray(memoryStore[CUSTOM_VOCAB_KEY]) ? memoryStore[CUSTOM_VOCAB_KEY] : [];
  },

  addCustomVocabulary(entry) {
    if (!entry || !entry.word || !entry.meaning_vi) {
      throw new Error('Vocabulary word and meaning_vi are required');
    }
    const existing = this.getCustomVocabularies();
    const id = entry.id || `custom_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newWord = {
      id,
      topic_id: entry.topic_id || 'daily_life',
      word: String(entry.word).trim(),
      ipa: String(entry.ipa || '').trim(),
      part_of_speech: String(entry.part_of_speech || 'noun').trim(),
      meaning_vi: String(entry.meaning_vi).trim(),
      explanation_vi: String(entry.explanation_vi || '').trim(),
      usage_notes: String(entry.usage_notes || '').trim(),
      collocations: Array.isArray(entry.collocations) ? entry.collocations : [],
      synonyms: Array.isArray(entry.synonyms) ? entry.synonyms : [],
      antonyms: Array.isArray(entry.antonyms) ? entry.antonyms : [],
      word_family: Array.isArray(entry.word_family) ? entry.word_family : [],
      memory_tip: String(entry.memory_tip || '').trim(),
      examples: Array.isArray(entry.examples) ? entry.examples : []
    };

    const updated = [...existing, newWord];
    if (typeof window !== 'undefined' && window.localStorage) {
      try {
        window.localStorage.setItem(CUSTOM_VOCAB_KEY, JSON.stringify(updated));
      } catch (e) {
        console.warn('Error writing custom vocabularies:', e);
        memoryStore[CUSTOM_VOCAB_KEY] = updated;
      }
    } else {
      memoryStore[CUSTOM_VOCAB_KEY] = updated;
    }

    if (entry.user_note && String(entry.user_note).trim()) {
      this.saveWordNote(id, entry.user_note);
    }

    return newWord;
  }
};
