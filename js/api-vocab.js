/**
 * Hybrid Online + Offline Vocabulary API Service with TTL Cache
 * Fetches real English dictionary entries (Free Dictionary API) and topic words (Datamuse API),
 * enriches Vietnamese meaning when online, and caches everything with TTL in localStorage.
 */

import { TTLCache, DEFAULT_TTL_MS } from './cache.js';

const TOPIC_QUERIES = {
  daily_life: 'daily routine chores errands household home',
  travel: 'travel flight airport hotel journey tourism',
  work: 'office career project deadline business meeting',
  business_finance: 'finance money bank economy market invest trade',
  food: 'cooking dish restaurant flavor ingredient meal',
  technology: 'software computer digital internet science device',
  hobbies_arts: 'hobby music painting sport cinema game art',
  shopping_fashion: 'shopping fashion clothes price store style',
  health_body: 'health medical doctor hospital body fitness',
  education: 'school university study exam book learning',
  nature_weather: 'nature weather environment plant animal climate',
  family_society: 'family parent community society law culture',
  emotions: 'feeling mood emotion attitude confidence calm',
  general_core: 'communication action describe concept important',
  toeic_office: 'contract employee office meeting agenda policy salary',
  toeic_business: 'marketing brand campaign customer strategy sales merger',
  toeic_finance: 'finance audit invoice budget dividend tax investment',
  toeic_travel: 'itinerary hotel airline reservation luggage banquet conference',
  toeic_logistics: 'warehouse shipment procurement inventory warranty supplier freight',
  toeic_tech: 'software network server database encrypt streamline presentation',
  ielts_academic: 'analyze evaluate significant methodology empirical hypothesis concept',
  ielts_environment: 'climate biodiversity emissions renewable deforestation conservation',
  ielts_education: 'curriculum pedagogy academic literacy cognitive research scholarship',
  ielts_society: 'urbanization demographic legislation infrastructure welfare equality',
  ielts_health: 'sedentary nutrition epidemic longevity sanitation therapy obesity',
  ielts_economy: 'globalization tariff inflation productivity prosperity recession'
};

const POS_MAP = {
  n: 'noun',
  v: 'verb',
  adj: 'adjective',
  adv: 'adverb',
  u: 'word'
};

async function fetchJsonWithTimeout(url, timeoutMs = 7000, fetcher = globalThis.fetch) {
  if (typeof fetcher !== 'function') {
    throw new Error('Fetch API is unavailable in this environment');
  }

  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;

  try {
    const res = await fetcher(url, controller ? { signal: controller.signal } : undefined);
    if (!res.ok) {
      throw new Error(`HTTP ${res.status}`);
    }
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function translateToVietnamese(text, fetcher = globalThis.fetch) {
  const clean = (text || '').trim();
  if (!clean) return '';
  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean.slice(0, 220))}&langpair=en|vi`;
    const data = await fetchJsonWithTimeout(url, 4000, fetcher);
    const translated = data?.responseData?.translatedText;
    if (translated && typeof translated === 'string' && !translated.toUpperCase().includes('MYMEMORY WARNING')) {
      return translated.trim();
    }
  } catch {
    // Graceful fallback: keep English meaning if translation endpoint is offline/throttled
  }
  return '';
}

export async function translateVietnameseToEnglish(text, fetcher = globalThis.fetch) {
  const clean = (text || '').trim();
  if (!clean) return '';
  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean.slice(0, 220))}&langpair=vi|en`;
    const data = await fetchJsonWithTimeout(url, 4500, fetcher);
    const translated = data?.responseData?.translatedText;
    if (translated && typeof translated === 'string' && !translated.toUpperCase().includes('MYMEMORY WARNING')) {
      return translated.replace(/^[.\s]+|[.\s]+$/g, '').trim();
    }
  } catch {
    // Graceful fallback
  }
  return '';
}

export function removeVietnameseTones(str = '') {
  return String(str || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .toLowerCase()
    .trim();
}

export function isVietnameseText(str = '') {
  return /[àáạảãâầấậẩẫăằắặẳẵèéẹẻẽêềếệểễìíịỉĩòóọỏõôồốộổỗơờớợởỡùúụủũưừứựửữỳýỵỷỹđ]/i.test(str);
}

export function searchLocalVocabularies(query = '', vocabularies = [], limit = 20) {
  const rawQ = String(query || '').trim().toLowerCase();
  if (!rawQ || !Array.isArray(vocabularies) || vocabularies.length === 0) return [];
  const normQ = removeVietnameseTones(rawQ);

  const scored = [];

  for (const v of vocabularies) {
    if (!v) continue;
    const wordLower = (v.word || '').toLowerCase();
    const meaningRaw = (v.meaning_vi || '').toLowerCase();
    const meaningNorm = removeVietnameseTones(meaningRaw);
    const expRaw = (v.explanation_vi || '').toLowerCase();
    const expNorm = removeVietnameseTones(expRaw);

    let score = 0;
    let matchType = '';

    // 1. Khớp chính xác
    if (wordLower === rawQ) {
      score = 100;
      matchType = 'exact-en';
    } else if (meaningRaw === rawQ || meaningNorm === normQ) {
      score = 95;
      matchType = 'exact-vi';
    }
    // 2. Khớp tiền tố (Starts with)
    else if (wordLower.startsWith(rawQ)) {
      score = 85;
      matchType = 'prefix-en';
    } else if (meaningRaw.startsWith(rawQ) || meaningNorm.startsWith(normQ)) {
      score = 80;
      matchType = 'prefix-vi';
    }
    // 3. Khớp một vế nghĩa trong dấu phẩy, chấm phẩy
    else if (
      meaningRaw.split(/[,;\/()]+/).some(part => part.trim() === rawQ) ||
      meaningNorm.split(/[,;\/()]+/).some(part => part.trim() === normQ)
    ) {
      score = 75;
      matchType = 'segment-vi';
    }
    // 4. Chứa trong từ tiếng Anh
    else if (wordLower.includes(rawQ)) {
      score = 65;
      matchType = 'contains-en';
    }
    // 5. Chứa trong nghĩa tiếng Việt
    else if (meaningRaw.includes(rawQ) || (normQ.length >= 2 && meaningNorm.includes(normQ))) {
      score = 60;
      matchType = 'contains-vi';
    }
    // 6. Chứa trong phần giải thích tiếng Việt
    else if (expRaw.includes(rawQ) || (normQ.length >= 3 && expNorm.includes(normQ))) {
      score = 40;
      matchType = 'contains-exp';
    }

    if (score > 0) {
      const lengthPenalty = Math.min(10, Math.floor((wordLower.length + meaningRaw.length) / 8));
      scored.push({
        item: v,
        score: score - lengthPenalty,
        matchType
      });
    }
  }

  scored.sort((a, b) => b.score - a.score);
  return scored.slice(0, limit).map(s => s.item);
}

function parseDatamuseDef(rawDef = '') {
  const parts = rawDef.split('\t');
  if (parts.length >= 2) {
    return {
      pos: POS_MAP[parts[0]] || parts[0],
      definition: parts.slice(1).join(' ').trim()
    };
  }
  return { pos: 'word', definition: rawDef.trim() };
}

export const VocabApiService = {
  removeVietnameseTones,
  isVietnameseText,
  translateVietnameseToEnglish,
  searchVocabularies: searchLocalVocabularies,

  isOnline() {
    if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
      return navigator.onLine;
    }
    return true;
  },

  async lookupWord(rawWord, { ttlMs = DEFAULT_TTL_MS, forceRefresh = false, fetcher = globalThis.fetch, localVocabularies = [] } = {}) {
    const cleanWord = (rawWord || '').trim();
    if (!cleanWord) {
      throw new Error('Vui lòng nhập từ tiếng Anh hoặc tiếng Việt cần tra.');
    }

    const isVi = isVietnameseText(cleanWord);
    const hasLocal = Array.isArray(localVocabularies) && localVocabularies.length > 0;

    // 1. Thử tìm kiếm trong kho từ vựng nội bộ (8.384 từ) trước
    if (hasLocal) {
      const localMatches = searchLocalVocabularies(cleanWord, localVocabularies, 15);
      if (localMatches.length > 0) {
        // Kiểm tra xem có phải khớp theo nghĩa tiếng Việt không
        const normQ = removeVietnameseTones(cleanWord.toLowerCase());
        const isMatchedVi = isVi || localMatches.some(m => {
          const mNorm = removeVietnameseTones(m.meaning_vi);
          return mNorm.includes(normQ) || (m.explanation_vi && removeVietnameseTones(m.explanation_vi).includes(normQ));
        });

        // Nếu người dùng nhập tiếng Việt hoặc khớp với nghĩa tiếng Việt
        if (isMatchedVi && cleanWord.toLowerCase() !== (localMatches[0].word || '').toLowerCase()) {
          const primary = localMatches[0];
          return {
            ...primary,
            cacheStatus: 'local-dict',
            isVietnameseQuery: true,
            originalQuery: cleanWord,
            relatedMatches: localMatches.slice(1)
          };
        }

        // Nếu khớp chính xác tiếng Anh cục bộ
        if ((localMatches[0].word || '').toLowerCase() === cleanWord.toLowerCase()) {
          return {
            ...localMatches[0],
            cacheStatus: 'local-dict',
            isVietnameseQuery: false,
            originalQuery: cleanWord,
            relatedMatches: localMatches.slice(1).filter(m => (m.word || '').toLowerCase() !== cleanWord.toLowerCase())
          };
        }
      }
    }

    // 2. Nếu là tiếng Việt (có dấu) nhưng không có trong kho nội bộ -> Dịch online sang tiếng Anh
    if (isVi) {
      const translatedEn = await translateVietnameseToEnglish(cleanWord, fetcher);
      if (translatedEn) {
        // Thử tìm từ tiếng Anh vừa dịch được trong kho từ vựng nội bộ
        if (hasLocal) {
          const localEnMatch = localVocabularies.find(
            v => (v.word || '').toLowerCase() === translatedEn.toLowerCase()
          );
          if (localEnMatch) {
            return {
              ...localEnMatch,
              cacheStatus: 'local-dict',
              isVietnameseQuery: true,
              originalQuery: cleanWord,
              translatedEn
            };
          }
        }

        // Nếu không có trong kho nội bộ, tra từ điển tiếng Anh online cho từ vừa dịch
        try {
          const dictRes = await this.lookupEnglishWord(translatedEn, { ttlMs, forceRefresh, fetcher });
          return {
            ...dictRes,
            isVietnameseQuery: true,
            originalQuery: cleanWord,
            translatedEn
          };
        } catch {
          return {
            id: `api_trans_${Date.now()}`,
            word: translatedEn,
            ipa: '',
            part_of_speech: 'word',
            meaning_vi: cleanWord,
            explanation_vi: `Bản dịch tiếng Việt sang tiếng Anh của "${cleanWord}".`,
            examples: [],
            isVietnameseQuery: true,
            originalQuery: cleanWord,
            translatedEn,
            cacheStatus: 'online-translation'
          };
        }
      }
      throw new Error(`Không tìm thấy từ vựng tương ứng với "${cleanWord}".`);
    }

    // 3. Tra cứu từ tiếng Anh tiêu chuẩn
    return this.lookupEnglishWord(cleanWord, { ttlMs, forceRefresh, fetcher });
  },

  async lookupEnglishWord(rawWord, { ttlMs = DEFAULT_TTL_MS, forceRefresh = false, fetcher = globalThis.fetch } = {}) {
    const cleanWord = (rawWord || '').trim().toLowerCase();
    if (!cleanWord) {
      throw new Error('Vui lòng nhập từ tiếng Anh cần tra.');
    }

    const cacheKey = `dict:${cleanWord}`;
    if (!forceRefresh) {
      const cached = TTLCache.get(cacheKey);
      if (cached && cached.fresh) {
        return {
          ...cached.data,
          cacheStatus: 'fresh',
          cachedAt: cached.cachedAt,
          expiresAt: cached.expiresAt,
          remainingMs: cached.remainingMs
        };
      }
    }

    try {
      const url = `https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cleanWord)}`;
      const entries = await fetchJsonWithTimeout(url, 7000, fetcher);
      const first = Array.isArray(entries) ? entries[0] : null;
      if (!first) {
        throw new Error(`Không tìm thấy từ "${cleanWord}".`);
      }

      const phoneticObj = (first.phonetics || []).find(p => p.text) || {};
      const audioObj = (first.phonetics || []).find(p => p.audio) || {};
      const firstMeaning = (first.meanings || [])[0] || {};
      const firstDef = (firstMeaning.definitions || [])[0] || {};

      const defEn = firstDef.definition || 'English vocabulary term.';
      const exampleEn = firstDef.example || `Try using "${first.word}" in a daily sentence.`;

      const [viWord, viDef, viEx] = await Promise.all([
        translateToVietnamese(first.word, fetcher),
        translateToVietnamese(defEn, fetcher),
        firstDef.example ? translateToVietnamese(firstDef.example, fetcher) : Promise.resolve('')
      ]);

      const allSynonyms = [];
      const allAntonyms = [];
      for (const m of (first.meanings || [])) {
        if (Array.isArray(m.synonyms)) allSynonyms.push(...m.synonyms);
        if (Array.isArray(m.antonyms)) allAntonyms.push(...m.antonyms);
        for (const d of (m.definitions || [])) {
          if (Array.isArray(d.synonyms)) allSynonyms.push(...d.synonyms);
          if (Array.isArray(d.antonyms)) allAntonyms.push(...d.antonyms);
        }
      }
      const uniqueSynonyms = Array.from(new Set(allSynonyms.map(s => String(s).trim()).filter(Boolean))).slice(0, 6);
      const uniqueAntonyms = Array.from(new Set(allAntonyms.map(s => String(s).trim()).filter(Boolean))).slice(0, 6);

      const normalized = {
        id: `api_dict_${cleanWord.replace(/[^a-z0-9]+/g, '_')}`,
        topic_id: 'daily_life',
        word: first.word || cleanWord,
        ipa: first.phonetic || phoneticObj.text || '',
        part_of_speech: firstMeaning.partOfSpeech || 'word',
        meaning_vi: viWord || defEn,
        explanation_vi: viDef ? `${viDef} (${defEn})` : defEn,
        usage_notes: 'Dữ liệu tra cứu Online (Free Dictionary API), đã lưu vào bộ nhớ đệm TTL để dùng lại offline.',
        collocations: uniqueSynonyms.slice(0, 4),
        synonyms: uniqueSynonyms,
        antonyms: uniqueAntonyms,
        examples: [
          {
            en: exampleEn,
            vi: viEx || (viWord ? `Ví dụ minh họa cho "${viWord}".` : defEn)
          }
        ],
        audioUrl: audioObj.audio || ''
      };

      const saved = TTLCache.set(cacheKey, normalized, ttlMs, {
        type: 'dictionary',
        word: normalized.word
      });

      return {
        ...normalized,
        cacheStatus: 'network',
        cachedAt: saved.cachedAt,
        expiresAt: saved.expiresAt,
        remainingMs: saved.ttlMs
      };
    } catch (err) {
      // Stale-While-Offline fallback if TTL expired while user is offline
      const stale = TTLCache.get(cacheKey, { allowStale: true });
      if (stale) {
        return {
          ...stale.data,
          cacheStatus: 'stale-offline',
          cachedAt: stale.cachedAt,
          expiresAt: stale.expiresAt,
          remainingMs: 0
        };
      }
      throw new Error(`Không tra được từ "${cleanWord}" (${err.message}). Khi offline chỉ xem được các từ đã từng lưu vào Cache.`);
    }
  },

  async fetchTopicPack(topicId, {
    ttlMs = DEFAULT_TTL_MS,
    forceRefresh = false,
    limit = 10,
    existingWords = new Set(),
    fetcher = globalThis.fetch
  } = {}) {
    const cacheKey = `topic_pack:${topicId}`;
    if (!forceRefresh) {
      const cached = TTLCache.get(cacheKey);
      if (cached && cached.fresh && Array.isArray(cached.data)) {
        return {
          words: cached.data,
          cacheStatus: 'fresh',
          cachedAt: cached.cachedAt,
          expiresAt: cached.expiresAt,
          remainingMs: cached.remainingMs
        };
      }
    }

    const query = TOPIC_QUERIES[topicId] || topicId;
    try {
      const url = `https://api.datamuse.com/words?ml=${encodeURIComponent(query)}&md=dp&max=${limit + 12}`;
      const rawItems = await fetchJsonWithTimeout(url, 7000, fetcher);

      const candidates = (Array.isArray(rawItems) ? rawItems : [])
        .filter(item => item && item.word && Array.isArray(item.defs) && item.defs.length > 0)
        .filter(item => !existingWords.has(item.word.toLowerCase()))
        .slice(0, limit);

      const normalizedWords = [];
      for (const item of candidates) {
        const parsed = parseDatamuseDef(item.defs[0]);
        const viWord = await translateToVietnamese(item.word, fetcher);
        const slug = item.word.toLowerCase().replace(/[^a-z0-9]+/g, '_');
        normalizedWords.push({
          id: `api_topic_${topicId}_${slug}`,
          topic_id: topicId,
          word: item.word,
          ipa: '',
          part_of_speech: parsed.pos,
          meaning_vi: viWord || parsed.definition,
          explanation_vi: parsed.definition,
          usage_notes: 'Từ mở rộng tải từ Datamuse API và lưu trong Cache TTL.',
          collocations: [],
          examples: [
            {
              en: `This word "${item.word}" relates to the topic: ${parsed.definition}`,
              vi: viWord ? `Từ "${item.word}" (${viWord}) thuộc chủ đề này.` : parsed.definition
            }
          ]
        });
      }

      const saved = TTLCache.set(cacheKey, normalizedWords, ttlMs, {
        type: 'topic_pack',
        topicId,
        count: normalizedWords.length
      });

      return {
        words: normalizedWords,
        cacheStatus: 'network',
        cachedAt: saved.cachedAt,
        expiresAt: saved.expiresAt,
        remainingMs: saved.ttlMs
      };
    } catch (err) {
      const stale = TTLCache.get(cacheKey, { allowStale: true });
      if (stale && Array.isArray(stale.data)) {
        return {
          words: stale.data,
          cacheStatus: 'stale-offline',
          cachedAt: stale.cachedAt,
          expiresAt: stale.expiresAt,
          remainingMs: 0
        };
      }
      throw new Error(`Không tải được gói từ Online (${err.message}). Hãy kiểm tra kết nối mạng.`);
    }
  },

  getCachedTopicWords(topicIds = Object.keys(TOPIC_QUERIES)) {
    const collected = [];
    for (const topicId of topicIds) {
      const entry = TTLCache.get(`topic_pack:${topicId}`, { allowStale: true });
      if (entry && Array.isArray(entry.data)) {
        collected.push(...entry.data);
      }
    }
    return collected;
  }
};
