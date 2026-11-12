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
  isOnline() {
    if (typeof navigator !== 'undefined' && typeof navigator.onLine === 'boolean') {
      return navigator.onLine;
    }
    return true;
  },

  async lookupWord(rawWord, { ttlMs = DEFAULT_TTL_MS, forceRefresh = false, fetcher = globalThis.fetch } = {}) {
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

      const normalized = {
        id: `api_dict_${cleanWord.replace(/[^a-z0-9]+/g, '_')}`,
        topic_id: 'daily_life',
        word: first.word || cleanWord,
        ipa: first.phonetic || phoneticObj.text || '',
        part_of_speech: firstMeaning.partOfSpeech || 'word',
        meaning_vi: viWord || defEn,
        explanation_vi: viDef ? `${viDef} (${defEn})` : defEn,
        usage_notes: 'Dữ liệu tra cứu Online (Free Dictionary API), đã lưu vào bộ nhớ đệm TTL để dùng lại offline.',
        collocations: (firstMeaning.synonyms || []).slice(0, 4),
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
