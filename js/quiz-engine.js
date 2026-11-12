/**
 * Quiz & Practice Engine
 * Generates shuffled Multiple-Choice and Fill-in-the-Blank questions
 * scoped by a specific sub-topic, an entire chapter (Thông dụng / TOEIC / IELTS), or all words.
 */

export function shuffleArray(arr) {
  const result = [...(arr || [])];
  for (let i = result.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [result[i], result[j]] = [result[j], result[i]];
  }
  return result;
}

export function resolvePracticePool(vocabularies = [], topics = [], chapterId = 'all', topicId = 'all') {
  if (!Array.isArray(vocabularies) || vocabularies.length === 0) return [];

  if (topicId && topicId !== 'all') {
    return vocabularies.filter(v => v.topic_id === topicId);
  }

  if (chapterId && chapterId !== 'all') {
    const childTopicIds = new Set(
      (topics || []).filter(t => t.parent_id === chapterId).map(t => t.id)
    );
    if (childTopicIds.size > 0) {
      return vocabularies.filter(v => childTopicIds.has(v.topic_id));
    }
    return vocabularies.filter(v => v.topic_id === chapterId);
  }

  return vocabularies;
}

function resolveScopePool(vocabularies = [], scopeOrTopic = null, topics = []) {
  if (!Array.isArray(vocabularies) || vocabularies.length === 0) return [];

  if (scopeOrTopic && typeof scopeOrTopic === 'object' && !Array.isArray(scopeOrTopic)) {
    if (Array.isArray(scopeOrTopic.wordIds) || scopeOrTopic.wordIds instanceof Set) {
      const idSet = new Set(scopeOrTopic.wordIds);
      return vocabularies.filter(v => idSet.has(v.id));
    }
    return resolvePracticePool(
      vocabularies,
      topics,
      scopeOrTopic.chapterId || 'all',
      scopeOrTopic.topicId || 'all'
    );
  }

  if (Array.isArray(scopeOrTopic) || scopeOrTopic instanceof Set) {
    const idSet = new Set(scopeOrTopic);
    return vocabularies.filter(v => idSet.has(v.id));
  }

  if (!scopeOrTopic || scopeOrTopic === 'all') {
    return vocabularies;
  }

  // Check if scopeOrTopic is a chapter group ID (has children in topics)
  const isChapterGroup = (topics || []).some(t => t.parent_id === scopeOrTopic);
  if (isChapterGroup) {
    return resolvePracticePool(vocabularies, topics, scopeOrTopic, 'all');
  }

  return resolvePracticePool(vocabularies, topics, 'all', scopeOrTopic);
}

export function generateQuizQuestions(vocabularies = [], scopeOrTopic = null, count = 5, topics = []) {
  if (!Array.isArray(vocabularies) || vocabularies.length === 0) return [];

  let candidatePool = resolveScopePool(vocabularies, scopeOrTopic, topics);
  if (candidatePool.length === 0) {
    candidatePool = vocabularies;
  }

  const shuffledPool = shuffleArray(candidatePool);
  const limit = count === 'all' ? shuffledPool.length : Math.min(Number(count) || 5, shuffledPool.length);
  const selectedWords = shuffledPool.slice(0, limit);

  // Collect meanings from candidate pool first (fallback to global pool if < 4 distinct meanings)
  const poolMeanings = Array.from(new Set(candidatePool.map(v => v.meaning_vi).filter(Boolean)));
  const globalMeanings = Array.from(new Set(vocabularies.map(v => v.meaning_vi).filter(Boolean)));
  const distractorSource = poolMeanings.length >= 4 ? poolMeanings : globalMeanings;

  return selectedWords.map(wordObj => {
    const correctAnswer = wordObj.meaning_vi;
    const otherMeanings = distractorSource.filter(m => m !== correctAnswer);
    const shuffledDistractors = shuffleArray(otherMeanings).slice(0, 3);
    const options = shuffleArray([correctAnswer, ...shuffledDistractors]);

    return {
      id: wordObj.id,
      topic_id: wordObj.topic_id,
      word: wordObj.word,
      ipa: wordObj.ipa,
      part_of_speech: wordObj.part_of_speech,
      correctAnswer,
      options,
      example: wordObj.examples && wordObj.examples[0] ? wordObj.examples[0] : null
    };
  });
}

export function buildBlankSentence(word = '', exampleEn = '') {
  const cleanWord = String(word || '').trim();
  const cleanExample = String(exampleEn || '').trim();
  if (!cleanWord || !cleanExample) {
    return { sentenceWithBlank: cleanExample, hasSentenceMatch: false };
  }

  const escaped = cleanWord.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const exactRe = new RegExp(`\\b${escaped}(?:s|es|ed|ing|d)?\\b`, 'i');
  if (exactRe.test(cleanExample)) {
    return {
      sentenceWithBlank: cleanExample.replace(exactRe, '______'),
      hasSentenceMatch: true
    };
  }

  return {
    sentenceWithBlank: cleanExample,
    hasSentenceMatch: false
  };
}

export function buildWordMaskHint(word = '') {
  const trimmed = String(word || '').trim();
  if (trimmed.length <= 2) return trimmed.split('').map(() => '_').join(' ');
  const chars = trimmed.split('');
  return chars
    .map((ch, idx) => {
      if (ch === ' ' || ch === '-') return ch;
      if (idx === 0 || (trimmed.length >= 6 && idx === chars.length - 1)) return ch;
      return '_';
    })
    .join(' ');
}

export function generateFillQuestions(vocabularies = [], scopeOrTopic = null, count = 10, topics = []) {
  if (!Array.isArray(vocabularies) || vocabularies.length === 0) return [];

  let candidatePool = resolveScopePool(vocabularies, scopeOrTopic, topics);
  if (candidatePool.length === 0) {
    candidatePool = vocabularies;
  }

  const shuffledPool = shuffleArray(candidatePool);
  const limit = count === 'all' ? shuffledPool.length : Math.min(Number(count) || 10, shuffledPool.length);
  const selectedWords = shuffledPool.slice(0, limit);

  return selectedWords.map(wordObj => {
    const ex = wordObj.examples && wordObj.examples[0] ? wordObj.examples[0] : null;
    const { sentenceWithBlank, hasSentenceMatch } = buildBlankSentence(wordObj.word, ex?.en || '');
    return {
      id: wordObj.id,
      topic_id: wordObj.topic_id,
      word: wordObj.word,
      ipa: wordObj.ipa,
      part_of_speech: wordObj.part_of_speech,
      meaning_vi: wordObj.meaning_vi,
      explanation_vi: wordObj.explanation_vi || '',
      sentenceBlank: sentenceWithBlank,
      hasSentenceMatch,
      sentenceVi: ex?.vi || '',
      maskedHint: buildWordMaskHint(wordObj.word),
      letterCount: (wordObj.word || '').trim().length
    };
  });
}

export function normalizeFillAnswer(text = '') {
  return String(text || '')
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ');
}
