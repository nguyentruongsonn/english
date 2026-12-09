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

// Curated multi-case usage guides for high-frequency polysemous words (0ms offline)
const CURATED_USAGE_CASES = {
  engage: {
    summary: 'Từ "engage" được dùng phổ biến nhất qua 4 cấu trúc đi kèm giới từ và tân ngữ tùy thuộc vào đối tượng tác động.',
    senses: [
      {
        level: 'B2',
        pos: 'v',
        structure: 'Engage in + Danh từ / V-ing',
        definition_vi: 'Tham gia vào việc gì — dùng khi ai đó chủ động tham gia hoặc dấn thân vào một hoạt động, cuộc thảo luận hay sự kiện.',
        examples: [
          { en: 'She likes to engage in volunteer work.', vi: 'Cô ấy thích tham gia công tác tình nguyện.' },
          { en: 'They engaged in a heated debate.', vi: 'Họ đã tham gia vào một cuộc tranh luận nảy lửa.' }
        ]
      },
      {
        level: 'B2',
        pos: 'v',
        structure: 'Engage with + Người / Nội dung',
        definition_vi: 'Tương tác, kết nối — thường dùng trong giao tiếp, kinh doanh, giảng dạy hoặc mạng xã hội (tương tác bài viết).',
        examples: [
          { en: 'Teachers should engage with their students.', vi: 'Giáo viên nên tương tác, gắn kết với học sinh của mình.' },
          { en: 'Many users engaged with the post.', vi: 'Nhiều người dùng đã tương tác với bài đăng đó.' }
        ]
      },
      {
        level: 'B2',
        pos: 'v',
        structure: 'Engage + Tân ngữ (không cần giới từ)',
        definition_vi: 'Thu hút sự chú ý / Thuê người hoặc dịch vụ chuyên môn.',
        examples: [
          { en: 'The speaker engaged the audience from the start.', vi: 'Diễn giả đã thu hút khán giả ngay từ đầu.' },
          { en: 'We decided to engage a financial advisor.', vi: 'Chúng tôi quyết định thuê một cố vấn tài chính.' }
        ]
      },
      {
        level: 'B1',
        pos: 'adj',
        structure: 'Be engaged to + Người',
        definition_vi: 'Đính hôn với ai — dùng ở dạng bị động với tính từ "engaged".',
        examples: [
          { en: 'He is engaged to my best friend.', vi: 'Anh ấy đã đính hôn với bạn thân của tôi.' }
        ]
      }
    ]
  },
  guide: {
    summary: 'Từ "guide" có thể là danh từ (người hướng dẫn, sách hướng dẫn, kim chỉ nam) hoặc động từ (dẫn đường, chỉ dẫn).',
    senses: [
      {
        level: 'A2',
        pos: 'n',
        structure: 'tour guide / local guide',
        definition_vi: 'Người chỉ đường, đặc biệt là hướng dẫn viên du lịch dẫn khách tham quan.',
        examples: [
          { en: 'Our tour guide showed us around the old town.', vi: 'Hướng dẫn viên du lịch của chúng tôi đã dẫn chúng tôi đi tham quan khu phố cổ.' },
          { en: 'We hired a local guide to get us across the mountains.', vi: 'Chúng tôi đã thuê một người hướng dẫn địa phương để đưa chúng tôi qua núi.' }
        ]
      },
      {
        level: 'A2',
        pos: 'n',
        structure: 'a guide to something / guide for somebody',
        definition_vi: 'Sách, tài liệu, ứng dụng cung cấp thông tin hoặc hướng dẫn từng bước về một chủ đề.',
        examples: [
          { en: 'a step-by-step guide to creating your own website', vi: 'hướng dẫn từng bước để tạo trang web của riêng bạn' },
          { en: 'an essential guide for every new parent', vi: 'một cuốn cẩm nang cần thiết cho mọi bậc cha mẹ mới' }
        ]
      },
      {
        level: 'B2',
        pos: 'n',
        structure: 'as a rough guide / spiritual guide',
        definition_vi: 'Người cố vấn tinh thần hoặc cơ sở tham khảo giúp đưa ra quyết định.',
        examples: [
          { en: 'As a rough guide, allow half a cup of rice per person.', vi: 'Để ước chừng, hãy tính nửa cốc gạo cho mỗi người.' },
          { en: 'His elder sister had been his guide, counsellor and friend.', vi: 'Chị gái của anh ấy là người hướng dẫn, cố vấn và người bạn của anh ấy.' }
        ]
      }
    ]
  },
  apply: {
    summary: 'Từ "apply" thay đổi nghĩa rõ rệt tùy theo giới từ "for", "to" hay không có giới từ.',
    senses: [
      {
        level: 'A2',
        pos: 'v',
        structure: 'Apply for + Công việc / Học bổng / Visa',
        definition_vi: 'Nộp đơn xin việc, xin học bổng hoặc đăng ký quyền lợi gì đó.',
        examples: [
          { en: 'She applied for a scholarship at Oxford.', vi: 'Cô ấy đã nộp đơn xin học bổng tại Oxford.' },
          { en: 'Over 200 candidates applied for the position.', vi: 'Hơn 200 ứng viên đã ứng tuyển vào vị trí này.' }
        ]
      },
      {
        level: 'B1',
        pos: 'v',
        structure: 'Apply to + Tổ chức / Đối tượng',
        definition_vi: 'Áp dụng cho ai/cái gì, hoặc nộp đơn vào một trường/công ty cụ thể.',
        examples: [
          { en: 'This rule applies to all employees.', vi: 'Quy định này áp dụng cho tất cả nhân viên.' },
          { en: 'He applied to three universities.', vi: 'Anh ấy đã nộp đơn vào ba trường đại học.' }
        ]
      },
      {
        level: 'B1',
        pos: 'v',
        structure: 'Apply + Kem / Phương pháp / Áp lực (+ to)',
        definition_vi: 'Thoa/bôi (kem, sơn) hoặc vận dụng một kiến thức, phương pháp vào thực tế.',
        examples: [
          { en: 'Apply sunscreen before going outside.', vi: 'Hãy thoa kem chống nắng trước khi ra ngoài.' },
          { en: 'We need to apply new technology to production.', vi: 'Chúng ta cần ứng dụng công nghệ mới vào sản xuất.' }
        ]
      }
    ]
  },
  address: {
    summary: 'Ngoài nghĩa "địa chỉ" (n), trong TOEIC/IELTS động từ "address" rất hay dùng với nghĩa giải quyết vấn đề hoặc phát biểu.',
    senses: [
      {
        level: 'A1',
        pos: 'n',
        structure: 'email address / home address',
        definition_vi: 'Địa chỉ nhà, cơ quan hoặc địa chỉ email.',
        examples: [
          { en: 'Please write down your current address.', vi: 'Vui lòng ghi lại địa chỉ hiện tại của bạn.' }
        ]
      },
      {
        level: 'B2',
        pos: 'v',
        structure: 'Address + a problem / an issue / concerns',
        definition_vi: 'Giải quyết, xử lý một vấn đề hoặc mối lo ngại (rất phổ biến trong văn phong trang trọng).',
        examples: [
          { en: 'The government must address climate change urgently.', vi: 'Chính phủ phải khẩn trương giải quyết vấn đề biến đổi khí hậu.' }
        ]
      },
      {
        level: 'B2',
        pos: 'v',
        structure: 'Address + Khán giả / Cuộc họp',
        definition_vi: 'Phát biểu trước đám đông hoặc xưng hô với ai.',
        examples: [
          { en: 'The CEO addressed the staff at the annual meeting.', vi: 'Giám đốc điều hành đã phát biểu trước nhân viên tại cuộc họp thường niên.' }
        ]
      }
    ]
  },
  charge: {
    summary: 'Từ "charge" có 4 nghĩa rất phổ biến: tính phí, sạc pin, phụ trách (in charge of) và buộc tội.',
    senses: [
      {
        level: 'B1',
        pos: 'v',
        structure: 'Charge (sb) + Số tiền + for sth',
        definition_vi: 'Tính phí, đòi tiền cho một dịch vụ hoặc sản phẩm.',
        examples: [
          { en: 'The hotel charges $20 for airport pickup.', vi: 'Khách sạn tính phí 20 đô cho dịch vụ đón tại sân bay.' }
        ]
      },
      {
        level: 'A2',
        pos: 'v',
        structure: 'Charge + Thiết bị / Pin',
        definition_vi: 'Sạc điện cho điện thoại, laptop hoặc pin.',
        examples: [
          { en: 'I need to charge my phone before leaving.', vi: 'Tôi cần sạc điện thoại trước khi rời đi.' }
        ]
      },
      {
        level: 'B1',
        pos: 'n',
        structure: 'Be in charge of + N / V-ing',
        definition_vi: 'Chịu trách nhiệm, phụ trách công việc hoặc đội nhóm nào đó.',
        examples: [
          { en: 'She is in charge of the marketing department.', vi: 'Cô ấy phụ trách phòng marketing.' }
        ]
      },
      {
        level: 'B2',
        pos: 'v',
        structure: 'Charge sb with + Tội danh',
        definition_vi: 'Buộc tội ai đó trước pháp luật.',
        examples: [
          { en: 'He was charged with fraud.', vi: 'Anh ta bị buộc tội gian lận.' }
        ]
      }
    ]
  },
  commit: {
    summary: 'Chú ý: "commit" vừa mang nghĩa tiêu cực (phạm tội) vừa mang nghĩa tích cực (cam kết gắn bó).',
    senses: [
      {
        level: 'B2',
        pos: 'v',
        structure: 'Commit to + N / V-ing (chú ý: sau "to" là V-ing!)',
        definition_vi: 'Cam kết, cống hiến hoặc gắn bó lâu dài với mục tiêu/công việc.',
        examples: [
          { en: 'The company committed to reducing carbon emissions.', vi: 'Công ty đã cam kết giảm lượng khí thải carbon.' }
        ]
      },
      {
        level: 'B1',
        pos: 'v',
        structure: 'Commit + a crime / a mistake / fraud',
        definition_vi: 'Phạm tội hoặc mắc phải sai lầm nghiêm trọng.',
        examples: [
          { en: 'He was arrested for committing a serious crime.', vi: 'Anh ta bị bắt vì phạm một tội nghiêm trọng.' }
        ]
      }
    ]
  },
  deal: {
    summary: 'Phân biệt "deal with" (xử lý vấn đề) và "a great deal of" (rất nhiều — đi với danh từ không đếm được).',
    senses: [
      {
        level: 'B1',
        pos: 'v',
        structure: 'Deal with + Vấn đề / Khách hàng',
        definition_vi: 'Xử lý, giải quyết một tình huống hoặc làm việc với ai.',
        examples: [
          { en: 'She knows how to deal with difficult customers.', vi: 'Cô ấy biết cách xử lý những khách hàng khó tính.' }
        ]
      },
      {
        level: 'B1',
        pos: 'n',
        structure: 'make a deal / sign a deal',
        definition_vi: 'Thỏa thuận, thương vụ kinh doanh hoặc món hời.',
        examples: [
          { en: 'Both sides signed a major trade deal.', vi: 'Hai bên đã ký một thỏa thuận thương mại lớn.' }
        ]
      },
      {
        level: 'B1',
        pos: 'n',
        structure: 'a great deal of + Danh từ không đếm được',
        definition_vi: 'Một lượng rất lớn (thời gian, tiền bạc, công sức).',
        examples: [
          { en: 'This project requires a great deal of patience.', vi: 'Dự án này đòi hỏi rất nhiều sự kiên nhẫn.' }
        ]
      }
    ]
  },
  issue: {
    summary: 'Trong IELTS/TOEIC, "issue" vừa là danh từ (vấn đề, số báo) vừa là động từ (cấp phát, ban hành).',
    senses: [
      {
        level: 'B1',
        pos: 'n',
        structure: 'raise an issue / key issue',
        definition_vi: 'Vấn đề quan trọng đang được thảo luận hoặc cần giải quyết.',
        examples: [
          { en: 'Data privacy is a major issue today.', vi: 'Quyền riêng tư dữ liệu là một vấn đề lớn hiện nay.' }
        ]
      },
      {
        level: 'B2',
        pos: 'v',
        structure: 'Issue + Giấy phép / Hóa đơn / Thông báo',
        definition_vi: 'Ban hành, cấp phát chính thức (hộ chiếu, vé, cảnh báo, hóa đơn).',
        examples: [
          { en: 'The bank will issue a new credit card within 5 days.', vi: 'Ngân hàng sẽ cấp thẻ tín dụng mới trong vòng 5 ngày.' }
        ]
      },
      {
        level: 'B1',
        pos: 'n',
        structure: 'latest issue / monthly issue',
        definition_vi: 'Số phát hành của một tạp chí hoặc tờ báo.',
        examples: [
          { en: 'Did you read the latest issue of the magazine?', vi: 'Bạn đã đọc số mới nhất của tạp chí chưa?' }
        ]
      }
    ]
  },
  meet: {
    summary: 'Ngoài nghĩa "gặp gỡ", trong công việc "meet" rất hay đi với deadline, expectations, requirements (đáp ứng).',
    senses: [
      {
        level: 'A1',
        pos: 'v',
        structure: 'Meet + Người (không dùng "with" khi gặp gỡ bình thường)',
        definition_vi: 'Gặp gỡ ai đó (lần đầu hoặc theo hẹn).',
        examples: [
          { en: 'Let\'s meet at the coffee shop at 9 a.m.', vi: 'Hãy gặp nhau ở quán cà phê lúc 9 giờ sáng nhé.' }
        ]
      },
      {
        level: 'B2',
        pos: 'v',
        structure: 'Meet + a deadline / requirements / expectations / demand',
        definition_vi: 'Đáp ứng được yêu cầu, kỳ vọng hoặc hoàn thành kịp hạn chót.',
        examples: [
          { en: 'We worked overtime to meet the project deadline.', vi: 'Chúng tôi đã làm thêm giờ để kịp hạn chót dự án.' }
        ]
      }
    ]
  },
  run: {
    summary: '"Run" không chỉ là chạy bộ mà còn có nghĩa điều hành công ty, cạn kiệt (run out of) và vận hành máy móc.',
    senses: [
      {
        level: 'A1',
        pos: 'v',
        structure: 'Run + nhanh / chạy bộ',
        definition_vi: 'Chạy bằng chân với tốc độ nhanh.',
        examples: [
          { en: 'He runs five kilometers every morning.', vi: 'Anh ấy chạy bộ 5 km mỗi sáng.' }
        ]
      },
      {
        level: 'B1',
        pos: 'v',
        structure: 'Run + a business / a company / a campaign',
        definition_vi: 'Điều hành, quản lý một doanh nghiệp, cửa hàng hoặc chiến dịch.',
        examples: [
          { en: 'She successfully runs her own design studio.', vi: 'Cô ấy điều hành rất thành công xưởng thiết kế của riêng mình.' }
        ]
      },
      {
        level: 'B1',
        pos: 'v',
        structure: 'Run out of + N',
        definition_vi: 'Hết sạch, cạn kiệt nguồn cung cấp nào đó.',
        examples: [
          { en: 'We are running out of time.', vi: 'Chúng ta sắp hết thời gian rồi.' }
        ]
      }
    ]
  },
  present: {
    summary: 'Chú ý trọng âm: PRE-sent (n/adj: món quà, hiện tại) ≠ pre-SENT (v: thuyết trình, trao tặng).',
    senses: [
      {
        level: 'A1',
        pos: 'n',
        structure: 'birthday present / at present',
        definition_vi: 'Món quà tặng, hoặc thời điểm hiện tại.',
        examples: [
          { en: 'Thank you for the lovely birthday present.', vi: 'Cảm ơn bạn vì món quà sinh nhật đáng yêu.' }
        ]
      },
      {
        level: 'B1',
        pos: 'v',
        structure: 'Present + Ý tưởng / Báo cáo (+ to sb)',
        definition_vi: 'Trình bày, thuyết trình hoặc trao giải thưởng chính thức.',
        examples: [
          { en: 'She will present the quarterly report to the board.', vi: 'Cô ấy sẽ trình bày báo cáo quý trước ban giám đốc.' }
        ]
      },
      {
        level: 'B1',
        pos: 'adj',
        structure: 'Be present at + Sự kiện',
        definition_vi: 'Có mặt, hiện diện tại một nơi hoặc buổi họp.',
        examples: [
          { en: 'All team members were present at the meeting.', vi: 'Tất cả thành viên nhóm đều có mặt tại cuộc họp.' }
        ]
      }
    ]
  },
  cover: {
    summary: '"Cover" rất đa năng: che phủ, chi trả chi phí, bao gồm nội dung và đưa tin báo chí.',
    senses: [
      {
        level: 'A2',
        pos: 'v',
        structure: 'Cover + Bề mặt (+ with)',
        definition_vi: 'Che phủ, đậy lên trên bề mặt nào đó.',
        examples: [
          { en: 'Snow covered the entire village overnight.', vi: 'Tuyết đã phủ kín cả ngôi làng chỉ sau một đêm.' }
        ]
      },
      {
        level: 'B2',
        pos: 'v',
        structure: 'Cover + costs / expenses',
        definition_vi: 'Đủ tiền để chi trả, trang trải chi phí.',
        examples: [
          { en: 'The company will cover all your travel expenses.', vi: 'Công ty sẽ chi trả toàn bộ chi phí đi lại của bạn.' }
        ]
      },
      {
        level: 'B1',
        pos: 'v',
        structure: 'Cover + a topic / material',
        definition_vi: 'Bao gồm, đề cập tới một nội dung hoặc đưa tin về sự kiện.',
        examples: [
          { en: 'This course covers all essential grammar topics.', vi: 'Khóa học này bao gồm tất cả các chủ đề ngữ pháp thiết yếu.' }
        ]
      }
    ]
  }
};

function formatPosShort(pos = '') {
  const p = String(pos || '').toLowerCase();
  if (!p) return '';
  if (p.includes('noun') && p.includes('verb')) return 'n/v';
  if (p === 'n' || p.includes('noun')) return 'n';
  if (p === 'v' || (p.includes('verb') && !p.includes('adverb'))) return 'v';
  if (p === 'adj' || p.includes('adjective')) return 'adj';
  if (p === 'adv' || p.includes('adverb')) return 'adv';
  if (p === 'prep' || p.includes('preposition')) return 'prep';
  if (p === 'conj' || p.includes('conjunction')) return 'conj';
  if (p === 'phr' || p.includes('phrase')) return 'phr';
  return p.slice(0, 4);
}

function parseDatamusePos(tags = []) {
  if (!Array.isArray(tags)) return '';
  for (const t of tags) {
    if (t === 'n' || t === 'v' || t === 'adj' || t === 'adv') return t;
  }
  return '';
}

async function fetchJsonWithTimeout(url, timeoutMs = 2800, fetcher = globalThis.fetch) {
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

function stripHtmlTags(raw = '') {
  return String(raw || '')
    .replace(/<[^>]+>/g, '')
    .replace(/&quot;/g, '"')
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&amp;/g, '&')
    .replace(/&nbsp;/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

const COMMON_PREPS = ['about', 'against', 'as', 'at', 'by', 'for', 'from', 'in', 'into', 'of', 'on', 'over', 'to', 'with'];

function extractUsagePattern(word = '', defEn = '', examples = []) {
  const w = String(word || '').trim().toLowerCase();
  if (!w) return '';
  const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

  // 1. Check examples for clear "word(+ed/ing/s) [something] + preposition" patterns
  const prepCounts = new Map();
  for (const ex of examples) {
    const s = String(ex || '').toLowerCase();
    // Direct preposition: "engage in", "characteristic of", "apply for"
    const directRe = new RegExp(`\\b${escaped}(?:s|es|ed|ing|d)?\\s+(${COMMON_PREPS.join('|')})\\b`, 'i');
    const dm = s.match(directRe);
    if (dm) {
      const p = dm[1].toLowerCase();
      prepCounts.set(`${w} ${p} something`, (prepCounts.get(`${w} ${p} something`) || 0) + 2);
    }
    // Transitive + preposition: "cover X with Y", "protect X from Y"
    const transRe = new RegExp(`\\b${escaped}(?:s|es|ed|ing|d)?\\s+(?:the\\s+|a\\s+|an\\s+|his\\s+|her\\s+|my\\s+|their\\s+|our\\s+|your\\s+|this\\s+|that\\s+)?[a-z]+\\s+(with|from|for|to|into|against|in|on|of)\\b`, 'i');
    const tm = s.match(transRe);
    if (tm) {
      const p = tm[1].toLowerCase();
      prepCounts.set(`${w} something ${p} something`, (prepCounts.get(`${w} something ${p} something`) || 0) + 1);
    }
  }

  if (prepCounts.size > 0) {
    const best = Array.from(prepCounts.entries()).sort((a, b) => b[1] - a[1])[0][0];
    return best;
  }

  // 2. Check definition for "(transitive)" / "something" pattern
  if (/\btransitive\b/i.test(defEn) || /^to\s+\w+\s+something/i.test(defEn)) {
    return `${w} something`;
  }
  return '';
}

function inferStructureForSense(word = '', pos = '', examples = [], existingStructure = '') {
  if (existingStructure && String(existingStructure).trim()) {
    return String(existingStructure).trim();
  }
  const w = String(word || '').trim().toLowerCase();
  if (!w) return '';
  const escaped = w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const exTexts = (Array.isArray(examples) ? examples : [])
    .map(e => (typeof e === 'string' ? e : (e?.en || '')))
    .filter(Boolean);

  // 1. Try preposition / transitive extraction from examples first
  const prepPattern = extractUsagePattern(w, '', exTexts);
  if (prepPattern) return prepPattern;

  const p = String(pos || '').toLowerCase();

  // 2. Verb patterns: + to V / + V-ing / + something
  if (p === 'v' || p === 'n/v') {
    for (const ex of exTexts) {
      if (new RegExp(`\\b${escaped}(?:s|es|ed|ing|d)?\\s+to\\s+[a-z]+`, 'i').test(ex)) {
        return `${w} to do something`;
      }
      if (new RegExp(`\\b${escaped}(?:s|es|ed|ing|d)?\\s+[a-z]+ing\\b`, 'i').test(ex)) {
        return `${w} + V-ing`;
      }
      if (new RegExp(`\\b${escaped}(?:s|es|ed|ing|d)?\\s+(?:the|a|an|his|her|my|their|our|your|this|that|it|them|him|her)\\b`, 'i').test(ex)) {
        return `${w} + something / somebody`;
      }
    }
    return `${w} + something`;
  }

  // 3. Adjective patterns: linking verb + adj (become insolvent), adj + noun (insolvent debtor)
  if (p === 'adj') {
    for (const ex of exTexts) {
      const linkMatch = ex.match(new RegExp(`\\b(be|is|are|was|were|become|becoming|became|remain|seem|feel|grow|get|declare|declared)\\s+(?:very\\s+|quite\\s+|increasingly\\s+)?${escaped}\\b`, 'i'));
      if (linkMatch) {
        const verb = /^(is|are|was|were|be)$/i.test(linkMatch[1]) ? 'be' : linkMatch[1].toLowerCase().replace(/ing$/, 'e').replace(/^became$/, 'become');
        return `${verb === 'be' ? 'be' : `be / ${verb}`} + ${w}`;
      }
      const adjNounMatch = ex.match(new RegExp(`\\b${escaped}\\s+([a-z]{3,})\\b`, 'i'));
      if (adjNounMatch && !/^(and|or|but|that|which|when|while|with|for|from|into|than|then)$/i.test(adjNounMatch[1])) {
        return `${w} + danh từ (${w} ${adjNounMatch[1].toLowerCase()})`;
      }
    }
    return `be + ${w} / ${w} + danh từ`;
  }

  // 4. Noun patterns: verb + noun, adj + noun, a/the + noun
  if (p === 'n') {
    for (const ex of exTexts) {
      const verbNounMatch = ex.match(new RegExp(`\\b(make|take|have|give|pay|face|sign|meet|reach|raise|file|submit|claim|provide|offer|cover|hold|keep|run|set|draw|issue)\\s+(?:a|an|the|any|some|full|new)?\\s*${escaped}s?\\b`, 'i'));
      if (verbNounMatch) {
        return `${verbNounMatch[1].toLowerCase()} + (a/the) ${w}`;
      }
    }
    return `a / the ${w} (+ of something)`;
  }

  // 5. Adverb patterns
  if (p === 'adv') {
    return `Động từ + ${w} / ${w} + Tính từ`;
  }

  return '';
}

async function translateBatchEnToVi(texts = [], fetcher = globalThis.fetch) {
  const cleanList = texts.map(t => String(t || '').trim()).filter(Boolean);
  if (cleanList.length === 0) return {};

  const result = {};
  const toFetch = [];

  for (const txt of cleanList) {
    const key = `tr_vi:${txt.toLowerCase().slice(0, 140)}`;
    const cached = TTLCache.get(key, { allowStale: true });
    if (cached && typeof cached.data === 'string' && cached.data) {
      result[txt] = cached.data;
    } else if (!toFetch.includes(txt)) {
      toFetch.push(txt);
    }
  }

  if (toFetch.length === 0) return result;

  // Group into chunks of <= 400 chars so each chunk translates in ONE single fast HTTP call
  const chunks = [];
  let currentChunk = [];
  let currentLen = 0;
  for (const item of toFetch) {
    if (currentChunk.length > 0 && currentLen + item.length + 3 > 400) {
      chunks.push(currentChunk);
      currentChunk = [item];
      currentLen = item.length;
    } else {
      currentChunk.push(item);
      currentLen += item.length + 3;
    }
  }
  if (currentChunk.length > 0) chunks.push(currentChunk);

  await Promise.all(chunks.slice(0, 5).map(async (chunk) => {
    try {
      const joined = chunk.join(' | ');
      const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(joined)}&langpair=en|vi`;
      const data = await fetchJsonWithTimeout(url, 3200, fetcher);
      const translated = data?.responseData?.translatedText;
      if (translated && typeof translated === 'string' && !translated.toUpperCase().includes('MYMEMORY WARNING')) {
        const parts = translated.split(/\s*\|\s*/);
        if (parts.length === chunk.length) {
          chunk.forEach((orig, idx) => {
            const vi = parts[idx].trim();
            if (vi) {
              result[orig] = vi;
              TTLCache.set(`tr_vi:${orig.toLowerCase().slice(0, 140)}`, vi, 7 * 24 * 60 * 60 * 1000, { type: 'tr_vi' });
            }
          });
        } else if (chunk.length === 1) {
          const vi = translated.trim();
          result[chunk[0]] = vi;
          TTLCache.set(`tr_vi:${chunk[0].toLowerCase().slice(0, 140)}`, vi, 7 * 24 * 60 * 60 * 1000, { type: 'tr_vi' });
        }
      }
    } catch {
      // Graceful fallback
    }
  }));

  return result;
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
  staticDetails: {},
  loadedShards: new Set(),
  shardPromises: new Map(),
  initialized: false,

  async loadLetterShard(letter, fetcher = globalThis.fetch) {
    const ch = String(letter || '').trim().toLowerCase().slice(0, 1);
    if (!/^[a-z]$/.test(ch) || typeof fetcher !== 'function') return {};
    if (this.loadedShards.has(ch)) return this.staticDetails;
    if (this.shardPromises.has(ch)) return this.shardPromises.get(ch);

    const p = (async () => {
      try {
        const res = await fetcher(`./data/details/${ch}.json?v=42`).catch(() => fetcher(`./data/details/${ch}.json`));
        if (res && res.ok) {
          const data = await res.json();
          if (data && typeof data === 'object') {
            Object.assign(this.staticDetails, data);
          }
        }
      } catch {
        // Offline or shard unavailable — will fall back to online/TTL cache
      } finally {
        this.loadedShards.add(ch);
        this.shardPromises.delete(ch);
      }
      return this.staticDetails;
    })();
    this.shardPromises.set(ch, p);
    return p;
  },

  async loadStaticDetails(fetcher = globalThis.fetch) {
    // Load base curated fallback + no-op pre-warm; letter shards load on-demand in ~20ms per letter
    if (typeof fetcher !== 'function') return this.staticDetails;
    try {
      const res = await fetcher('./data/word-details.json?v=40').catch(() => null);
      if (res && res.ok) {
        const data = await res.json();
        if (data && typeof data === 'object') {
          Object.assign(this.staticDetails, data);
        }
      }
    } catch {}
    return this.staticDetails;
  },

  getStaticDetail(wordStr = '') {
    if (!this.staticDetails) return null;
    return this.staticDetails[String(wordStr || '').trim().toLowerCase()] || null;
  },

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

    // 0. Static curated detail file (Layer 1 — highest accuracy)
    const staticDetail = this.getStaticDetail(selfLower);
    if (Array.isArray(staticDetail?.word_family)) {
      for (const item of staticDetail.word_family) {
        if (typeof item === 'string') addEntry(item);
        else if (item && item.word) addEntry(item.word, item.pos || item.part_of_speech, item.meaning_vi);
      }
    }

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

    const posOrder = { v: 1, n: 2, 'n/v': 2, adj: 3, adv: 4 };
    return Array.from(resultMap.values())
      .sort((a, b) => (posOrder[a.pos] || 9) - (posOrder[b.pos] || 9))
      .slice(0, 8);
  },

  getOfflineSynonyms(wordObj) {
    if (!wordObj || !wordObj.word) return [];
    if (String(wordObj.topic_id || '').startsWith('grammar')) return [];

    const selfLower = String(wordObj.word).trim().toLowerCase();
    const selfPos = formatPosShort(wordObj.part_of_speech);
    const seen = new Set([selfLower]);
    const results = [];

    const pushWord = (entryOrStr, explicitPos = '') => {
      const wStr = typeof entryOrStr === 'string' ? entryOrStr : (entryOrStr?.word || '');
      const posHint = typeof entryOrStr === 'object' ? (entryOrStr?.pos || explicitPos) : explicitPos;
      const clean = String(wStr || '').trim();
      const key = clean.toLowerCase();
      if (!clean || seen.has(key)) return;
      seen.add(key);
      const local = this.wordMap.get(key);
      const resolvedPos = formatPosShort(local?.part_of_speech || posHint || selfPos);
      const explicitVi = (typeof entryOrStr === 'object' && entryOrStr?.meaning_vi) ? entryOrStr.meaning_vi : '';
      results.push({
        word: local?.word || clean,
        pos: resolvedPos,
        meaning_vi: explicitVi || this.resolveMeaningVi(key)
      });
    };

    // 0. Static curated detail file (Layer 1)
    const staticDetail = this.getStaticDetail(selfLower);
    if (Array.isArray(staticDetail?.synonyms)) {
      staticDetail.synonyms.forEach(item => pushWord(item, item?.pos || ''));
    }

    // 1. Explicit synonyms array
    if (Array.isArray(wordObj.synonyms)) {
      wordObj.synonyms.forEach(item => pushWord(item));
    }

    // 2. Cached online synonyms (supports both string and {word, pos})
    const cached = TTLCache.get(`rel:${selfLower}`, { allowStale: true });
    if (cached?.data?.synonyms) {
      cached.data.synonyms.forEach(item => pushWord(item));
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
        if (selfStem && computeStem(cLower) === selfStem) continue;
        pushWord(candidate.word, formatPosShort(candidate.part_of_speech));
        if (results.length >= 6) break;
      }
      if (results.length >= 6) break;
    }

    // Prioritize matching part of speech first
    if (selfPos) {
      results.sort((a, b) => (b.pos === selfPos ? 1 : 0) - (a.pos === selfPos ? 1 : 0));
    }

    return results.slice(0, 6);
  },

  getOfflineAntonyms(wordObj) {
    if (!wordObj || !wordObj.word) return [];
    if (String(wordObj.topic_id || '').startsWith('grammar')) return [];

    const selfLower = String(wordObj.word).trim().toLowerCase();
    const selfPos = formatPosShort(wordObj.part_of_speech);
    const seen = new Set([selfLower]);
    const results = [];

    const pushWord = (entryOrStr, explicitPos = '') => {
      const wStr = typeof entryOrStr === 'string' ? entryOrStr : (entryOrStr?.word || '');
      const posHint = typeof entryOrStr === 'object' ? (entryOrStr?.pos || explicitPos) : explicitPos;
      const clean = String(wStr || '').trim();
      const key = clean.toLowerCase();
      if (!clean || seen.has(key)) return;
      seen.add(key);
      const local = this.wordMap.get(key);
      const resolvedPos = formatPosShort(local?.part_of_speech || posHint || selfPos);
      const explicitVi = (typeof entryOrStr === 'object' && entryOrStr?.meaning_vi) ? entryOrStr.meaning_vi : '';
      results.push({
        word: local?.word || clean,
        pos: resolvedPos,
        meaning_vi: explicitVi || this.resolveMeaningVi(key)
      });
    };

    // 0. Static curated detail file (Layer 1)
    const staticDetail = this.getStaticDetail(selfLower);
    if (Array.isArray(staticDetail?.antonyms)) {
      staticDetail.antonyms.forEach(item => pushWord(item, item?.pos || ''));
    }

    // 1. Explicit antonyms array
    if (Array.isArray(wordObj.antonyms)) {
      wordObj.antonyms.forEach(item => pushWord(item));
    }

    // 2. Cached online antonyms
    const cached = TTLCache.get(`rel:${selfLower}`, { allowStale: true });
    if (cached?.data?.antonyms) {
      cached.data.antonyms.forEach(item => pushWord(item));
    }

    // 3. Curated antonym dictionary
    const curated = ANTONYM_MAP.get(selfLower);
    if (curated) {
      for (const ant of curated) pushWord(ant, selfPos);
    }

    // 4. Prefix negation check against local vocabularies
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

    if (selfPos) {
      results.sort((a, b) => (b.pos === selfPos ? 1 : 0) - (a.pos === selfPos ? 1 : 0));
    }

    return results.slice(0, 6);
  },

  getSensesSync(wordObj) {
    if (!wordObj || !wordObj.word) return { summary: '', senses: [] };
    if (String(wordObj.topic_id || '').startsWith('grammar')) return { summary: '', senses: [] };

    const selfLower = String(wordObj.word).trim().toLowerCase();

    // Layer 1: Static rich multi-sense dataset (data/details/<letter>.json — 20ms first time, 0ms after)
    const staticDetail = this.getStaticDetail(selfLower);
    if (staticDetail && Array.isArray(staticDetail.senses) && staticDetail.senses.length > 0) {
      return {
        summary: staticDetail.summary || '',
        senses: staticDetail.senses.map(s => ({
          level: s.level || '',
          pos: s.pos || '',
          definition_vi: s.definition_vi || '',
          definition_en: s.definition_en || '',
          structure: inferStructureForSense(selfLower, s.pos || formatPosShort(wordObj.part_of_speech), s.examples, s.pattern || s.structure || ''),
          examples: Array.isArray(s.examples) ? s.examples : []
        }))
      };
    }

    const curated = CURATED_USAGE_CASES[selfLower];
    if (curated && Array.isArray(curated.senses) && curated.senses.length > 0) {
      return {
        summary: curated.summary || '',
        senses: curated.senses
      };
    }

    const senses = [];
    const seenDefKeys = new Set();

    const pushSense = (s) => {
      if (!s || (!s.definition_vi && !s.definition_en)) return;
      const key = removeVietnameseTones(s.definition_vi || s.definition_en).slice(0, 60);
      if (key && seenDefKeys.has(key)) return;
      if (key) seenDefKeys.add(key);
      const exList = Array.isArray(s.examples) ? s.examples.filter(e => e && e.en) : [];
      senses.push({
        level: s.level || '',
        pos: s.pos || '',
        definition_vi: s.definition_vi || '',
        definition_en: s.definition_en || '',
        structure: inferStructureForSense(selfLower, s.pos || formatPosShort(wordObj.part_of_speech), exList, s.pattern || s.structure || ''),
        examples: exList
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

    // 3. Merge other local entries of the exact same word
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

    // 4. Merge cached online detailed senses (v3: Wiktionary + Free Dictionary multi-example senses)
    const cachedSenses = TTLCache.get(`senses_v3:${selfLower}`, { allowStale: true });
    if (cachedSenses && Array.isArray(cachedSenses.data)) {
      cachedSenses.data.forEach(pushSense);
    }

    return { summary: '', senses: senses.slice(0, 8) };
  },

  getMemoryTip(wordObj, family = [], synonyms = [], antonyms = []) {
    if (!wordObj || !wordObj.word) return '';
    if (wordObj.memory_tip && String(wordObj.memory_tip).trim()) {
      return String(wordObj.memory_tip).trim();
    }
    const isGenericNote = (txt) => !txt ||
      /Dữ liệu tra cứu Online|chỉnh sửa ghi chú|Từ vựng trọng tâm thường gặp|Thuộc bộ từ vựng chuẩn Oxford|Thuộc nhóm từ vựng|Từ vựng IELTS|Từ vựng TOEIC/i.test(txt);

    const staticDetail = this.getStaticDetail(wordObj.word);
    if (staticDetail?.usage_tip && !isGenericNote(staticDetail.usage_tip)) {
      return String(staticDetail.usage_tip).trim();
    }
    if (String(wordObj.topic_id || '').startsWith('grammar')) return '';

    const w = String(wordObj.word).trim();
    const lower = w.toLowerCase();
    const pos = String(wordObj.part_of_speech || '').toLowerCase();
    const tips = [];

    const rawUsage = String(wordObj.usage_notes || '').trim();
    if (!isGenericNote(rawUsage)) {
      tips.push(rawUsage);
    }

    // Prefix / root clue if meaningful (e.g. in- + solvent -> không có khả năng thanh toán)
    if (isSimpleEnglishWord(lower) && tips.length === 0) {
      for (const { p, meaning } of PREFIX_TIPS) {
        if (lower.startsWith(p) && lower.length - p.length >= 4) {
          const rest = lower.slice(p.length);
          const restLocal = this.wordMap.get(rest);
          if (restLocal || p.length >= 3) {
            const restVi = restLocal?.meaning_vi ? ` (${restLocal.meaning_vi})` : '';
            tips.push(`Tiền tố "${p}-" (${meaning}) + "${rest}"${restVi}.`);
            break;
          }
        }
      }
    }

    if (pos.includes('noun') && pos.includes('verb')) {
      tips.push(`"${w}" dùng được cả làm danh từ lẫn động từ — chú ý vị trí trong câu để dịch đúng nghĩa.`);
    } else if (Array.isArray(wordObj.collocations) && wordObj.collocations.length > 0 && tips.length === 0) {
      tips.push(`Thường đi theo cụm tự nhiên: "${wordObj.collocations.slice(0, 2).join('", "')}" (nên học cả cụm thay vì dịch từng từ rời).`);
    }

    if (antonyms.length > 0 && tips.length < 2) {
      const ant = antonyms[0];
      const antVi = ant.meaning_vi ? ` (${ant.meaning_vi})` : '';
      tips.push(`Chú ý nghĩa trái ngược với "${ant.word}"${antVi}.`);
    } else if (synonyms.length > 0 && tips.length < 2) {
      const syn = synonyms[0];
      const synVi = syn.meaning_vi ? ` (${syn.meaning_vi})` : '';
      tips.push(`Có thể thay thế linh hoạt bằng "${syn.word}"${synVi} tùy ngữ cảnh.`);
    }

    if (tips.length === 0 && family.length > 0) {
      const sample = family.slice(0, 2).map(f => `${f.word} (${f.pos})`).join(', ');
      tips.push(`Chú ý chia đúng từ loại theo vị trí câu: ${sample}.`);
    }

    return tips.join(' ');
  },

  getEnrichmentSync(wordObj) {
    const family = this.getWordFamily(wordObj);
    const synonyms = this.getOfflineSynonyms(wordObj);
    const antonyms = this.getOfflineAntonyms(wordObj);
    const { summary: senseSummary, senses } = this.getSensesSync(wordObj);
    const tip = this.getMemoryTip(wordObj, family, synonyms, antonyms);
    return { synonyms, antonyms, family, tip, senseSummary, senses };
  },

  async fetchOnlineRelations(wordObj, { ttlMs = DEFAULT_TTL_MS, fetcher = globalThis.fetch, onProgress = null } = {}) {
    if (!wordObj || !wordObj.word) return null;
    if (String(wordObj.topic_id || '').startsWith('grammar')) return null;

    const cleanWord = String(wordObj.word).trim().toLowerCase();
    if (!isSimpleEnglishWord(cleanWord)) return null;

    // Layer 1: Lazy-load letter shard data/details/<letter>.json (~20ms once, 0ms thereafter for all words starting with that letter!)
    await this.loadLetterShard(cleanWord[0], fetcher);
    const staticDetail = this.getStaticDetail(cleanWord);
    if (staticDetail && Array.isArray(staticDetail.senses) && staticDetail.senses.length > 0) {
      return this.getEnrichmentSync(wordObj);
    }

    const hasCuratedCases = Boolean(CURATED_USAGE_CASES[cleanWord]);
    const relCacheKey = `rel:${cleanWord}`;
    const sensesCacheKey = `senses_v3:${cleanWord}`;
    const cachedRel = TTLCache.get(relCacheKey);
    const cachedSenses = TTLCache.get(sensesCacheKey);

    if (cachedRel?.fresh && (hasCuratedCases || cachedSenses?.fresh)) {
      return this.getEnrichmentSync(wordObj);
    }

    if (typeof navigator !== 'undefined' && navigator.onLine === false) {
      return null;
    }

    try {
      // PHASE 1 (~300-500ms): Parallel fetch Wiktionary (rich multi-sense + multi-example) + Free Dictionary + Datamuse POS
      const needSenses = !hasCuratedCases && !cachedSenses?.fresh;
      const [wikiRes, dictRes, synRes, antRes] = await Promise.all([
        needSenses
          ? fetchJsonWithTimeout(`https://en.wiktionary.org/api/rest_v1/page/definition/${encodeURIComponent(cleanWord)}`, 3200, fetcher).catch(() => null)
          : Promise.resolve(null),
        needSenses
          ? fetchJsonWithTimeout(`https://api.dictionaryapi.dev/api/v2/entries/en/${encodeURIComponent(cleanWord)}`, 2800, fetcher).catch(() => null)
          : Promise.resolve(null),
        cachedRel?.fresh
          ? Promise.resolve(null)
          : fetchJsonWithTimeout(`https://api.datamuse.com/words?rel_syn=${encodeURIComponent(cleanWord)}&md=p&max=6`, 2500, fetcher).catch(() => []),
        cachedRel?.fresh
          ? Promise.resolve(null)
          : fetchJsonWithTimeout(`https://api.datamuse.com/words?rel_ant=${encodeURIComponent(cleanWord)}&md=p&max=6`, 2500, fetcher).catch(() => [])
      ]);

      const dictSyn = [];
      const dictAnt = [];
      const rawCases = [];

      // 1A. Parse Wiktionary REST API (richest source: multiple examples per sense!)
      if (wikiRes && Array.isArray(wikiRes.en)) {
        for (const section of wikiRes.en) {
          const posShort = formatPosShort(section.partOfSpeech);
          for (const def of (section.definitions || [])) {
            const defText = stripHtmlTags(def.definition || '').replace(/^\([^)]+\)\s*/, '').trim();
            if (!defText || defText.length < 6) continue;

            const rawExs = [];
            if (Array.isArray(def.parsedExamples)) {
              for (const pe of def.parsedExamples) {
                const exTxt = stripHtmlTags(pe?.example || '');
                if (exTxt && exTxt.length >= 12 && exTxt.length <= 200) rawExs.push(exTxt);
              }
            } else if (Array.isArray(def.examples)) {
              for (const ex of def.examples) {
                const exTxt = stripHtmlTags(ex || '');
                if (exTxt && exTxt.length >= 12 && exTxt.length <= 200) rawExs.push(exTxt);
              }
            }

            if (rawExs.length > 0) {
              const uniqueExs = Array.from(new Set(rawExs)).slice(0, 3);
              rawCases.push({
                pos: posShort,
                definition_en: defText,
                structure: extractUsagePattern(cleanWord, defText, uniqueExs),
                examples_en: uniqueExs
              });
            }
          }
        }
      }

      // 1B. Parse Free Dictionary API (great for extra examples + synonyms/antonyms)
      if (Array.isArray(dictRes) && dictRes.length > 0) {
        for (const entry of dictRes.slice(0, 2)) {
          for (const meaning of (entry.meanings || [])) {
            const posShort = formatPosShort(meaning.partOfSpeech);
            if (Array.isArray(meaning.synonyms)) {
              meaning.synonyms.forEach(w => dictSyn.push({ word: String(w).trim(), pos: posShort }));
            }
            if (Array.isArray(meaning.antonyms)) {
              meaning.antonyms.forEach(w => dictAnt.push({ word: String(w).trim(), pos: posShort }));
            }

            for (const def of (meaning.definitions || [])) {
              if (!def.definition) continue;
              if (Array.isArray(def.synonyms)) {
                def.synonyms.forEach(w => dictSyn.push({ word: String(w).trim(), pos: posShort }));
              }
              if (Array.isArray(def.antonyms)) {
                def.antonyms.forEach(w => dictAnt.push({ word: String(w).trim(), pos: posShort }));
              }
              const exTxt = def.example ? String(def.example).trim() : '';
              if (exTxt && exTxt.length >= 12 && exTxt.length <= 200) {
                const defText = String(def.definition).trim();
                rawCases.push({
                  pos: posShort,
                  definition_en: defText,
                  structure: extractUsagePattern(cleanWord, defText, [exTxt]),
                  examples_en: [exTxt]
                });
              }
            }
          }
        }
      }

      // Deduplicate & rank: prioritize senses with 2+ examples and natural length
      const seenDefs = new Set();
      const pickedCases = rawCases
        .sort((a, b) => (b.examples_en.length - a.examples_en.length) || ((b.structure ? 1 : 0) - (a.structure ? 1 : 0)))
        .filter(c => {
          const k = c.definition_en.toLowerCase().slice(0, 45);
          if (seenDefs.has(k)) return false;
          seenDefs.add(k);
          return true;
        })
        .slice(0, 6);

      // Save POS-tagged synonyms/antonyms immediately
      if (!cachedRel?.fresh) {
        const dmSyn = Array.isArray(synRes)
          ? synRes.map(x => ({ word: String(x.word || '').trim(), pos: parseDatamusePos(x.tags) }))
          : [];
        const dmAnt = Array.isArray(antRes)
          ? antRes.map(x => ({ word: String(x.word || '').trim(), pos: parseDatamusePos(x.tags) }))
          : [];

        const dedup = (list) => {
          const seen = new Set([cleanWord]);
          const out = [];
          for (const item of list) {
            const k = (item.word || '').toLowerCase();
            if (!k || k.includes(' ') || seen.has(k)) continue;
            seen.add(k);
            out.push({ word: item.word, pos: item.pos || '' });
            if (out.length >= 6) break;
          }
          return out;
        };

        TTLCache.set(relCacheKey, {
          synonyms: dedup([...dictSyn, ...dmSyn]),
          antonyms: dedup([...dictAnt, ...dmAnt])
        }, ttlMs, { type: 'relations', word: cleanWord });
      }

      // Save raw English senses immediately so Phase 1 renders right away!
      if (pickedCases.length > 0) {
        const rawSenses = pickedCases.map(c => ({
          level: '',
          pos: c.pos,
          definition_vi: c.definition_en,
          definition_en: c.definition_en,
          structure: c.structure || '',
          examples: c.examples_en.map(en => ({ en, vi: '' }))
        }));
        TTLCache.set(sensesCacheKey, rawSenses, ttlMs, { type: 'senses', word: cleanWord });
      } else if (!cachedSenses?.fresh && !hasCuratedCases) {
        TTLCache.set(sensesCacheKey, [], ttlMs, { type: 'senses', word: cleanWord });
      }

      // Notify UI immediately after Phase 1 (~400ms)
      const phase1Data = this.getEnrichmentSync(wordObj);
      if (typeof onProgress === 'function') {
        onProgress(phase1Data);
      }

      // PHASE 2 (~500ms): Parallel batched Vietnamese translation for definitions, examples & missing relation meanings
      const missingRelWords = Array.from(new Set(
        [...phase1Data.synonyms, ...phase1Data.antonyms, ...phase1Data.family]
          .filter(item => item && item.word && !item.meaning_vi)
          .map(item => item.word.toLowerCase())
      )).slice(0, 8);

      const senseTexts = [];
      pickedCases.forEach(c => {
        if (c.definition_en) senseTexts.push(c.definition_en);
        c.examples_en.forEach(en => senseTexts.push(en));
      });

      const [, senseTrMap] = await Promise.all([
        missingRelWords.length > 0 ? translateBatchEnToVi(missingRelWords, fetcher) : Promise.resolve({}),
        senseTexts.length > 0 ? translateBatchEnToVi(senseTexts, fetcher) : Promise.resolve({})
      ]);

      if (pickedCases.length > 0) {
        const translatedSenses = pickedCases.map(c => ({
          level: '',
          pos: c.pos,
          definition_vi: senseTrMap[c.definition_en] || c.definition_en,
          definition_en: c.definition_en,
          structure: c.structure || '',
          examples: c.examples_en.map(en => ({ en, vi: senseTrMap[en] || '' }))
        }));
        TTLCache.set(sensesCacheKey, translatedSenses, ttlMs, { type: 'senses', word: cleanWord });
      }

      return this.getEnrichmentSync(wordObj);
    } catch {
      return null;
    }
  }
};
