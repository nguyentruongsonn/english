/**
 * Word Enrichment Engine (Offline-First + Online Hybrid TTL Cache)
 * Provides Synonyms (Đồng nghĩa), Antonyms (Trái nghĩa), Word Family (Họ từ),
 * and Memory Tips (Mẹo nhớ) for all vocabularies.
 */

import { TTLCache, DEFAULT_TTL_MS } from './cache.js';
import { removeVietnameseTones } from './api-vocab.js';

// Curated high-frequency antonym pairs (bidirectional)
const ANTONYM_PAIRS = [
  ['big', 'small'], ['large', 'small'], ['huge', 'tiny'], ['tall', 'short'], ['long', 'short'],
  ['high', 'low'], ['deep', 'shallow'], ['wide', 'narrow'], ['broad', 'narrow'], ['thick', 'thin'],
  ['heavy', 'light'], ['fast', 'slow'], ['quick', 'slow'], ['rapid', 'gradual'], ['early', 'late'],
  ['young', 'old'], ['new', 'old'], ['modern', 'ancient'], ['fresh', 'stale'], ['hot', 'cold'],
  ['warm', 'cool'], ['wet', 'dry'], ['clean', 'dirty'], ['bright', 'dark'], ['light', 'dark'],
  ['loud', 'quiet'], ['noisy', 'quiet'], ['hard', 'soft'], ['easy', 'difficult'], ['simple', 'complex'],
  ['clear', 'vague'], ['obvious', 'obscure'], ['rich', 'poor'], ['wealthy', 'poor'], ['cheap', 'expensive'],
  ['free', 'busy'], ['full', 'empty'], ['open', 'closed'], ['public', 'private'], ['safe', 'dangerous'],
  ['strong', 'weak'], ['healthy', 'sick'], ['happy', 'sad'], ['glad', 'upset'], ['cheerful', 'gloomy'],
  ['good', 'bad'], ['great', 'terrible'], ['positive', 'negative'], ['right', 'wrong'], ['true', 'false'],
  ['real', 'fake'], ['honest', 'dishonest'], ['polite', 'rude'], ['kind', 'cruel'], ['generous', 'stingy'],
  ['brave', 'cowardly'], ['calm', 'nervous'], ['patient', 'impatient'], ['confident', 'shy'],
  ['clever', 'stupid'], ['smart', 'foolish'], ['wise', 'foolish'], ['active', 'passive'], ['lazy', 'hardworking'],
  ['diligent', 'lazy'], ['careful', 'careless'], ['useful', 'useless'], ['helpful', 'helpless'],
  ['important', 'trivial'], ['major', 'minor'], ['primary', 'secondary'], ['common', 'rare'],
  ['usual', 'unusual'], ['normal', 'abnormal'], ['regular', 'irregular'], ['frequent', 'occasional'],
  ['permanent', 'temporary'], ['constant', 'variable'], ['stable', 'unstable'], ['flexible', 'rigid'],
  ['strict', 'lenient'], ['formal', 'informal'], ['official', 'unofficial'], ['legal', 'illegal'],
  ['valid', 'invalid'], ['logical', 'illogical'], ['possible', 'impossible'], ['probable', 'improbable'],
  ['certain', 'uncertain'], ['sure', 'unsure'], ['aware', 'unaware'], ['willing', 'unwilling'],
  ['able', 'unable'], ['capable', 'incapable'], ['available', 'unavailable'], ['visible', 'invisible'],
  ['accurate', 'inaccurate'], ['adequate', 'inadequate'], ['appropriate', 'inappropriate'],
  ['efficient', 'inefficient'], ['effective', 'ineffective'], ['sufficient', 'insufficient'],
  ['convenient', 'inconvenient'], ['comfortable', 'uncomfortable'], ['pleasant', 'unpleasant'],
  ['popular', 'unpopular'], ['successful', 'unsuccessful'], ['fortunate', 'unfortunate'],
  ['necessary', 'unnecessary'], ['reasonable', 'unreasonable'], ['reliable', 'unreliable'],
  ['responsible', 'irresponsible'], ['relevant', 'irrelevant'], ['dependent', 'independent'],
  ['direct', 'indirect'], ['complete', 'incomplete'], ['correct', 'incorrect'], ['equal', 'unequal'],
  ['fair', 'unfair'], ['friendly', 'unfriendly'], ['happy', 'unhappy'], ['lucky', 'unlucky'],
  ['natural', 'artificial'], ['domestic', 'foreign'], ['local', 'global'], ['urban', 'rural'],
  ['internal', 'external'], ['inner', 'outer'], ['upper', 'lower'], ['front', 'back'],
  ['top', 'bottom'], ['inside', 'outside'], ['above', 'below'], ['before', 'after'],
  ['first', 'last'], ['initial', 'final'], ['start', 'finish'], ['begin', 'end'],
  ['open', 'close'], ['enter', 'exit'], ['arrive', 'depart'], ['come', 'go'],
  ['give', 'take'], ['buy', 'sell'], ['borrow', 'lend'], ['spend', 'save'],
  ['win', 'lose'], ['succeed', 'fail'], ['pass', 'fail'], ['accept', 'reject'],
  ['agree', 'disagree'], ['approve', 'disapprove'], ['allow', 'forbid'], ['permit', 'prohibit'],
  ['encourage', 'discourage'], ['praise', 'criticize'], ['reward', 'punish'], ['love', 'hate'],
  ['like', 'dislike'], ['trust', 'distrust'], ['remember', 'forget'], ['know', 'ignore'],
  ['increase', 'decrease'], ['rise', 'fall'], ['grow', 'shrink'], ['expand', 'contract'],
  ['improve', 'worsen'], ['strengthen', 'weaken'], ['build', 'destroy'], ['create', 'destroy'],
  ['connect', 'disconnect'], ['attach', 'detach'], ['include', 'exclude'], ['combine', 'separate'],
  ['appear', 'disappear'], ['show', 'hide'], ['reveal', 'conceal'], ['find', 'lose'],
  ['keep', 'discard'], ['protect', 'harm'], ['attack', 'defend'], ['push', 'pull'],
  ['raise', 'lower'], ['lift', 'drop'], ['stand', 'sit'], ['wake', 'sleep'],
  ['live', 'die'], ['laugh', 'cry'], ['smile', 'frown'], ['ask', 'answer'],
  ['question', 'answer'], ['problem', 'solution'], ['cause', 'effect'], ['success', 'failure'],
  ['victory', 'defeat'], ['profit', 'loss'], ['income', 'expense'], ['supply', 'demand'],
  ['import', 'export'], ['employer', 'employee'], ['master', 'servant'], ['friend', 'enemy'],
  ['ally', 'opponent'], ['peace', 'war'], ['safety', 'danger'], ['hope', 'despair'],
  ['joy', 'sorrow'], ['strength', 'weakness'], ['advantage', 'disadvantage'], ['benefit', 'drawback'],
  ['similarity', 'difference'], ['majority', 'minority'], ['maximum', 'minimum'], ['optimism', 'pessimism'],
  ['abundance', 'scarcity'], ['shortage', 'surplus'], ['poverty', 'wealth'], ['freedom', 'captivity'],
  ['always', 'never'], ['often', 'seldom'], ['usually', 'rarely'], ['here', 'there'],
  ['near', 'far'], ['together', 'apart'], ['forward', 'backward'], ['upward', 'downward'],
  ['optimistic', 'pessimistic'], ['generous', 'selfish'], ['humble', 'arrogant'], ['modest', 'boastful'],
  ['mature', 'immature'], ['guilty', 'innocent'], ['mandatory', 'optional'], ['compulsory', 'voluntary'],
  ['scarce', 'abundant'], ['plentiful', 'scarce'], ['fragile', 'sturdy'], ['rough', 'smooth'],
  ['sharp', 'blunt'], ['tight', 'loose'], ['vertical', 'horizontal'], ['abstract', 'concrete'],
  ['subjective', 'objective'], ['theoretical', 'practical'], ['active', 'inactive'], ['exact', 'approximate'],
  ['ancient', 'modern'], ['gradual', 'sudden'], ['brief', 'lengthy'], ['concise', 'wordy'],
  ['procrastinate', 'expedite'], ['postpone', 'advance'], ['delay', 'hasten'], ['accelerate', 'decelerate']
];

// Curated word families for irregular / non-obvious stems
const CURATED_FAMILIES = [
  ['succeed', 'success', 'successful', 'successfully', 'unsuccessful'],
  ['decide', 'decision', 'decisive', 'indecisive'],
  ['create', 'creation', 'creative', 'creativity', 'creator'],
  ['produce', 'product', 'production', 'productive', 'productivity', 'producer'],
  ['consume', 'consumer', 'consumption'],
  ['economy', 'economic', 'economical', 'economist', 'economize'],
  ['educate', 'education', 'educational', 'educator', 'educated'],
  ['communicate', 'communication', 'communicative'],
  ['develop', 'development', 'developer', 'developing', 'developed'],
  ['manage', 'management', 'manager', 'manageable'],
  ['invest', 'investment', 'investor'],
  ['employ', 'employee', 'employer', 'employment', 'unemployment', 'unemployed'],
  ['compete', 'competition', 'competitive', 'competitor'],
  ['inform', 'information', 'informative', 'informed'],
  ['solve', 'solution', 'solvable'],
  ['explain', 'explanation', 'explanatory'],
  ['describe', 'description', 'descriptive'],
  ['believe', 'belief', 'believable', 'unbelievable'],
  ['choose', 'choice'],
  ['live', 'life', 'alive', 'lively', 'living'],
  ['die', 'death', 'dead', 'deadly'],
  ['grow', 'growth'],
  ['know', 'knowledge', 'knowledgeable', 'known', 'unknown'],
  ['think', 'thought', 'thoughtful', 'thoughtless'],
  ['speak', 'speech', 'speaker'],
  ['strong', 'strength', 'strengthen'],
  ['long', 'length', 'lengthen'],
  ['wide', 'width', 'widen'],
  ['deep', 'depth', 'deepen'],
  ['high', 'height', 'heighten'],
  ['broad', 'breadth', 'broaden'],
  ['able', 'ability', 'unable', 'enable', 'disable', 'disability'],
  ['act', 'action', 'active', 'activity', 'activate', 'actor', 'actress', 'inactive'],
  ['apply', 'application', 'applicant', 'applicable'],
  ['attract', 'attraction', 'attractive', 'unattractive'],
  ['benefit', 'beneficial', 'beneficiary'],
  ['compare', 'comparison', 'comparative'],
  ['confident', 'confidence', 'confidently'],
  ['consider', 'consideration', 'considerate', 'considerable'],
  ['construct', 'construction', 'constructive'],
  ['contribute', 'contribution', 'contributor'],
  ['convenient', 'convenience', 'inconvenient', 'inconvenience'],
  ['cooperate', 'cooperation', 'cooperative'],
  ['critic', 'critical', 'criticism', 'criticize'],
  ['culture', 'cultural', 'multicultural'],
  ['danger', 'dangerous', 'endanger'],
  ['depend', 'dependence', 'dependent', 'independent', 'independence'],
  ['differ', 'difference', 'different', 'differently'],
  ['effect', 'effective', 'effectively', 'ineffective', 'effectiveness'],
  ['efficient', 'efficiency', 'inefficient', 'efficiently'],
  ['emotion', 'emotional', 'emotionally'],
  ['energy', 'energetic'],
  ['environment', 'environmental', 'environmentalist'],
  ['equal', 'equality', 'equally', 'unequal', 'inequality'],
  ['excel', 'excellence', 'excellent'],
  ['exist', 'existence', 'existing'],
  ['expect', 'expectation', 'unexpected', 'expected'],
  ['expense', 'expensive', 'inexpensive'],
  ['experience', 'experienced', 'inexperienced'],
  ['express', 'expression', 'expressive'],
  ['fail', 'failure'],
  ['fame', 'famous'],
  ['finance', 'financial', 'financially'],
  ['flexible', 'flexibility', 'inflexible'],
  ['fluent', 'fluency', 'fluently'],
  ['fortune', 'fortunate', 'unfortunate', 'fortunately', 'unfortunately'],
  ['free', 'freedom', 'freely'],
  ['generous', 'generosity'],
  ['globe', 'global', 'globalization', 'globally'],
  ['govern', 'government', 'governor'],
  ['health', 'healthy', 'unhealthy'],
  ['history', 'historic', 'historical', 'historian'],
  ['honest', 'honesty', 'dishonest', 'honestly'],
  ['imagine', 'imagination', 'imaginative'],
  ['impress', 'impression', 'impressive'],
  ['include', 'inclusion', 'inclusive'],
  ['industry', 'industrial', 'industrialize'],
  ['influence', 'influential'],
  ['innovate', 'innovation', 'innovative'],
  ['inspire', 'inspiration', 'inspiring', 'inspired'],
  ['intelligent', 'intelligence'],
  ['intend', 'intention', 'intentional'],
  ['introduce', 'introduction', 'introductory'],
  ['invent', 'invention', 'inventor'],
  ['invite', 'invitation'],
  ['memory', 'memorize', 'memorable'],
  ['motivate', 'motivation', 'motivated', 'motivating'],
  ['nation', 'national', 'international', 'nationality'],
  ['nature', 'natural', 'naturally', 'unnatural'],
  ['necessary', 'necessity', 'unnecessary', 'necessarily'],
  ['negotiate', 'negotiation', 'negotiator'],
  ['obey', 'obedience', 'obedient', 'disobey'],
  ['observe', 'observation', 'observer'],
  ['occupy', 'occupation', 'occupied'],
  ['operate', 'operation', 'operator', 'operational'],
  ['oppose', 'opposition', 'opposite'],
  ['organize', 'organization', 'organized', 'organizer'],
  ['origin', 'original', 'originally', 'originate'],
  ['participate', 'participation', 'participant'],
  ['patient', 'patience', 'impatient', 'patiently'],
  ['pay', 'payment', 'payable'],
  ['perform', 'performance', 'performer'],
  ['permit', 'permission'],
  ['person', 'personal', 'personality', 'personally'],
  ['persuade', 'persuasion', 'persuasive'],
  ['pollute', 'pollution', 'pollutant', 'polluted'],
  ['popular', 'popularity', 'unpopular'],
  ['possible', 'possibility', 'impossible', 'possibly'],
  ['practice', 'practical', 'impractical', 'practically'],
  ['predict', 'prediction', 'predictable', 'unpredictable'],
  ['prefer', 'preference', 'preferable'],
  ['prepare', 'preparation', 'prepared'],
  ['present', 'presentation', 'presenter'],
  ['preserve', 'preservation'],
  ['prevent', 'prevention', 'preventive'],
  ['pride', 'proud', 'proudly'],
  ['private', 'privacy', 'privately'],
  ['probable', 'probability', 'probably', 'improbable'],
  ['profession', 'professional', 'professionally'],
  ['profit', 'profitable', 'unprofitable'],
  ['promote', 'promotion', 'promotional'],
  ['protect', 'protection', 'protective'],
  ['prove', 'proof'],
  ['provide', 'provision', 'provider'],
  ['publish', 'publication', 'publisher', 'public', 'publicity'],
  ['qualify', 'qualification', 'qualified', 'disqualify'],
  ['react', 'reaction'],
  ['real', 'reality', 'realize', 'realistic', 'really'],
  ['receive', 'reception', 'recipient', 'receipt'],
  ['recognize', 'recognition', 'recognizable'],
  ['recommend', 'recommendation'],
  ['recover', 'recovery'],
  ['reduce', 'reduction'],
  ['refer', 'reference'],
  ['reflect', 'reflection', 'reflective'],
  ['register', 'registration'],
  ['relate', 'relation', 'relationship', 'relative', 'related'],
  ['relax', 'relaxation', 'relaxed', 'relaxing'],
  ['rely', 'reliable', 'reliability', 'unreliable'],
  ['renew', 'renewable', 'renewal'],
  ['repeat', 'repetition', 'repetitive'],
  ['replace', 'replacement', 'replaceable'],
  ['represent', 'representation', 'representative'],
  ['require', 'requirement'],
  ['reserve', 'reservation'],
  ['reside', 'residence', 'resident', 'residential'],
  ['resist', 'resistance', 'resistant'],
  ['resolve', 'resolution'],
  ['respond', 'response', 'responsible', 'responsibility', 'irresponsible'],
  ['restrict', 'restriction', 'restrictive'],
  ['retire', 'retirement', 'retired'],
  ['revise', 'revision'],
  ['safe', 'safety', 'safely', 'unsafe'],
  ['satisfy', 'satisfaction', 'satisfactory', 'satisfied', 'dissatisfied'],
  ['science', 'scientific', 'scientist'],
  ['secure', 'security', 'insecure'],
  ['select', 'selection', 'selective'],
  ['sense', 'sensitive', 'sensible', 'nonsense'],
  ['separate', 'separation', 'separately'],
  ['serve', 'service', 'servant'],
  ['sign', 'signature', 'significant', 'significance', 'significantly'],
  ['silent', 'silence', 'silently'],
  ['similar', 'similarity', 'similarly'],
  ['simple', 'simplicity', 'simplify', 'simply'],
  ['social', 'society', 'socialize', 'socially'],
  ['special', 'specialist', 'specialize', 'especially'],
  ['stable', 'stability', 'unstable', 'stabilize'],
  ['submit', 'submission'],
  ['subscribe', 'subscription', 'subscriber'],
  ['suggest', 'suggestion'],
  ['summary', 'summarize'],
  ['supply', 'supplier'],
  ['support', 'supportive', 'supporter'],
  ['survive', 'survival', 'survivor'],
  ['suspect', 'suspicion', 'suspicious'],
  ['sustain', 'sustainable', 'sustainability'],
  ['symbol', 'symbolic', 'symbolize'],
  ['sympathy', 'sympathetic'],
  ['system', 'systematic'],
  ['technology', 'technological'],
  ['tend', 'tendency'],
  ['theory', 'theoretical'],
  ['threat', 'threaten', 'threatening'],
  ['tolerate', 'tolerance', 'tolerant'],
  ['tour', 'tourist', 'tourism'],
  ['tradition', 'traditional', 'traditionally'],
  ['transform', 'transformation'],
  ['translate', 'translation', 'translator'],
  ['transport', 'transportation'],
  ['treat', 'treatment'],
  ['true', 'truth', 'truly'],
  ['understand', 'understanding', 'misunderstand'],
  ['unite', 'union', 'unity', 'united'],
  ['urgent', 'urgency', 'urgently'],
  ['value', 'valuable', 'invaluable', 'evaluate', 'evaluation'],
  ['vary', 'variety', 'various', 'variable'],
  ['violent', 'violence', 'violently'],
  ['vision', 'visual', 'visualize'],
  ['volunteer', 'voluntary'],
  ['warm', 'warmth', 'warmly'],
  ['weak', 'weakness', 'weaken'],
  ['wealth', 'wealthy'],
  ['weigh', 'weight'],
  ['wise', 'wisdom', 'wisely'],
  ['young', 'youth', 'youthful']
];

// Prefix & Suffix rules for generating helpful Vietnamese memory tips
const PREFIX_TIPS = [
  { p: 'un', meaning: 'không / phủ định' },
  { p: 'dis', meaning: 'không / ngược lại / tách rời' },
  { p: 'mis', meaning: 'sai / nhầm lẫn' },
  { p: 're', meaning: 'lại / lặp lại' },
  { p: 'pre', meaning: 'trước' },
  { p: 'post', meaning: 'sau' },
  { p: 'over', meaning: 'quá mức / vượt lên' },
  { p: 'under', meaning: 'dưới / chưa đủ' },
  { p: 'inter', meaning: 'giữa / liên kết' },
  { p: 'trans', meaning: 'xuyên qua / chuyển đổi' },
  { p: 'sub', meaning: 'dưới / phụ' },
  { p: 'super', meaning: 'siêu / vượt trội' },
  { p: 'anti', meaning: 'chống lại' },
  { p: 'auto', meaning: 'tự động / bản thân' },
  { p: 'multi', meaning: 'đa / nhiều' },
  { p: 'micro', meaning: 'siêu nhỏ' },
  { p: 'macro', meaning: 'vĩ mô / lớn' },
  { p: 'out', meaning: 'vượt qua / bên ngoài' },
  { p: 'co', meaning: 'cùng nhau / hợp tác' },
  { p: 'pro', meaning: 'ủng hộ / về phía trước' },
  { p: 'non', meaning: 'không / phi' },
  { p: 'in', meaning: 'không / bên trong' },
  { p: 'im', meaning: 'không / bên trong' },
  { p: 'il', meaning: 'không (đứng trước l)' },
  { p: 'ir', meaning: 'không (đứng trước r)' }
];

const SUFFIX_TIPS = [
  { s: 'tion', meaning: 'danh từ chỉ hành động/trạng thái' },
  { s: 'sion', meaning: 'danh từ chỉ hành động/trạng thái' },
  { s: 'ment', meaning: 'danh từ chỉ kết quả/quá trình' },
  { s: 'ness', meaning: 'danh từ chỉ tính chất/trạng thái' },
  { s: 'ity', meaning: 'danh từ trừu tượng' },
  { s: 'ance', meaning: 'danh từ chỉ trạng thái/hành động' },
  { s: 'ence', meaning: 'danh từ chỉ trạng thái/hành động' },
  { s: 'able', meaning: 'tính từ nghĩa là "có thể..."' },
  { s: 'ible', meaning: 'tính từ nghĩa là "có thể..."' },
  { s: 'less', meaning: 'tính từ nghĩa là "không có..."' },
  { s: 'ful', meaning: 'tính từ nghĩa là "đầy / nhiều..."' },
  { s: 'ous', meaning: 'tính từ chỉ tính chất' },
  { s: 'ive', meaning: 'tính từ chỉ xu hướng/tính chất' },
  { s: 'ize', meaning: 'động từ nghĩa là "làm cho trở thành..."' },
  { s: 'ise', meaning: 'động từ nghĩa là "làm cho trở thành..."' },
  { s: 'ify', meaning: 'động từ nghĩa là "làm cho..."' },
  { s: 'ist', meaning: 'danh từ chỉ người theo nghề/chuyên gia' },
  { s: 'ism', meaning: 'danh từ chỉ chủ nghĩa/học thuyết' },
  { s: 'ly', meaning: 'trạng từ chỉ cách thức' }
];

const DERIVATIONAL_SUFFIXES = [
  'ization', 'isation', 'ational', 'iveness', 'fulness', 'lessnes', 'ability', 'ibility',
  'ically', 'ingly', 'edly', 'ment', 'ness', 'tion', 'sion', 'ance', 'ence',
  'able', 'ible', 'ship', 'hood', 'less', 'ward', 'wise', 'like', 'ical',
  'ful', 'ous', 'ive', 'ize', 'ise', 'ify', 'ist', 'ism', 'ate', 'ant', 'ent',
  'ary', 'ory', 'ity', 'ing', 'est', 'ish', 'al', 'ic', 'ly', 'er', 'or', 'ed', 'en', 'y'
];

const NEGATIVE_PREFIXES = ['un', 'in', 'im', 'il', 'ir', 'dis', 'non', 'mis'];

// Build fast bidirectional antonym map
const ANTONYM_MAP = new Map();
for (const [a, b] of ANTONYM_PAIRS) {
  if (!ANTONYM_MAP.has(a)) ANTONYM_MAP.set(a, new Set());
  if (!ANTONYM_MAP.has(b)) ANTONYM_MAP.set(b, new Set());
  ANTONYM_MAP.get(a).add(b);
  ANTONYM_MAP.get(b).add(a);
}

// Build curated family map: word -> Set of family words
const CURATED_FAMILY_MAP = new Map();
for (const group of CURATED_FAMILIES) {
  const set = new Set(group);
  for (const w of group) {
    if (!CURATED_FAMILY_MAP.has(w)) {
      CURATED_FAMILY_MAP.set(w, new Set(set));
    } else {
      for (const item of set) CURATED_FAMILY_MAP.get(w).add(item);
    }
  }
}

function isSimpleEnglishWord(word = '') {
  return /^[a-z]{3,24}$/i.test(String(word || '').trim());
}

function computeStem(word = '') {
  let w = String(word || '').trim().toLowerCase();
  if (!isSimpleEnglishWord(w)) return '';

  // Strip common negative prefix only if remainder is >= 4 chars
  for (const pre of ['un', 'dis', 'mis', 'non']) {
    if (w.startsWith(pre) && w.length - pre.length >= 4) {
      w = w.slice(pre.length);
      break;
    }
  }

  // Strip up to 2 derivational suffixes
  for (let pass = 0; pass < 2; pass++) {
    let stripped = false;
    for (const suf of DERIVATIONAL_SUFFIXES) {
      if (w.endsWith(suf) && w.length - suf.length >= 4) {
        w = w.slice(0, -suf.length);
        // Handle doubled trailing consonant (e.g. "runn" -> "run")
        if (w.length >= 4 && w[w.length - 1] === w[w.length - 2] && !/[lsf]/.test(w[w.length - 1])) {
          w = w.slice(0, -1);
        }
        // Handle trailing 'i' from 'y' (e.g. "happi" -> "happ")
        if (w.endsWith('i') && w.length >= 4) {
          w = w.slice(0, -1);
        }
        stripped = true;
        break;
      }
    }
    if (!stripped) break;
  }

  // Drop trailing silent 'e' if stem is >= 4 chars
  if (w.endsWith('e') && w.length >= 4) {
    w = w.slice(0, -1);
  }
  return w.length >= 4 ? w : '';
}

function formatPosShort(pos = '') {
  const p = String(pos || '').toLowerCase();
  if (p.includes('noun') && p.includes('verb')) return 'n/v';
  if (p.includes('noun')) return 'n';
  if (p.includes('verb') && !p.includes('adverb')) return 'v';
  if (p.includes('adjective') || p === 'adj') return 'adj';
  if (p.includes('adverb') || p === 'adv') return 'adv';
  if (p.includes('preposition')) return 'prep';
  if (p.includes('conjunction')) return 'conj';
  return p.slice(0, 4) || 'w';
}

async function fetchJsonWithTimeout(url, timeoutMs = 4500, fetcher = globalThis.fetch) {
  if (typeof fetcher !== 'function') throw new Error('Fetch unavailable');
  const controller = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const timer = controller ? setTimeout(() => controller.abort(), timeoutMs) : null;
  try {
    const res = await fetcher(url, controller ? { signal: controller.signal } : undefined);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    return await res.json();
  } finally {
    if (timer) clearTimeout(timer);
  }
}

async function translateEnToVi(text, fetcher = globalThis.fetch) {
  const clean = String(text || '').trim();
  if (!clean) return '';
  const key = `tr_vi:${clean.toLowerCase().slice(0, 140)}`;
  const cached = TTLCache.get(key, { allowStale: true });
  if (cached && typeof cached.data === 'string' && cached.data) {
    return cached.data;
  }
  try {
    const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(clean.slice(0, 260))}&langpair=en|vi`;
    const data = await fetchJsonWithTimeout(url, 4000, fetcher);
    const translated = data?.responseData?.translatedText;
    if (translated && typeof translated === 'string' && !translated.toUpperCase().includes('MYMEMORY WARNING')) {
      const result = translated.trim();
      TTLCache.set(key, result, 7 * 24 * 60 * 60 * 1000, { type: 'tr_vi' });
      return result;
    }
  } catch {
    // Graceful offline fallback
  }
  return '';
}

function inferLevelBadge(wordObj) {
  if (!wordObj) return '';
  if (wordObj.level) return String(wordObj.level).toUpperCase();
  const tid = String(wordObj.topic_id || '').toLowerCase();
  const m = tid.match(/oxford_(a1|a2|b1|b2|c1|c2)/i);
  if (m) return m[1].toUpperCase();
  if (tid.startsWith('ielts_')) return 'IELTS';
  if (tid.startsWith('toeic_')) return 'TOEIC';
  return '';
}

export const WordEnrichment = {
  wordMap: new Map(),
  wordEntriesMap: new Map(),
  stemGroups: new Map(),
  meaningGroups: new Map(),
  initialized: false,

  init(vocabularies = []) {
    this.wordMap.clear();
    this.wordEntriesMap.clear();
    this.stemGroups.clear();
    this.meaningGroups.clear();

    if (!Array.isArray(vocabularies)) return;

    for (const v of vocabularies) {
      if (!v || !v.word) continue;
      if (String(v.topic_id || '').startsWith('grammar')) continue;

      const lower = String(v.word).trim().toLowerCase();
      if (!lower) continue;

      if (!this.wordMap.has(lower)) {
        this.wordMap.set(lower, v);
      }
      if (!this.wordEntriesMap.has(lower)) {
        this.wordEntriesMap.set(lower, []);
      }
      this.wordEntriesMap.get(lower).push(v);

      if (isSimpleEnglishWord(lower)) {
        const stem = computeStem(lower);
        if (stem) {
          if (!this.stemGroups.has(stem)) this.stemGroups.set(stem, []);
          const arr = this.stemGroups.get(stem);
          if (!arr.some(item => item.word.toLowerCase() === lower)) {
            arr.push(v);
          }
        }
      }

      // Index normalized Vietnamese meaning segments for offline synonym matching
      const rawMeaning = String(v.meaning_vi || '').replace(/\([^)]*\)/g, '');
      const segments = rawMeaning.split(/[,;\/]+/).map(s => removeVietnameseTones(s)).filter(s => s.length >= 4 && s.length <= 28);
      for (const seg of segments) {
        if (!this.meaningGroups.has(seg)) this.meaningGroups.set(seg, []);
        const list = this.meaningGroups.get(seg);
        if (list.length < 12 && !list.some(item => item.word.toLowerCase() === lower)) {
          list.push(v);
        }
      }
    }

    this.initialized = true;
  },

  lookupLocalWord(wordStr = '') {
    return this.wordMap.get(String(wordStr || '').trim().toLowerCase()) || null;
  },

  resolveMeaningVi(wordStr = '', fallbackMeaning = '') {
    const clean = String(wordStr || '').trim().toLowerCase();
    if (!clean) return fallbackMeaning || '';
    const local = this.wordMap.get(clean);
    if (local?.meaning_vi) return local.meaning_vi;
    if (fallbackMeaning) return fallbackMeaning;
    const trCached = TTLCache.get(`tr_vi:${clean}`, { allowStale: true });
    if (trCached && typeof trCached.data === 'string' && trCached.data) {
      return trCached.data;
    }
    return '';
  },

  getWordFamily(wordObj) {
    if (!wordObj || !wordObj.word) return [];
    if (String(wordObj.topic_id || '').startsWith('grammar')) return [];

    const selfLower = String(wordObj.word).trim().toLowerCase();
    const resultMap = new Map();

    const addEntry = (wStr, pos = '', meaning = '') => {
      const clean = String(wStr || '').trim();
      const key = clean.toLowerCase();
      if (!clean || key === selfLower || resultMap.has(key)) return;
      const local = this.wordMap.get(key);
      resultMap.set(key, {
        word: local?.word || clean,
        pos: formatPosShort(local?.part_of_speech || pos),
        meaning_vi: this.resolveMeaningVi(key, meaning)
      });
    };

    // 1. Explicit word_family on object (string[] or {word, pos, meaning_vi}[])
    if (Array.isArray(wordObj.word_family)) {
      for (const item of wordObj.word_family) {
        if (typeof item === 'string') {
          addEntry(item);
        } else if (item && item.word) {
          addEntry(item.word, item.pos || item.part_of_speech, item.meaning_vi);
        }
      }
    }

    // 2. Curated irregular/academic families
    const curated = CURATED_FAMILY_MAP.get(selfLower);
    if (curated) {
      for (const w of curated) {
        if (w !== selfLower) addEntry(w);
      }
    }

    // 3. Offline stem-group matches from local 8,384 vocabularies
    if (isSimpleEnglishWord(selfLower)) {
      const stem = computeStem(selfLower);
      const group = stem ? this.stemGroups.get(stem) : null;
      if (group && group.length > 1) {
        for (const candidate of group) {
          const cLower = candidate.word.toLowerCase();
          if (cLower !== selfLower && !resultMap.has(cLower)) {
            // Avoid false positives by checking shared 4-char prefix (after ignoring negative prefix)
            const stripPre = (s) => {
              for (const pre of ['un', 'dis', 'mis', 'non', 'in', 'im']) {
                if (s.startsWith(pre) && s.length - pre.length >= 4) return s.slice(pre.length);
              }
              return s;
            };
            if (stripPre(selfLower).slice(0, 4) === stripPre(cLower).slice(0, 4)) {
              addEntry(candidate.word, candidate.part_of_speech, candidate.meaning_vi);
            }
          }
        }
      }
    }

    return Array.from(resultMap.values()).slice(0, 8);
  },

  getOfflineSynonyms(wordObj) {
    if (!wordObj || !wordObj.word) return [];
    if (String(wordObj.topic_id || '').startsWith('grammar')) return [];

    const selfLower = String(wordObj.word).trim().toLowerCase();
    const seen = new Set([selfLower]);
    const results = [];

    const pushWord = (wStr) => {
      const clean = String(wStr || '').trim();
      const key = clean.toLowerCase();
      if (!clean || seen.has(key)) return;
      seen.add(key);
      const local = this.wordMap.get(key);
      results.push({
        word: local?.word || clean,
        meaning_vi: this.resolveMeaningVi(key)
      });
    };

    // 1. Explicit synonyms array
    if (Array.isArray(wordObj.synonyms)) {
      wordObj.synonyms.forEach(pushWord);
    }

    // 2. Cached online synonyms if previously fetched
    const cached = TTLCache.get(`rel:${selfLower}`, { allowStale: true });
    if (cached?.data?.synonyms) {
      cached.data.synonyms.forEach(pushWord);
    }

    // 3. Offline Vietnamese meaning overlap in local 8,384 words
    const rawMeaning = String(wordObj.meaning_vi || '').replace(/\([^)]*\)/g, '');
    const segments = rawMeaning.split(/[,;\/]+/).map(s => removeVietnameseTones(s)).filter(s => s.length >= 4 && s.length <= 28);
    const selfStem = computeStem(selfLower);

    for (const seg of segments) {
      const group = this.meaningGroups.get(seg);
      if (!group) continue;
      for (const candidate of group) {
        const cLower = candidate.word.toLowerCase();
        // Exclude same word family from synonyms
        if (selfStem && computeStem(cLower) === selfStem) continue;
        pushWord(candidate.word);
        if (results.length >= 6) break;
      }
      if (results.length >= 6) break;
    }

    return results.slice(0, 6);
  },

  getOfflineAntonyms(wordObj) {
    if (!wordObj || !wordObj.word) return [];
    if (String(wordObj.topic_id || '').startsWith('grammar')) return [];

    const selfLower = String(wordObj.word).trim().toLowerCase();
    const seen = new Set([selfLower]);
    const results = [];

    const pushWord = (wStr) => {
      const clean = String(wStr || '').trim();
      const key = clean.toLowerCase();
      if (!clean || seen.has(key)) return;
      seen.add(key);
      const local = this.wordMap.get(key);
      results.push({
        word: local?.word || clean,
        meaning_vi: this.resolveMeaningVi(key)
      });
    };

    // 1. Explicit antonyms array
    if (Array.isArray(wordObj.antonyms)) {
      wordObj.antonyms.forEach(pushWord);
    }

    // 2. Cached online antonyms
    const cached = TTLCache.get(`rel:${selfLower}`, { allowStale: true });
    if (cached?.data?.antonyms) {
      cached.data.antonyms.forEach(pushWord);
    }

    // 3. Curated antonym dictionary
    const curated = ANTONYM_MAP.get(selfLower);
    if (curated) {
      for (const ant of curated) pushWord(ant);
    }

    // 4. Prefix negation check against local vocabularies (e.g. happy <-> unhappy, useful <-> useless)
    if (isSimpleEnglishWord(selfLower)) {
      for (const pre of NEGATIVE_PREFIXES) {
        const prefixed = pre + selfLower;
        if (this.wordMap.has(prefixed)) pushWord(prefixed);
        if (selfLower.startsWith(pre) && selfLower.length - pre.length >= 4) {
          const base = selfLower.slice(pre.length);
          if (this.wordMap.has(base)) pushWord(base);
        }
      }
      if (selfLower.endsWith('ful')) {
        const opp = selfLower.slice(0, -3) + 'less';
        if (this.wordMap.has(opp)) pushWord(opp);
      } else if (selfLower.endsWith('less')) {
        const opp = selfLower.slice(0, -4) + 'ful';
        if (this.wordMap.has(opp)) pushWord(opp);
      }
    }

    return results.slice(0, 6);
  },

  getSensesSync(wordObj) {
    if (!wordObj || !wordObj.word) return [];
    if (String(wordObj.topic_id || '').startsWith('grammar')) return [];

    const selfLower = String(wordObj.word).trim().toLowerCase();
    const senses = [];
    const seenDefKeys = new Set();

    const pushSense = (s) => {
      if (!s || (!s.definition_vi && !s.definition_en)) return;
      const key = removeVietnameseTones(s.definition_vi || s.definition_en).slice(0, 60);
      if (key && seenDefKeys.has(key)) return;
      if (key) seenDefKeys.add(key);
      senses.push({
        level: s.level || '',
        pos: s.pos || '',
        definition_vi: s.definition_vi || '',
        definition_en: s.definition_en || '',
        structure: s.structure || '',
        examples: Array.isArray(s.examples) ? s.examples.filter(e => e && e.en) : []
      });
    };

    // 1. Explicit senses array on wordObj if provided
    if (Array.isArray(wordObj.senses)) {
      wordObj.senses.forEach(pushSense);
    }

    // 2. Primary sense from current wordObj (showing ALL examples & collocations as structure)
    const primaryStructure = Array.isArray(wordObj.collocations) && wordObj.collocations.length > 0
      ? wordObj.collocations.slice(0, 3).join(' • ')
      : '';
    pushSense({
      level: inferLevelBadge(wordObj),
      pos: formatPosShort(wordObj.part_of_speech),
      definition_vi: wordObj.explanation_vi || wordObj.meaning_vi || '',
      structure: primaryStructure,
      examples: Array.isArray(wordObj.examples) ? wordObj.examples : []
    });

    // 3. Merge other local entries of the exact same word (e.g. different meanings / POS across topics)
    const otherEntries = this.wordEntriesMap.get(selfLower) || [];
    for (const other of otherEntries) {
      if (other.id === wordObj.id) continue;
      const otherDef = other.explanation_vi || other.meaning_vi || '';
      const otherStruct = Array.isArray(other.collocations) && other.collocations.length > 0
        ? other.collocations.slice(0, 3).join(' • ')
        : '';
      pushSense({
        level: inferLevelBadge(other),
        pos: formatPosShort(other.part_of_speech),
        definition_vi: otherDef,
        structure: otherStruct,
        examples: Array.isArray(other.examples) ? other.examples : []
      });
    }

    // 4. Merge cached online detailed senses (from Free Dictionary API + Vietnamese translation)
    const cachedSenses = TTLCache.get(`senses:${selfLower}`, { allowStale: true });
    if (cachedSenses && Array.isArray(cachedSenses.data)) {
      cachedSenses.data.forEach(pushSense);
    }

    return senses.slice(0, 5);
  },

  getMemoryTip(wordObj, family = [], synonyms = [], antonyms = []) {
    if (!wordObj || !wordObj.word) return '';
    if (wordObj.memory_tip && String(wordObj.memory_tip).trim()) {
      return String(wordObj.memory_tip).trim();
    }
    if (String(wordObj.topic_id || '').startsWith('grammar')) return '';

    const w = String(wordObj.word).trim();
    const pos = String(wordObj.part_of_speech || '').toLowerCase();
    const tips = [];

    // 1. Practical usage note (when to use, grammar structure, prepositions)
    const rawUsage = String(wordObj.usage_notes || '').trim();
    if (rawUsage && !rawUsage.includes('Dữ liệu tra cứu Online') && !rawUsage.includes('chỉnh sửa ghi chú')) {
      tips.push(rawUsage);
    }

    // 2. Part-of-speech & collocation usage warning
    if (pos.includes('noun') && pos.includes('verb')) {
      tips.push(`"${w}" dùng được cả làm danh từ lẫn động từ — chú ý vị trí trong câu để dịch đúng nghĩa.`);
    } else if (Array.isArray(wordObj.collocations) && wordObj.collocations.length > 0 && tips.length === 0) {
      tips.push(`Thường đi theo cụm tự nhiên: "${wordObj.collocations.slice(0, 2).join('", "')}" (nên học cả cụm thay vì dịch từng từ rời).`);
    }

    // 3. Contrast with antonym or distinguish with synonym
    if (antonyms.length > 0 && tips.length < 2) {
      const ant = antonyms[0];
      const antVi = ant.meaning_vi ? ` (${ant.meaning_vi})` : '';
      tips.push(`Chú ý nghĩa trái ngược với "${ant.word}"${antVi}.`);
    } else if (synonyms.length > 0 && tips.length < 2) {
      const syn = synonyms[0];
      const synVi = syn.meaning_vi ? ` (${syn.meaning_vi})` : '';
      tips.push(`Có thể thay thế linh hoạt bằng "${syn.word}"${synVi} tùy ngữ cảnh.`);
    }

    // 4. Fallback: word-family / prefix-suffix cue if still empty
    if (tips.length === 0) {
      const lower = w.toLowerCase();
      if (isSimpleEnglishWord(lower)) {
        for (const { p, meaning } of PREFIX_TIPS) {
          if (lower.startsWith(p) && lower.length - p.length >= 4) {
            const rest = lower.slice(p.length);
            if (this.wordMap.has(rest) || p.length >= 3) {
              tips.push(`Chú ý tiền tố "${p}-" (${meaning}) ghép với "${rest}".`);
              break;
            }
          }
        }
      }
      if (tips.length === 0 && family.length > 0) {
        const sample = family.slice(0, 2).map(f => `${f.word} (${f.pos})`).join(', ');
        tips.push(`Chú ý chia đúng từ loại theo vị trí câu: ${sample}.`);
      }
    }

    return tips.join(' ');
  },

  getEnrichmentSync(wordObj) {
    const family = this.getWordFamily(wordObj);
    const synonyms = this.getOfflineSynonyms(wordObj);
    const antonyms = this.getOfflineAntonyms(wordObj);
    const senses = this.getSensesSync(wordObj);
    const tip = this.getMemoryTip(wordObj, family, synonyms, antonyms);
    return { synonyms, antonyms, family, tip, senses };
  },

  async fetchOnlineRelations(wordObj, { ttlMs = DEFAULT_TTL_MS, fetcher = globalThis.fetch } = {}) {
    if (!wordObj || !wordObj.word) return null;
    if (String(wordObj.topic_id || '').startsWith('grammar')) return null;

    const cleanWord = String(wordObj.word).trim().toLowerCase();
    if (!isSimpleEnglishWord(cleanWord)) return null;

    const relCacheKey = `rel:${cleanWord}`;
    const sensesCacheKey = `senses:${cleanWord}`;
    const cachedRel = TTLCache.get(relCacheKey);
    const cachedSenses = TTLCache.get(sensesCacheKey);

    if (cachedRel?.fresh && cachedSenses?.fresh) {
      return this.getEnrichmentSync(wordObj);
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return null;
    }

    try {
      const [dictRes, synRes, antRes] = await Promise.all([
        cachedSenses?.fresh
          ? Promise.resolve(null)
          : fetchJsonWithTimeout(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cleanWord)}`, 5000, fetcher).catch(() => null),
        cachedRel?.fresh
          ? Promise.resolve(null)
          : fetchJsonWithTimeout(`https://api.datamuse.com/words?rel_syn=${encodeURIComponent(cleanWord)}&max=5`, 4000, fetcher).catch(() => []),
        cachedRel?.fresh
          ? Promise.resolve(null)
          : fetchJsonWithTimeout(`https://api.datamuse.com/words?rel_ant=${encodeURIComponent(cleanWord)}&max=5`, 4000, fetcher).catch(() => [])
      ]);

      // 1. Parse detailed senses (definitions + examples) from Free Dictionary API
      const dictSyn = [];
      const dictAnt = [];
      if (Array.isArray(dictRes) && dictRes.length > 0) {
        const rawCases = [];
        for (const entry of dictRes.slice(0, 2)) {
          for (const meaning of (entry.meanings || [])) {
            const posShort = formatPosShort(meaning.partOfSpeech);
            if (Array.isArray(meaning.synonyms)) dictSyn.push(...meaning.synonyms);
            if (Array.isArray(meaning.antonyms)) dictAnt.push(...meaning.antonyms);

            for (const def of (meaning.definitions || [])) {
              if (!def.definition) continue;
              if (Array.isArray(def.synonyms)) dictSyn.push(...def.synonyms);
              if (Array.isArray(def.antonyms)) dictAnt.push(...def.antonyms);
              rawCases.push({
                pos: posShort,
                definition_en: String(def.definition).trim(),
                example_en: def.example ? String(def.example).trim() : ''
              });
            }
          }
        }

        // Prioritize definitions that have real example sentences, limit to 4 cases
        rawCases.sort((a, b) => (b.example_en ? 1 : 0) - (a.example_en ? 1 : 0));
        const pickedCases = rawCases.slice(0, 4);

        const translatedSenses = await Promise.all(
          pickedCases.map(async (c) => {
            const [defVi, exVi] = await Promise.all([
              translateEnToVi(c.definition_en, fetcher),
              c.example_en ? translateEnToVi(c.example_en, fetcher) : Promise.resolve('')
            ]);
            return {
              level: '',
              pos: c.pos,
              definition_vi: defVi || c.definition_en,
              definition_en: c.definition_en,
              structure: '',
              examples: c.example_en ? [{ en: c.example_en, vi: exVi || '' }] : []
            };
          })
        );

        TTLCache.set(sensesCacheKey, translatedSenses, ttlMs, { type: 'senses', word: cleanWord });
      }

      // 2. Merge & cache synonyms/antonyms
      if (!cachedRel?.fresh) {
        const dmSyn = Array.isArray(synRes) ? synRes.map(x => String(x.word || '').trim()) : [];
        const dmAnt = Array.isArray(antRes) ? antRes.map(x => String(x.word || '').trim()) : [];
        const synonyms = Array.from(new Set([...dictSyn, ...dmSyn]))
          .filter(w => w && w.toLowerCase() !== cleanWord && !w.includes(' '))
          .slice(0, 6);
        const antonyms = Array.from(new Set([...dictAnt, ...dmAnt]))
          .filter(w => w && w.toLowerCase() !== cleanWord && !w.includes(' '))
          .slice(0, 6);
        TTLCache.set(relCacheKey, { synonyms, antonyms }, ttlMs, { type: 'relations', word: cleanWord });
      }

      // 3. Translate Vietnamese meanings for any synonym/antonym/word-family item missing a local meaning
      const current = this.getEnrichmentSync(wordObj);
      const missingWords = [
        ...current.synonyms,
        ...current.antonyms,
        ...current.family
      ]
        .filter(item => item && item.word && !item.meaning_vi)
        .map(item => item.word.toLowerCase());

      const uniqueMissing = Array.from(new Set(missingWords)).slice(0, 8);
      if (uniqueMissing.length > 0) {
        await Promise.all(uniqueMissing.map(w => translateEnToVi(w, fetcher)));
      }

      return this.getEnrichmentSync(wordObj);
    } catch {
      return null;
    }
  }
};
