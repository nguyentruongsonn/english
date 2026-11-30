/**
 * Main Application Controller (PWA Smart English)
 * Controls routing, flashcard interactions, quiz flow, audio, SRS, and local data persistence.
 */

import { Storage } from './storage.js';
import { AudioPlayer } from './audio.js';
import { NotificationManager } from './notifications.js';
import { generateQuizQuestions, generateFillQuestions, normalizeFillAnswer } from './quiz-engine.js';
import { TTLCache, formatRemainingTTL } from './cache.js';
import { VocabApiService, removeVietnameseTones, isVietnameseText, searchLocalVocabularies } from './api-vocab.js';
import { AuthService } from './auth.js';

export function paginateList(items = [], requestedPage = 1, pageSize = 25) {
  const safeSize = Math.max(1, Number(pageSize) || 25);
  const totalItems = Array.isArray(items) ? items.length : 0;
  const totalPages = Math.max(1, Math.ceil(totalItems / safeSize));
  const page = Math.min(Math.max(1, Number(requestedPage) || 1), totalPages);
  const startIndex = (page - 1) * safeSize;
  const endIndex = Math.min(startIndex + safeSize, totalItems);
  return {
    items: (items || []).slice(startIndex, endIndex),
    page,
    pageSize: safeSize,
    totalPages,
    totalItems,
    startIndex,
    endIndex
  };
}

export function buildPageNumbers(currentPage, totalPages) {
  if (totalPages <= 7) {
    return Array.from({ length: totalPages }, (_, i) => i + 1);
  }
  const tokens = [1];
  const left = Math.max(2, currentPage - 1);
  const right = Math.min(totalPages - 1, currentPage + 1);

  if (left > 2) tokens.push('...');
  for (let p = left; p <= right; p++) tokens.push(p);
  if (right < totalPages - 1) tokens.push('...');
  tokens.push(totalPages);
  return tokens;
}

class AppController {
  constructor() {
    this.topics = [];
    this.vocabularies = [];
    this.activeView = 'home';
    this.activeParentTopicId = null;
    this.deferredPrompt = null;

    // Study state (Topic List + Positional Pagination, no Flashcard)
    this.studyWords = [];
    this.currentStudyTopic = null;
    this.listFilter = 'all'; // 'all' or 'noted'
    this.listSearchQuery = '';
    this.currentPage = 1;
    this.pageSize = 25;

    // Practice state (Multiple Choice & Fill-in-the-Blank with Chapter/Topic scope + Shuffle)
    this.practiceMode = 'mc'; // 'mc' | 'fill'
    this.practiceScopeType = 'standard'; // 'standard' | 'mistakes'
    this.practiceChapterId = 'all';
    this.practiceTopicId = 'all';
    this.practiceCount = '10';
    this.quizQuestions = [];
    this.fillQuestions = [];
    this.practiceAnswers = {};
    this.sessionMistakeIds = [];
    this.practiceAutoAdvanceTimer = null;
    this.currentQuizIndex = 0;
    this.quizScore = 0;
    this.dailyLockScreenTimer = null;
    this.dailyLockScreenPlaying = false;
    this.dailyLockScreenWords = [];
    this.dailyLockScreenIndex = 0;
    this.dailyLockScreenTopicLabel = 'Tất cả chủ đề';
    this.lockScreenAudio = null;
    this.lockScreenAudioUrl = null;

    // User & VIP State
    this.currentUser = null;
    this.currentProfile = null;
    this.paymentCheckTimer = null;
  }

  async init() {
    this.registerServiceWorker();
    this.bindPWAInstall();
    await this.loadData();
    this.bindNavigation();
    this.bindApiLookup();
    this.bindStudyEvents();
    this.bindCustomWordModal();
    this.bindQuizEvents();
    this.bindSettingsEvents();
    this.bindAuthEvents();
    this.bindVipPaymentEvents();
    await this.initAuth();
    this.updateHeaderStreak();
    this.renderHome();

    // Pre-warm Speech Synthesis voices
    if (AudioPlayer.isSupported()) {
      AudioPlayer.getVoices();
    }

    // Setup daily reminder if enabled
    const settings = Storage.getSettings();
    if (settings && settings.reminder_enabled) {
      NotificationManager.scheduleDailyReminder(settings.reminder_time, () => this.getRandomWord());
    }
  }

  registerServiceWorker() {
    const CACHE_VER = 'english-pwa-cache-v28';
    const BUILD_TAG = 'v28';

    if (typeof window !== 'undefined' && 'caches' in window) {
      caches.keys().then(keys => {
        keys
          .filter(k => k.startsWith('english-pwa-cache') && k !== CACHE_VER)
          .forEach(oldKey => caches.delete(oldKey));
      }).catch(() => {});
    }

    try {
      if (typeof window !== 'undefined' && window.localStorage && window.localStorage.getItem('se_build_v') !== BUILD_TAG) {
        window.localStorage.setItem('se_build_v', BUILD_TAG);
        if ('caches' in window) {
          caches.keys().then(keys => keys.forEach(k => {
            if (k !== CACHE_VER) caches.delete(k);
          })).catch(() => {});
        }
      }
    } catch (e) {}

    if (typeof window !== 'undefined' && 'serviceWorker' in navigator) {
      let refreshing = false;
      navigator.serviceWorker.addEventListener('controllerchange', () => {
        if (refreshing) return;
        refreshing = true;
        window.location.reload();
      });

      window.addEventListener('load', () => {
        navigator.serviceWorker.register('./sw.js?v=22', { updateViaCache: 'none' })
          .then(reg => {
            console.log('ServiceWorker registered:', reg.scope);
            reg.update?.().catch(() => {});
          })
          .catch(err => console.warn('ServiceWorker registration failed:', err));
      });
    }
  }

  getCacheTtlMs() {
    const hours = Number(Storage.getSettings()?.cache_ttl_hours) || 24;
    return hours * 60 * 60 * 1000;
  }

  bindNetworkStatus() {
    // Kept as no-op hook for backward compatibility
  }

  bindPWAInstall() {
    window.addEventListener('beforeinstallprompt', (e) => {
      e.preventDefault();
      this.deferredPrompt = e;
      const banner = document.getElementById('pwa-install-banner');
      if (banner) banner.classList.remove('hidden');
    });

    const installButtons = [
      document.getElementById('btn-pwa-install'),
      document.getElementById('btn-install-manual')
    ];

    installButtons.forEach(btn => {
      btn?.addEventListener('click', async () => {
        if (this.deferredPrompt) {
          this.deferredPrompt.prompt();
          const { outcome } = await this.deferredPrompt.userChoice;
          console.log('PWA install outcome:', outcome);
          this.deferredPrompt = null;
          document.getElementById('pwa-install-banner')?.classList.add('hidden');
        } else {
          alert('Để cài đặt ứng dụng:\n- Trên Chrome Android: Bấm menu 3 chấm (⋮) ➔ Chọn "Cài đặt ứng dụng".\n- Trên Safari iPhone: Bấm nút Chia sẻ ➔ Chọn "Thêm vào Màn hình chính".');
        }
      });
    });
  }

  async loadData() {
    const fetchJsonNoStore = async (url, fallbackUrl) => {
      try {
        const res = await fetch(url, { cache: 'no-store' });
        if (res && res.ok) return await res.json();
      } catch (err) {}
      const fallbackRes = await fetch(fallbackUrl);
      return await fallbackRes.json();
    };

    try {
      const [topicsData, vocabData] = await Promise.all([
        fetchJsonNoStore('./data/topics.json?v=22', './data/topics.json'),
        fetchJsonNoStore('./data/vocabularies.json?v=22', './data/vocabularies.json')
      ]);
      this.topics = Array.isArray(topicsData) ? topicsData : [];
      this.vocabularies = Array.isArray(vocabData) ? vocabData : [];

      // Merge any cached online topic packs (TTL Cache) so offline sessions keep fetched words
      const cachedTopicWords = VocabApiService.getCachedTopicWords(this.topics.map(t => t.id));
      if (cachedTopicWords.length > 0) {
        const existingIds = new Set(this.vocabularies.map(v => v.id));
        const uniqueApi = cachedTopicWords.filter(v => v && v.id && !existingIds.has(v.id));
        this.vocabularies = [...this.vocabularies, ...uniqueApi];
      }

      // Merge any user-created or imported custom vocabularies
      const customVocabs = Storage.getCustomVocabularies();
      if (customVocabs.length > 0) {
        const existingIds = new Set(this.vocabularies.map(v => v.id));
        const uniqueCustom = customVocabs.filter(v => v && v.id && !existingIds.has(v.id));
        this.vocabularies = [...this.vocabularies, ...uniqueCustom];
      }
    } catch (e) {
      console.error('Failed to load initial JSON data:', e);
    }
  }

  updateHeaderStreak() {
    // Pure read, does not mutate streak count on simple app visit
    const streakInfo = Storage.getStreak();
    const streakBadge = document.getElementById('streak-count');
    if (streakBadge) {
      streakBadge.textContent = streakInfo.count;
    }
  }

  bindNavigation() {
    const navItems = [
      { id: 'nav-home', view: 'home' },
      { id: 'nav-study', view: 'study' },
      { id: 'nav-quiz', view: 'quiz' },
      { id: 'nav-settings', view: 'settings' }
    ];

    navItems.forEach(({ id, view }) => {
      document.getElementById(id)?.addEventListener('click', () => {
        this.switchView(view);
      });
    });

    // Back to Topics grid from Study view (returns to parent group if present)
    document.getElementById('btn-back-topics')?.addEventListener('click', () => {
      this.navigateBack();
    });

    // Open bookmarked & noted words notebook
    document.getElementById('btn-open-notes')?.addEventListener('click', () => {
      const accessibleWords = this.getAccessibleVocabularies();
      const savedWords = accessibleWords.filter(
        w => Storage.isWordBookmarked(w.id) || Storage.getWordNote(w.id).trim().length > 0
      );
      if (savedWords.length > 0) {
        this.startStudy(savedWords, 'Từ đánh dấu học lại & Ghi chú', '🔖', 'notes');
      } else {
        const title = this.isVipUser()
          ? 'Tất cả từ vựng (Bấm 🔖 để đánh dấu)'
          : 'Từ vựng Miễn phí (100 từ/chương)';
        this.startStudy(accessibleWords, title, '🔖', 'all');
      }
    });

    // Practice bookmarked & noted words directly from Home
    document.getElementById('btn-practice-bookmarked')?.addEventListener('click', () => {
      this.startBookmarkedPractice();
    });

    // Study View header practice button
    document.getElementById('btn-study-practice')?.addEventListener('click', () => {
      if (this.listFilter === 'noted') {
        this.startBookmarkedPractice();
      } else if (this.currentStudyTopic?.id) {
        this.practiceChapterId = 'all';
        this.practiceTopicId = this.currentStudyTopic.id;
        this.switchView('quiz');
        this.startPractice('standard');
      } else {
        this.switchView('quiz');
        this.startPractice('standard');
      }
    });

    // Lockscreen playback trigger from Home
    document.getElementById('btn-daily-lockscreen-audio')?.addEventListener('click', () => {
      const accessibleWords = this.getAccessibleVocabularies();
      this.toggleDailyLockScreenAudio(accessibleWords.slice(0, 20), 'Từ vựng');
    });

    // Note Zoom Modal actions
    document.getElementById('btn-close-note-zoom')?.addEventListener('click', () => {
      this.closeNoteZoomModal();
    });
    document.getElementById('btn-save-note-zoom')?.addEventListener('click', () => {
      this.closeNoteZoomModal();
    });
    const zoomTextarea = document.getElementById('note-zoom-textarea');
    if (zoomTextarea) {
      let zoomTimer = null;
      zoomTextarea.addEventListener('input', () => {
        if (!this.activeNoteZoomWord) return;
        clearTimeout(zoomTimer);
        zoomTimer = setTimeout(() => {
          Storage.saveWordNote(this.activeNoteZoomWord.id, zoomTextarea.value);
          const statusEl = document.getElementById('note-zoom-status');
          if (statusEl) {
            statusEl.classList.remove('hidden');
            setTimeout(() => statusEl.classList.add('hidden'), 1500);
          }
        }, 300);
      });
    }

    // Universal gesture: Lướt từ trái sang phải là quay lại (Swipe from left to right = Back)
    this.bindSwipeNavigation();
  }

  /**
   * Mở modal phóng to ghi chú cá nhân cho từ / quy tắc ngữ pháp
   */
  openNoteZoomModal(word) {
    if (!word) return;
    this.activeNoteZoomWord = word;
    const modal = document.getElementById('modal-note-zoom');
    const wordEl = document.getElementById('note-zoom-word');
    const posEl = document.getElementById('note-zoom-pos');
    const meaningEl = document.getElementById('note-zoom-meaning');
    const textarea = document.getElementById('note-zoom-textarea');
    const statusEl = document.getElementById('note-zoom-status');

    if (wordEl) wordEl.textContent = word.word || '';
    if (posEl) posEl.textContent = word.part_of_speech || '';
    if (meaningEl) meaningEl.textContent = word.meaning_vi || '';
    if (textarea) {
      textarea.value = Storage.getWordNote(word.id);
      setTimeout(() => textarea.focus(), 100);
    }
    if (statusEl) statusEl.classList.add('hidden');
    if (modal) modal.classList.remove('hidden');
  }

  /**
   * Đóng modal phóng to ghi chú cá nhân và đồng bộ dữ liệu
   */
  closeNoteZoomModal() {
    const modal = document.getElementById('modal-note-zoom');
    const textarea = document.getElementById('note-zoom-textarea');
    if (this.activeNoteZoomWord && textarea) {
      Storage.saveWordNote(this.activeNoteZoomWord.id, textarea.value);
      if (this.activeLookupNoteInput && this.activeLookupWordId === this.activeNoteZoomWord.id) {
        this.activeLookupNoteInput.value = textarea.value;
      }
    }
    this.activeNoteZoomWord = null;
    if (modal) modal.classList.add('hidden');
    if (this.activeView === 'study') {
      this.renderTopicWordsList();
    } else if (this.activeView === 'home') {
      this.renderHome();
    }
  }

  /**
   * Luyện tập riêng các từ và cấu trúc đã đánh dấu 🔖 & có ghi chú
   */
  startBookmarkedPractice() {
    const accessibleVocabs = this.getAccessibleVocabularies();
    const savedWords = accessibleVocabs.filter(
      w => Storage.isWordBookmarked(w.id) || Storage.getWordNote(w.id).trim().length > 0
    );
    if (savedWords.length === 0) {
      alert('Bạn chưa đánh dấu từ vựng nào để luyện tập. Hãy bấm biểu tượng 🔖 trên các từ hoặc quy tắc ngữ pháp để lưu vào đây nhé!');
      return;
    }
    this.practiceChapterId = 'bookmarked';
    this.practiceTopicId = 'all';
    this.switchView('quiz');
    this.startPractice('bookmarked');
  }

  /**
   * Universal "Quay lại" (Back/Return) navigation action:
   * 1. Closes any open modal (Note Zoom, Lock screen, Add word, VIP, Auth)
   * 2. If in 'study', returns to 'home' (preserving parent group folder if child topic)
   * 3. If in 'home' inside a parent topic folder, returns to root topic list
   * 4. If in 'quiz', moves to previous question if > 0, or returns to 'home'
   * 5. If in 'settings', returns to 'home'
   */
  navigateBack(isEdgeSwipe = false) {
    // 0. Note Zoom Modal
    const noteZoomModal = document.getElementById('modal-note-zoom');
    if (noteZoomModal && !noteZoomModal.classList.contains('hidden')) {
      this.closeNoteZoomModal();
      return true;
    }

    // 1. Modals
    const lockscreenModal = document.getElementById('lockscreen-fullscreen-modal');
    if (lockscreenModal && !lockscreenModal.classList.contains('hidden')) {
      this.closeLockScreenFullscreen();
      return true;
    }

    const addWordModal = document.getElementById('modal-add-word');
    if (addWordModal && !addWordModal.classList.contains('hidden')) {
      this.closeAddWordModal();
      return true;
    }

    const vipModal = document.getElementById('modal-vip');
    if (vipModal && !vipModal.classList.contains('hidden')) {
      this.closeVipModal();
      return true;
    }

    const authModal = document.getElementById('modal-auth');
    if (authModal && !authModal.classList.contains('hidden')) {
      this.closeAuthModal();
      return true;
    }

    // 2. Study View -> Home (preserving parent topic if in sub-topic)
    if (this.activeView === 'study') {
      const activeTopicId = this.currentStudyTopic?.id || null;
      const activeTopicObj = activeTopicId ? this.topics.find(t => t.id === activeTopicId) : null;
      if (activeTopicObj?.parent_id) {
        this.activeParentTopicId = activeTopicObj.parent_id;
      } else {
        this.activeParentTopicId = null;
      }
      this.switchView('home');
      return true;
    }

    // 3. Home View -> return to root if inside a parent topic group
    if (this.activeView === 'home' && this.activeParentTopicId) {
      this.activeParentTopicId = null;
      this.renderHome();
      return true;
    }

    // 4. Quiz View
    if (this.activeView === 'quiz') {
      const stage = document.getElementById('practice-stage');
      const isStageVisible = stage && !stage.classList.contains('hidden');
      if (isStageVisible) {
        if (isEdgeSwipe || this.currentQuizIndex <= 0) {
          this.switchView('home');
          return true;
        } else {
          this.prevPracticeQuestion();
          return true;
        }
      } else {
        this.switchView('home');
        return true;
      }
    }

    // 5. Settings View -> Home
    if (this.activeView === 'settings') {
      this.switchView('home');
      return true;
    }

    return false;
  }

  /**
   * Bind global touch swipe gesture: lướt từ trái sang phải là quay lại
   */
  bindSwipeNavigation() {
    let touchStartX = 0;
    let touchStartY = 0;
    let touchStartTime = 0;
    let isSwipeIgnored = false;

    window.addEventListener('touchstart', (e) => {
      if (!e.touches || e.touches.length !== 1) {
        isSwipeIgnored = true;
        return;
      }
      const t = e.touches[0];
      touchStartX = t.clientX;
      touchStartY = t.clientY;
      touchStartTime = Date.now();
      isSwipeIgnored = false;

      const target = e.target;
      if (!target) return;

      // Ignore interactive form controls and sliders
      if (
        target.closest('input, textarea, select, [contenteditable="true"], [role="slider"], input[type="range"]')
      ) {
        isSwipeIgnored = true;
        return;
      }

      // If scrolling an inner horizontal container (e.g. topic pills) already scrolled > 10px,
      // allow horizontal scrolling inside that container unless swiping near the screen edge (<= 45px)
      if (touchStartX > 45) {
        const scrollXEl = target.closest('.overflow-x-auto');
        if (scrollXEl && scrollXEl.scrollLeft > 10) {
          isSwipeIgnored = true;
          return;
        }
      }
    }, { passive: true });

    window.addEventListener('touchcancel', () => {
      isSwipeIgnored = true;
    }, { passive: true });

    window.addEventListener('touchend', (e) => {
      if (isSwipeIgnored) return;
      const t = e.changedTouches && e.changedTouches[0];
      if (!t) return;

      const dx = t.clientX - touchStartX;
      const dy = t.clientY - touchStartY;
      const dt = Date.now() - touchStartTime;

      // Must be a left-to-right swipe (dx > 0)
      if (dx <= 0) return;

      // Horizontal gesture must dominate vertical (|dx| > 1.25 * |dy|) and be done in < 800ms
      const isHorizontal = Math.abs(dx) > Math.abs(dy) * 1.25;
      if (!isHorizontal || dt > 800) return;

      // Edge swipe (touchStartX <= 75px): dx >= 35px
      // General swipe across screen: dx >= 55px
      const isEdgeSwipe = touchStartX <= 75 && dx >= 35;
      const isGeneralSwipe = dx >= 55;

      if (!isEdgeSwipe && !isGeneralSwipe) return;

      // If inside practice stage and not an edge swipe, let practice-stage handler handle it
      if (!isEdgeSwipe && e.target && e.target.closest('#practice-stage')) {
        return;
      }

      this.navigateBack(isEdgeSwipe);
    }, { passive: true });
  }

  switchView(viewName) {
    this.activeView = viewName;
    const views = ['home', 'study', 'quiz', 'settings'];

    views.forEach(v => {
      const el = document.getElementById(`view-${v}`);
      const btn = document.getElementById(`nav-${v}`);
      if (v === viewName) {
        el?.classList.remove('hidden');
        btn?.classList.add('text-brand-600');
        btn?.classList.remove('text-slate-400');
        const span = btn?.querySelector('span');
        if (span) {
          span.classList.add('font-bold');
          span.classList.remove('font-medium');
        }
      } else {
        el?.classList.add('hidden');
        btn?.classList.remove('text-brand-600');
        btn?.classList.add('text-slate-400');
        const span = btn?.querySelector('span');
        if (span) {
          span.classList.remove('font-bold');
          span.classList.add('font-medium');
        }
      }
    });

    if (viewName === 'home') this.renderHome();
    if (viewName === 'study') {
      if (this.currentStudyTopic?.id && !this.isTopicAccessible(this.currentStudyTopic.id)) {
        this.studyWords = [];
      }
      if (this.studyWords.length === 0) {
        const firstTopic = this.topics.find(t => !t.is_group);
        if (firstTopic) {
          const topicVocabs = this.getTopicWordsForUser(firstTopic.id);
          this.startStudy(topicVocabs, firstTopic.title_vi, firstTopic.icon, 'all', firstTopic.id);
        } else {
          this.startStudy(this.getAccessibleVocabularies(), 'Từ vựng Miễn phí', '📚', 'all', null);
        }
      } else {
        this.renderStudyTopicPills();
      }
    }
    if (viewName === 'quiz') {
      this.populatePracticeSelectors();
      if (this.quizQuestions.length === 0 && this.fillQuestions.length === 0) {
        this.startPractice();
      }
    }
    if (viewName === 'settings') this.renderSettings();
  }

  renderHome() {
    this.updateHeaderStreak();

    const totalWordsBadge = document.getElementById('total-words-badge');
    if (totalWordsBadge) {
      totalWordsBadge.textContent = `${this.vocabularies.length.toLocaleString('vi-VN')} mục`;
    }
    const vipDescEl = document.getElementById('home-vip-desc');
    if (vipDescEl) {
      vipDescEl.textContent = `${this.vocabularies.length.toLocaleString('vi-VN')} mục Oxford, TOEIC, IELTS, 10 chuyên đề Ngữ pháp & Màn hình khóa`;
    }

    const notesCountBadge = document.getElementById('home-notes-count');
    if (notesCountBadge) {
      const savedCount = this.vocabularies.filter(
        w => Storage.isWordBookmarked(w.id) || Storage.getWordNote(w.id).trim().length > 0
      ).length;
      notesCountBadge.textContent = `${savedCount} đã lưu`;
    }

    this.renderDailyWordPack();

    // Render Topics Grid (supports parent folders like TOEIC / IELTS -> sub-topics)
    const grid = document.getElementById('topics-grid');
    if (!grid) return;
    grid.innerHTML = '';

    const parentTopic = this.activeParentTopicId
      ? this.topics.find(t => t.id === this.activeParentTopicId)
      : null;
    if (this.activeParentTopicId && !parentTopic) {
      this.activeParentTopicId = null;
    }

    const backParentBtn = document.getElementById('btn-parent-back');
    const sectionTitle = document.getElementById('topics-section-title');
    if (backParentBtn) {
      backParentBtn.classList.toggle('hidden', !parentTopic);
      backParentBtn.onclick = () => {
        this.activeParentTopicId = null;
        this.renderHome();
      };
    }

    const visibleTopics = parentTopic
      ? this.topics.filter(t => t.parent_id === parentTopic.id)
      : this.topics.filter(t => !t.parent_id);

    if (sectionTitle) {
      sectionTitle.textContent = parentTopic
        ? `${parentTopic.title_vi} (${visibleTopics.length})`
        : `${visibleTopics.length} Chủ đề & Lộ trình`;
    }

    const progress = Storage.getProgress();

    visibleTopics.forEach((topic, idx) => {
      const childTopics = topic.is_group
        ? this.topics.filter(c => c.parent_id === topic.id)
        : [];
      const childIds = new Set(childTopics.map(c => c.id));
      const topicVocabs = topic.is_group
        ? this.vocabularies.filter(v => childIds.has(v.topic_id))
        : this.vocabularies.filter(v => v.topic_id === topic.id);
      const totalInTopic = topicVocabs.length;

      // Calculate mastered words
      let masteredCount = 0;
      topicVocabs.forEach(v => {
        const wp = progress.words[v.id];
        if (wp && wp.level >= 2) masteredCount++;
      });
      const pct = totalInTopic > 0 ? Math.round((masteredCount / totalInTopic) * 100) : 0;

      const card = document.createElement('div');
      const spanClass = !parentTopic && visibleTopics.length % 2 === 1 && idx === 0
        ? 'col-span-2 '
        : '';
      const groupHighlightClass = topic.is_group
        ? 'bg-slate-200/85 hover:bg-slate-200'
        : 'bg-slate-100 hover:bg-slate-200/70';
      card.className = `${spanClass}${groupHighlightClass} rounded-2xl p-3.5 shadow-xs active:scale-98 transition cursor-pointer flex flex-col justify-between`;

      const badgeText = topic.is_group
        ? `${childTopics.length} phần • ${totalInTopic.toLocaleString('vi-VN')}`
        : `${totalInTopic}`;
      const badgeClass = topic.is_group
        ? 'bg-white shadow-xs text-slate-800'
        : 'bg-white shadow-xs text-slate-700';

      let isTopicLocked = false;
      if (!this.isVipUser() && !topic.is_group) {
        const siblings = this.topics.filter(t => t.parent_id === topic.parent_id && !t.is_group);
        const isFirstSibling = siblings.length > 0 && siblings[0].id === topic.id;
        if (!isFirstSibling) {
          isTopicLocked = true;
        }
      }

      const lockBadge = isTopicLocked
        ? '<span class="text-[9px] font-bold px-1.5 py-0.5 rounded bg-slate-200 text-slate-600">VIP</span>'
        : '';
      const categoryTag = topic.is_group
        ? (topic.id === 'oxford' ? 'OXFORD' : topic.id === 'grammar' ? 'NGỮ PHÁP' : topic.id === 'common' ? 'PHỔ THÔNG' : topic.id.toUpperCase())
        : (topic.title_en || 'TOPIC').split(/[\s,&]+/)[0].toUpperCase();

      card.innerHTML = `
        <div class="space-y-1.5">
          <div class="flex items-center justify-between gap-1">
            <span class="text-[10px] font-bold tracking-wide text-brand-600 uppercase">${categoryTag}</span>
            <div class="flex items-center gap-1">
              ${lockBadge}
              <span class="text-[10px] font-semibold px-1.5 py-0.5 rounded-md ${badgeClass}">${badgeText}</span>
            </div>
          </div>
          <h4 class="text-xs font-bold text-slate-900 leading-snug">${topic.title_vi}</h4>
          <p class="text-[10px] text-slate-400 line-clamp-1">${topic.title_en}</p>
        </div>
        <div class="mt-3 pt-2 border-t border-slate-100/80">
          <div class="flex items-center ${topic.is_group ? 'justify-end' : 'justify-between'} text-[10px] font-medium text-slate-500 mb-1">
            ${topic.is_group ? '' : '<span>Tiến độ</span>'}
            <span>${pct}%</span>
          </div>
          <div class="w-full h-1 bg-slate-200/70 rounded-full overflow-hidden">
            <div class="h-full bg-brand-600 rounded-full transition-all duration-500" style="width: ${pct}%"></div>
          </div>
        </div>
      `;

      card.addEventListener('click', () => {
        if (isTopicLocked) {
          this.openVipModal();
          return;
        }
        if (topic.is_group) {
          this.activeParentTopicId = topic.id;
          this.renderHome();
        } else {
          // Luật giới hạn: Gói Free chỉ học tối đa 100 từ đầu tiên
          const accessibleVocabs = this.isVipUser() ? topicVocabs : topicVocabs.slice(0, 100);
          this.startStudy(accessibleVocabs, topic.title_vi, topic.icon, 'all', topic.id);
        }
      });

      grid.appendChild(card);
    });
  }

  getDailyWords(count = 5, topicId = 'all') {
    if (!Array.isArray(this.vocabularies) || this.vocabularies.length === 0) return [];

    let pool = this.getAccessibleVocabularies();
    if (pool.length === 0) return [];

    if (topicId && topicId !== 'all') {
      const topicObj = this.topics.find(t => t.id === topicId);
      if (topicObj?.is_group) {
        const childIds = new Set(this.topics.filter(t => t.parent_id === topicId).map(t => t.id));
        const filtered = pool.filter(v => childIds.has(v.topic_id));
        if (filtered.length > 0) pool = filtered;
      } else if (this.isTopicAccessible(topicId)) {
        const filtered = pool.filter(v => v.topic_id === topicId);
        if (filtered.length > 0) pool = filtered;
      }
    }

    const now = new Date();
    const daySeed = now.getFullYear() * 10000 + (now.getMonth() + 1) * 100 + now.getDate();
    const total = pool.length;
    const picked = [];
    const seenWords = new Set();
    let step = 0;
    while (picked.length < Math.min(count, total) && step < total) {
      const idx = (daySeed * 131 + step * 37) % total;
      const candidate = pool[idx];
      const key = (candidate?.word || '').toLowerCase();
      if (candidate && !seenWords.has(key)) {
        seenWords.add(key);
        picked.push(candidate);
      }
      step++;
    }
    return picked;
  }

  getDailyTopicLabel(topicId = 'all') {
    if (!topicId || topicId === 'all') return 'Tất cả chủ đề';
    const topicObj = this.topics.find(t => t.id === topicId);
    return topicObj ? `${topicObj.icon || ''} ${topicObj.title_vi}`.trim() : 'Tất cả chủ đề';
  }

  renderDailyWordPack() {
    const chipsWrap = document.getElementById('daily-word-chips');
    const dateLabel = document.getElementById('daily-word-date');
    const countSelect = document.getElementById('daily-word-count-select');
    const topicSelect = document.getElementById('daily-word-topic-select');
    const studyBtn = document.getElementById('btn-daily-study');
    const notifyBtn = document.getElementById('btn-daily-notify');
    const lockAudioBtn = document.getElementById('btn-daily-lockscreen-audio');
    if (!chipsWrap) return;

    const settings = Storage.getSettings();
    const dailyCount = Math.max(1, parseInt(settings.daily_word_count, 10) || 5);
    let dailyTopicId = settings.daily_topic_id || 'all';

    if (topicSelect) {
      const accessibleAll = this.getAccessibleVocabularies();
      topicSelect.innerHTML = '';
      const allOpt = document.createElement('option');
      allOpt.value = 'all';
      allOpt.textContent = this.isVipUser()
        ? `Tất cả chủ đề (${accessibleAll.length})`
        : `Tất cả Free (${accessibleAll.length} — 100/chương)`;
      topicSelect.appendChild(allOpt);

      const groups = this.topics.filter(t => t.is_group);
      groups.forEach(g => {
        const children = this.topics.filter(c => c.parent_id === g.id);
        const childIds = new Set(children.map(c => c.id));
        const gCount = accessibleAll.filter(v => childIds.has(v.topic_id)).length;
        const gOpt = document.createElement('option');
        gOpt.value = g.id;
        gOpt.textContent = this.isVipUser()
          ? `${g.title_vi} (${gCount})`
          : `${g.title_vi} (Free ${gCount})`;
        topicSelect.appendChild(gOpt);

        children.forEach(c => {
          const unlocked = this.isTopicAccessible(c.id);
          const rawCount = this.vocabularies.filter(v => v.topic_id === c.id).length;
          const freeCount = accessibleAll.filter(v => v.topic_id === c.id).length;
          const cOpt = document.createElement('option');
          cOpt.value = c.id;
          cOpt.textContent = unlocked
            ? `  └ ${c.title_vi} (${freeCount})`
            : `  └ ${c.title_vi} (${rawCount} • VIP)`;
          topicSelect.appendChild(cOpt);
        });
      });

      const validIds = new Set(['all', ...this.topics.map(t => t.id)]);
      if (!validIds.has(dailyTopicId) || (dailyTopicId !== 'all' && !this.isTopicAccessible(dailyTopicId))) {
        dailyTopicId = 'all';
      }
      topicSelect.value = dailyTopicId;

      topicSelect.onchange = (e) => {
        const nextTopic = e.target.value || 'all';
        if (nextTopic !== 'all' && !this.isTopicAccessible(nextTopic)) {
          e.target.value = dailyTopicId;
          this.openVipModal();
          return;
        }
        Storage.saveSettings({ daily_topic_id: nextTopic });
        if (this.dailyLockScreenPlaying) {
          this.stopDailyLockScreenPlayer();
        }
        this.renderDailyWordPack();
      };
    }

    if (countSelect) {
      countSelect.value = String(dailyCount);
      countSelect.onchange = (e) => {
        const nextCount = Math.max(1, parseInt(e.target.value, 10) || 5);
        Storage.saveSettings({ daily_word_count: nextCount });
        if (this.dailyLockScreenPlaying) {
          this.stopDailyLockScreenPlayer();
        }
        this.renderDailyWordPack();
      };
    }

    const now = new Date();
    const dateStr = `${String(now.getDate()).padStart(2, '0')}/${String(now.getMonth() + 1).padStart(2, '0')}/${now.getFullYear()}`;
    const dailyWords = this.getDailyWords(dailyCount, dailyTopicId);
    const topicLabel = this.getDailyTopicLabel(dailyTopicId);

    if (dateLabel) {
      dateLabel.textContent = `Ngày ${dateStr} • ${topicLabel} (${dailyWords.length} từ)`;
    }

    chipsWrap.innerHTML = '';
    dailyWords.forEach(w => {
      const chip = document.createElement('button');
      chip.type = 'button';
      chip.className = 'px-2.5 py-1 rounded-xl bg-white hover:bg-brand-50 text-left transition';
      const wordSpan = document.createElement('span');
      wordSpan.className = 'text-[11px] font-bold text-slate-900';
      wordSpan.textContent = w.word || '';
      const sepNode = document.createTextNode(' ');
      const meaningSpan = document.createElement('span');
      meaningSpan.className = 'text-[10px] text-slate-500';
      meaningSpan.textContent = w.meaning_vi || '';
      chip.appendChild(wordSpan);
      chip.appendChild(sepNode);
      chip.appendChild(meaningSpan);
      chip.addEventListener('click', () => {
        AudioPlayer.speak(w.word);
      });
      chipsWrap.appendChild(chip);
    });

    if (studyBtn) {
      studyBtn.onclick = () => {
        if (dailyWords.length > 0) {
          const studyTitle = dailyTopicId === 'all'
            ? `Từ vựng ngày ${dateStr}`
            : `${topicLabel} • ${dateStr}`;
          this.startStudy(dailyWords, studyTitle, '📅', 'all', null);
        }
      };
    }

    if (notifyBtn) {
      notifyBtn.onclick = () => this.sendDailyWordsNotification(dailyWords, dateStr, topicLabel);
    }

    if (lockAudioBtn) {
      lockAudioBtn.textContent = this.dailyLockScreenPlaying ? 'Tắt màn hình khóa' : 'Màn hình khóa';
      lockAudioBtn.onclick = () => this.toggleDailyLockScreenAudio(dailyWords, topicLabel);
    }
  }

  getSilentCarrierWavUrl(seconds = 6) {
    if (this.lockScreenAudioUrl) return this.lockScreenAudioUrl;
    const sampleRate = 8000;
    const numSamples = sampleRate * seconds;
    const buffer = new ArrayBuffer(44 + numSamples * 2);
    const view = new DataView(buffer);

    const writeStr = (offset, str) => {
      for (let i = 0; i < str.length; i++) {
        view.setUint8(offset + i, str.charCodeAt(i));
      }
    };

    writeStr(0, 'RIFF');
    view.setUint32(4, 36 + numSamples * 2, true);
    writeStr(8, 'WAVE');
    writeStr(12, 'fmt ');
    view.setUint32(16, 16, true);
    view.setUint16(20, 1, true); // PCM
    view.setUint16(22, 1, true); // Mono
    view.setUint32(24, sampleRate, true);
    view.setUint32(28, sampleRate * 2, true);
    view.setUint16(32, 2, true);
    view.setUint16(34, 16, true);
    writeStr(36, 'data');
    view.setUint32(40, numSamples * 2, true);

    // Extremely low -90dB signal so iOS treats playback as real active audio session
    for (let i = 0; i < numSamples; i++) {
      view.setInt16(44 + i * 2, (i % 2 === 0 ? 1 : -1), true);
    }

    const blob = new Blob([buffer], { type: 'audio/wav' });
    this.lockScreenAudioUrl = URL.createObjectURL(blob);
    return this.lockScreenAudioUrl;
  }

  buildLockScreenArtwork(w, idx, total, topicLabel = '', allWords = []) {
    try {
      const size = 1024;
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const ctx = canvas.getContext('2d');
      if (!ctx) return null;

      // Deep ocean midnight gradient matching unified Aqua S palette
      const grad = ctx.createLinearGradient(0, 0, size, size);
      grad.addColorStop(0, '#061529');
      grad.addColorStop(0.55, '#0B2540');
      grad.addColorStop(1, '#041020');
      ctx.fillStyle = grad;
      ctx.fillRect(0, 0, size, size);

      const fontSans = '-apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif';
      const trimToWidth = (txt, maxW) => {
        let s = String(txt || '');
        if (ctx.measureText(s).width <= maxW) return s;
        while (s.length > 3 && ctx.measureText(`${s}…`).width > maxW) {
          s = s.slice(0, -1);
        }
        return `${s}…`;
      };

      // Top Header Pill
      ctx.fillStyle = 'rgba(6, 182, 212, 0.16)';
      ctx.beginPath();
      ctx.roundRect(40, 36, size - 80, 68, 34);
      ctx.fill();

      ctx.fillStyle = '#06B6D4';
      ctx.font = `bold 32px ${fontSans}`;
      ctx.fillText(`SMART ENGLISH • HÔM NAY (${idx + 1}/${total})`, 70, 81);

      // Active Spotlight Card
      ctx.fillStyle = 'rgba(15, 23, 42, 0.78)';
      ctx.beginPath();
      ctx.roundRect(40, 124, size - 80, 218, 32);
      ctx.fill();
      ctx.strokeStyle = 'rgba(6, 182, 212, 0.45)';
      ctx.lineWidth = 3;
      ctx.stroke();

      // Word + IPA on active spotlight card
      ctx.fillStyle = '#FFFFFF';
      let wordSize = 68;
      ctx.font = `bold ${wordSize}px ${fontSans}`;
      const wordStr = String(w.word || '');
      while (wordSize > 38 && ctx.measureText(wordStr).width > size - 140) {
        wordSize -= 4;
        ctx.font = `bold ${wordSize}px ${fontSans}`;
      }
      ctx.fillText(wordStr, 72, 206);

      ctx.fillStyle = '#06B6D4';
      ctx.font = `600 34px ${fontSans}`;
      const ipaPos = [w.ipa, w.part_of_speech ? `(${w.part_of_speech})` : ''].filter(Boolean).join(' ');
      ctx.fillText(trimToWidth(ipaPos, size - 140), 72, 256);

      ctx.fillStyle = '#F8FAFC';
      ctx.font = `bold 38px ${fontSans}`;
      ctx.fillText(trimToWidth(w.meaning_vi || '', size - 140), 72, 310);

      // Show ALL words of today on this single full-screen canvas (1 col up to 10, 2 cols up to 30)
      const listWords = Array.isArray(allWords) && allWords.length > 0 ? allWords : [w];
      ctx.fillStyle = '#06B6D4';
      ctx.font = `bold 26px ${fontSans}`;
      ctx.fillText(`TOÀN BỘ TỪ VỰNG HÔM NAY (${listWords.length} TỪ)`, 44, 386);

      const useTwoCols = listWords.length > 10;
      const startY = 406;
      const availH = size - startY - 32;

      if (!useTwoCols) {
        const rowH = Math.min(58, Math.floor(availH / Math.max(1, listWords.length)));
        const fontPx = listWords.length <= 5 ? 36 : listWords.length <= 8 ? 30 : 26;
        listWords.forEach((item, realIdx) => {
          const yTop = startY + realIdx * rowH;
          const isActive = realIdx === idx;
          if (isActive) {
            ctx.fillStyle = 'rgba(6, 182, 212, 0.24)';
            ctx.beginPath();
            ctx.roundRect(40, yTop, size - 80, rowH - 6, 14);
            ctx.fill();
          }
          ctx.fillStyle = isActive ? '#67E8F9' : '#E2E8F0';
          ctx.font = `${isActive ? 'bold' : '600'} ${fontPx}px ${fontSans}`;
          const prefix = isActive ? `▶ ${realIdx + 1}. ` : `${realIdx + 1}. `;
          ctx.fillText(trimToWidth(`${prefix}${item.word} — ${item.meaning_vi || ''}`, size - 110), 60, yTop + Math.round(rowH * 0.68));
        });
      } else {
        const colW = (size - 100) / 2;
        const rowsPerCol = Math.ceil(listWords.length / 2);
        const rowH = Math.max(30, Math.min(44, Math.floor(availH / Math.max(1, rowsPerCol))));
        const fontPx = rowsPerCol <= 10 ? 24 : 20;
        listWords.forEach((item, realIdx) => {
          const col = realIdx < rowsPerCol ? 0 : 1;
          const row = col === 0 ? realIdx : realIdx - rowsPerCol;
          const xLeft = 40 + col * (colW + 20);
          const yTop = startY + row * rowH;
          const isActive = realIdx === idx;
          if (isActive) {
            ctx.fillStyle = 'rgba(6, 182, 212, 0.24)';
            ctx.beginPath();
            ctx.roundRect(xLeft, yTop, colW, rowH - 4, 10);
            ctx.fill();
          }
          ctx.fillStyle = isActive ? '#67E8F9' : '#E2E8F0';
          ctx.font = `${isActive ? 'bold' : '600'} ${fontPx}px ${fontSans}`;
          const prefix = `${realIdx + 1}. `;
          ctx.fillText(trimToWidth(`${prefix}${item.word} — ${item.meaning_vi || ''}`, colW - 24), xLeft + 12, yTop + Math.round(rowH * 0.68));
        });
      }

      // Return Blob Object URL cleanly (revoke old one to prevent memory leaks)
      return new Promise((resolve) => {
        canvas.toBlob((blob) => {
          if (!blob) return resolve(null);
          if (this.lastLockScreenArtworkUrl) {
            try { URL.revokeObjectURL(this.lastLockScreenArtworkUrl); } catch (e) {}
          }
          const objUrl = URL.createObjectURL(blob);
          this.lastLockScreenArtworkUrl = objUrl;
          resolve(objUrl);
        }, 'image/png');
      });
    } catch (err) {
      return null;
    }
  }

  openLockScreenFullscreen() {
    const modal = document.getElementById('lockscreen-fullscreen-modal');
    if (modal) modal.classList.remove('hidden');
  }

  closeLockScreenFullscreen() {
    const modal = document.getElementById('lockscreen-fullscreen-modal');
    if (modal) modal.classList.add('hidden');
  }

  async updateDailyLockScreenCard(speakWord = true) {
    if (!this.dailyLockScreenWords || this.dailyLockScreenWords.length === 0) return;
    const total = this.dailyLockScreenWords.length;
    const idx = ((this.dailyLockScreenIndex % total) + total) % total;
    this.dailyLockScreenIndex = idx;
    const w = this.dailyLockScreenWords[idx];

    const wordEl = document.getElementById('daily-lockscreen-word');
    const meaningEl = document.getElementById('daily-lockscreen-meaning');
    if (wordEl) wordEl.textContent = `${idx + 1}/${total} • ${w.word} ${w.ipa || ''}`.trim();
    if (meaningEl) meaningEl.textContent = w.meaning_vi || '';

    // Update Full-Screen Lock Screen Board elements
    const fsSub = document.getElementById('lockscreen-fs-subtitle');
    const fsCounter = document.getElementById('lockscreen-fs-counter');
    const fsWord = document.getElementById('lockscreen-fs-word');
    const fsIpa = document.getElementById('lockscreen-fs-ipa');
    const fsMeaning = document.getElementById('lockscreen-fs-meaning');
    const fsList = document.getElementById('lockscreen-fs-list');
    if (fsSub) fsSub.textContent = this.dailyLockScreenTopicLabel || 'Tất cả chủ đề';
    if (fsCounter) fsCounter.textContent = `${idx + 1} / ${total}`;
    if (fsWord) fsWord.textContent = w.word || '';
    if (fsIpa) fsIpa.textContent = [w.ipa, w.part_of_speech ? `(${w.part_of_speech})` : ''].filter(Boolean).join(' ');
    if (fsMeaning) fsMeaning.textContent = w.meaning_vi || '';

    if (fsList) {
      fsList.innerHTML = '';
      this.dailyLockScreenWords.forEach((item, i) => {
        const isCurrent = i === idx;
        const row = document.createElement('button');
        row.type = 'button';
        row.className = isCurrent
          ? 'w-full text-left px-3.5 py-2.5 rounded-2xl bg-brand-600/30 border border-brand-500/60 flex items-center justify-between gap-2 transition'
          : 'w-full text-left px-3.5 py-2.5 rounded-2xl bg-white/5 hover:bg-white/10 flex items-center justify-between gap-2 transition';
        row.innerHTML = `
          <div class="min-w-0">
            <p class="text-sm font-bold ${isCurrent ? 'text-white' : 'text-slate-100'} truncate">${i + 1}. ${item.word}</p>
            <p class="text-xs text-slate-300 truncate">${item.meaning_vi || ''}</p>
          </div>
          <span class="text-[11px] font-mono text-brand-500 shrink-0">${item.ipa || ''}</span>
        `;
        row.addEventListener('click', () => {
          this.dailyLockScreenIndex = i;
          this.updateDailyLockScreenCard(true);
        });
        fsList.appendChild(row);
      });
    }

    const allListWrap = document.getElementById('daily-lockscreen-all-list');
    if (allListWrap) {
      allListWrap.innerHTML = '';
      this.dailyLockScreenWords.forEach((item, i) => {
        const pill = document.createElement('button');
        pill.type = 'button';
        const isCurrent = i === idx;
        pill.className = isCurrent
          ? 'px-2 py-0.5 rounded-lg bg-brand-600/30 text-brand-200 text-[10px] font-bold transition'
          : 'px-2 py-0.5 rounded-lg bg-white/5 hover:bg-white/10 text-slate-300 text-[10px] font-medium transition';
        pill.textContent = `${i + 1}. ${item.word} (${item.meaning_vi})`;
        pill.addEventListener('click', () => {
          this.dailyLockScreenIndex = i;
          this.updateDailyLockScreenCard(true);
        });
        allListWrap.appendChild(pill);
      });
    }

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator && typeof MediaMetadata !== 'undefined') {
      try {
        const artworkUrl = await this.buildLockScreenArtwork(
          w,
          idx,
          total,
          this.dailyLockScreenTopicLabel,
          this.dailyLockScreenWords
        );
        const allCompact = this.dailyLockScreenWords
          .map((item, i) => `${i + 1}.${item.word}: ${item.meaning_vi}`)
          .join(' • ');

        navigator.mediaSession.metadata = new MediaMetadata({
          title: `${w.word} — ${w.meaning_vi || ''}`.trim(),
          artist: `[${idx + 1}/${total}] ${w.ipa ? w.ipa + ' • ' : ''}${this.dailyLockScreenWords.map(item => item.word).join(', ')}`,
          album: allCompact,
          artwork: [
            ...(artworkUrl ? [
              { src: artworkUrl, sizes: '1024x1024', type: 'image/png' },
              { src: artworkUrl, sizes: '512x512', type: 'image/png' }
            ] : []),
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' }
          ]
        });
        navigator.mediaSession.playbackState = 'playing';
        if (typeof navigator.mediaSession.setPositionState === 'function') {
          navigator.mediaSession.setPositionState({ duration: 6, playbackRate: 1, position: 0 });
        }
      } catch (err) {
        // Ignore unsupported metadata/position errors
      }
    }

    if (speakWord) {
      AudioPlayer.speak(w.word);
    }
  }

  stepDailyLockScreenWord(delta = 1) {
    if (!this.dailyLockScreenWords || this.dailyLockScreenWords.length === 0) return;
    const total = this.dailyLockScreenWords.length;
    this.dailyLockScreenIndex = (((this.dailyLockScreenIndex + delta) % total) + total) % total;
    if (this.lockScreenAudio && this.dailyLockScreenPlaying) {
      try {
        this.lockScreenAudio.currentTime = 0;
        if (this.lockScreenAudio.paused) this.lockScreenAudio.play().catch(() => {});
      } catch (err) {}
    }
    this.updateDailyLockScreenCard(true);
  }

  stopDailyLockScreenPlayer() {
    this.dailyLockScreenPlaying = false;
    if (this.dailyLockScreenTimer) {
      clearTimeout(this.dailyLockScreenTimer);
      this.dailyLockScreenTimer = null;
    }
    if (this.lockScreenAudio) {
      try {
        this.lockScreenAudio.onended = null;
        this.lockScreenAudio.pause();
        this.lockScreenAudio.currentTime = 0;
      } catch (err) {}
    }
    if (typeof window !== 'undefined' && 'speechSynthesis' in window) {
      window.speechSynthesis.cancel();
    }
    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator) {
      try {
        navigator.mediaSession.playbackState = 'none';
      } catch (err) {}
    }
    const lockAudioBtn = document.getElementById('btn-daily-lockscreen-audio');
    if (lockAudioBtn) lockAudioBtn.textContent = 'Màn hình khóa';
    document.getElementById('daily-lockscreen-status')?.classList.add('hidden');
    this.closeLockScreenFullscreen();
  }

  async sendDailyWordsNotification(dailyWords = [], dateStr = '', topicLabel = '') {
    if (!NotificationManager.isSupported()) {
      alert('Trên iPhone, bạn hãy bấm "Chia sẻ → Thêm vào MH chính" (iOS 16.4+) rồi mở app từ màn hình chính để bật thông báo màn hình khóa!');
      return;
    }
    const granted = await NotificationManager.requestPermission();
    if (!granted) {
      alert('Vui lòng cấp quyền Thông báo để đẩy danh sách từ vựng hôm nay lên màn hình khóa.');
      return;
    }

    const preview = dailyWords.map((w, i) => `${i + 1}. ${w.word}: ${w.meaning_vi}`).join('\n');
    const scopeTxt = topicLabel && topicLabel !== 'Tất cả chủ đề' ? ` [${topicLabel}]` : '';
    const ok = NotificationManager.sendLocalNotification(
      `📅 ${dailyWords.length} từ vựng hôm nay${scopeTxt} (${dateStr})`,
      preview
    );
    if (!ok) {
      alert('Không thể gửi thông báo lúc này. Kiểm tra lại quyền thông báo của ứng dụng.');
    }
  }

  toggleDailyLockScreenAudio(dailyWords = [], topicLabel = 'Tất cả chủ đề') {
    if (!this.isVipUser()) {
      this.openVipModal();
      alert('Tính năng phát khung thẻ từ vựng lên Màn hình khóa (Now Playing) dành riêng cho tài khoản VIP. Vui lòng nâng cấp để sử dụng!');
      return;
    }

    if (this.dailyLockScreenPlaying) {
      this.stopDailyLockScreenPlayer();
      return;
    }

    if (!dailyWords || dailyWords.length === 0) return;
    this.dailyLockScreenWords = dailyWords;
    this.dailyLockScreenIndex = 0;
    this.dailyLockScreenTopicLabel = topicLabel || 'Tất cả chủ đề';
    this.dailyLockScreenPlaying = true;

    const lockAudioBtn = document.getElementById('btn-daily-lockscreen-audio');
    if (lockAudioBtn) lockAudioBtn.textContent = 'Tắt màn hình khóa';

    const statusCard = document.getElementById('daily-lockscreen-status');
    statusCard?.classList.remove('hidden');

    const prevBtn = document.getElementById('btn-lockscreen-prev');
    const nextBtn = document.getElementById('btn-lockscreen-next');
    const expandBtn = document.getElementById('btn-lockscreen-expand');
    const fsCloseBtn = document.getElementById('btn-lockscreen-fs-close');
    const fsStopBtn = document.getElementById('btn-lockscreen-fs-stop');
    const fsPrevBtn = document.getElementById('btn-lockscreen-fs-prev');
    const fsNextBtn = document.getElementById('btn-lockscreen-fs-next');

    if (prevBtn) prevBtn.onclick = () => this.stepDailyLockScreenWord(-1);
    if (nextBtn) nextBtn.onclick = () => this.stepDailyLockScreenWord(1);
    if (expandBtn) expandBtn.onclick = () => this.openLockScreenFullscreen();
    if (fsCloseBtn) fsCloseBtn.onclick = () => this.closeLockScreenFullscreen();
    if (fsStopBtn) fsStopBtn.onclick = () => this.stopDailyLockScreenPlayer();
    if (fsPrevBtn) fsPrevBtn.onclick = () => this.stepDailyLockScreenWord(-1);
    if (fsNextBtn) fsNextBtn.onclick = () => this.stepDailyLockScreenWord(1);

    // Open full-screen lock-screen board right away for immediate full-screen visibility
    this.openLockScreenFullscreen();

    if (typeof navigator !== 'undefined' && 'mediaSession' in navigator && typeof navigator.mediaSession.setActionHandler === 'function') {
      try {
        navigator.mediaSession.setActionHandler('previoustrack', () => this.stepDailyLockScreenWord(-1));
        navigator.mediaSession.setActionHandler('nexttrack', () => this.stepDailyLockScreenWord(1));
        navigator.mediaSession.setActionHandler('pause', () => this.stopDailyLockScreenPlayer());
        navigator.mediaSession.setActionHandler('stop', () => this.stopDailyLockScreenPlayer());
        navigator.mediaSession.setActionHandler('play', () => {
          if (!this.dailyLockScreenPlaying) {
            this.toggleDailyLockScreenAudio(this.dailyLockScreenWords, this.dailyLockScreenTopicLabel);
          }
        });
      } catch (err) {
        // Ignore unsupported action handlers
      }
    }

    // Start real HTML5 audio stream inside user click gesture so iOS displays Now Playing Lock Screen card
    if (typeof Audio !== 'undefined') {
      if (!this.lockScreenAudio) {
        this.lockScreenAudio = new Audio(this.getSilentCarrierWavUrl(6));
        this.lockScreenAudio.setAttribute('playsinline', '');
        this.lockScreenAudio.preload = 'auto';
      }
      this.lockScreenAudio.onended = () => {
        if (!this.dailyLockScreenPlaying) return;
        this.stepDailyLockScreenWord(1);
        this.lockScreenAudio.currentTime = 0;
        this.lockScreenAudio.play().catch(() => {});
      };
      this.lockScreenAudio.currentTime = 0;
      this.lockScreenAudio.play().catch(() => {});
    } else {
      // Fallback timer in non-Audio test/desktop contexts
      const scheduleTick = () => {
        if (!this.dailyLockScreenPlaying) return;
        this.dailyLockScreenTimer = setTimeout(() => {
          if (!this.dailyLockScreenPlaying) return;
          this.stepDailyLockScreenWord(1);
          scheduleTick();
        }, 5000);
      };
      scheduleTick();
    }

    this.updateDailyLockScreenCard(true);
  }

  renderStudyTopicPills() {
    const pillsWrap = document.getElementById('study-topic-pills');
    if (!pillsWrap) return;
    pillsWrap.innerHTML = '';

    const activeTopicId = this.currentStudyTopic?.id || null;
    const activeTopicObj = activeTopicId ? this.topics.find(t => t.id === activeTopicId) : null;
    const parentGroup = activeTopicObj?.parent_id
      ? this.topics.find(t => t.id === activeTopicObj.parent_id)
      : null;

    // Khi học từ trong Sổ tay ghi nhớ (notes), ẩn thanh pills để giao diện gọn gàng tuyệt đối
    if (this.listFilter === 'notes' || this.currentStudyTopic?.id === 'notes') {
      pillsWrap.classList.add('hidden');
      return;
    }
    pillsWrap.classList.remove('hidden');

    const accessibleAll = this.getAccessibleVocabularies();

    const createPill = (id, icon, label, words, isLocked = false) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      const isSelected = activeTopicId === id && !isLocked;
      btn.className = `px-2.5 py-1 rounded-full text-[11px] font-bold shrink-0 transition ${
        isSelected
          ? 'bg-brand-600 text-white shadow-xs'
          : isLocked
            ? 'bg-slate-100 text-slate-400 hover:bg-slate-200'
            : 'bg-slate-100 text-slate-700 hover:bg-slate-200'
      }`;
      btn.textContent = label;
      btn.addEventListener('click', () => {
        if (isLocked) {
          this.openVipModal();
          return;
        }
        this.startStudy(words, label, icon, 'all', id);
      });
      return btn;
    };

    if (parentGroup) {
      // Chỉ hiển thị các chủ đề con thuộc cùng nhóm/chương hiện tại (ví dụ TOEIC chỉ gồm 6-7 chủ đề con, KHÔNG dồn 42 chủ đề bừa bộn)
      const siblingTopics = this.topics.filter(t => t.parent_id === parentGroup.id);
      const childIds = new Set(siblingTopics.map(c => c.id));
      const groupVocabs = accessibleAll.filter(v => childIds.has(v.topic_id));
      const allInGroupLabel = `Tất cả ${parentGroup.title_vi} (${groupVocabs.length})`;

      pillsWrap.appendChild(createPill(null, parentGroup.icon, allInGroupLabel, groupVocabs, false));

      siblingTopics.forEach(t => {
        const unlocked = this.isTopicAccessible(t.id);
        const rawCount = this.vocabularies.filter(v => v.topic_id === t.id).length;
        const list = unlocked ? this.getTopicWordsForUser(t.id) : [];
        const pillLabel = unlocked
          ? (list.length < rawCount ? `${t.title_vi} (${list.length}/${rawCount})` : `${t.title_vi} (${list.length})`)
          : `${t.title_vi} (VIP)`;
        pillsWrap.appendChild(createPill(t.id, t.icon, pillLabel, list, !unlocked));
      });
    } else {
      // Nếu đang xem danh mục chung, hiển thị 5 nhóm chương lớn
      const allLabel = this.isVipUser()
        ? `Tất cả (${accessibleAll.length})`
        : `Tất cả Free (${accessibleAll.length})`;
      pillsWrap.appendChild(createPill(null, '📚', allLabel, accessibleAll, false));

      const groups = this.topics.filter(t => t.is_group);
      groups.forEach(g => {
        const children = this.topics.filter(c => c.parent_id === g.id);
        const childIds = new Set(children.map(c => c.id));
        const gVocabs = accessibleAll.filter(v => childIds.has(v.topic_id));
        pillsWrap.appendChild(createPill(g.id, g.icon, `${g.title_vi} (${gVocabs.length})`, gVocabs, false));
      });
    }
  }

  startStudy(wordsList, topicTitle = 'Học từ vựng', topicIcon = '📖', initialFilter = 'all', topicId = null) {
    if (topicId && !this.isTopicAccessible(topicId)) {
      this.openVipModal();
      return;
    }

    let safeWords = Array.isArray(wordsList) ? wordsList : [];
    let lockedRemainder = 0;
    if (!this.isVipUser()) {
      const accessibleSet = this.getAccessibleWordIdSet();
      const filtered = safeWords.filter(w => accessibleSet.has(w.id));
      if (topicId) {
        const rawTopicWords = this.vocabularies.filter(v => v.topic_id === topicId);
        safeWords = filtered.length > 0 ? filtered.slice(0, 100) : rawTopicWords.slice(0, 100);
        lockedRemainder = Math.max(0, rawTopicWords.length - safeWords.length);
      } else {
        safeWords = filtered;
        lockedRemainder = Math.max(0, this.vocabularies.length - accessibleSet.size);
      }
    }

    if (safeWords.length === 0) {
      alert('Chưa có từ vựng nào trong danh mục này.');
      return;
    }
    this.studyWords = safeWords;
    this.studyLockedRemainder = lockedRemainder;
    this.currentStudyTopic = { id: topicId, title: topicTitle, icon: topicIcon };
    this.listFilter = initialFilter === 'noted' || initialFilter === 'notes' ? 'noted' : 'all';
    this.listSearchQuery = '';
    this.currentPage = 1;
    this.pageSize = 25;
    const searchInput = document.getElementById('study-search-input');
    if (searchInput) searchInput.value = '';

    // Update topic title & count
    document.getElementById('study-topic-title').textContent = topicTitle;
    document.getElementById('study-topic-icon').textContent = topicIcon;
    const countEl = document.getElementById('study-topic-count');
    if (countEl) countEl.textContent = `${safeWords.length} từ vựng`;

    this.switchView('study');
    this.renderStudyTopicPills();
    this.renderTopicWordsList();
  }

  renderTopicWordsList() {
    const container = document.getElementById('topic-words-container');
    if (!container) return;
    container.innerHTML = '';

    // Filter words if 'noted' (bookmarked or has personal note) filter active or search query present
    const rawQuery = (this.listSearchQuery || '').trim().toLowerCase();
    const normQuery = removeVietnameseTones(rawQuery);
    const displayWords = this.studyWords.filter(w => {
      const noteText = Storage.getWordNote(w.id);
      const isSaved = Storage.isWordBookmarked(w.id) || noteText.trim().length > 0;
      if (this.listFilter === 'noted' && !isSaved) return false;
      if (!rawQuery) return true;

      const wordLower = (w.word || '').toLowerCase();
      const meaningRaw = (w.meaning_vi || '').toLowerCase();
      const meaningNorm = removeVietnameseTones(meaningRaw);
      const expRaw = (w.explanation_vi || '').toLowerCase();
      const expNorm = removeVietnameseTones(expRaw);
      const usageRaw = (w.usage_notes || '').toLowerCase();
      const usageNorm = removeVietnameseTones(usageRaw);
      const noteLower = noteText.toLowerCase();
      const noteNorm = removeVietnameseTones(noteLower);

      return (
        wordLower.includes(rawQuery) ||
        meaningRaw.includes(rawQuery) ||
        meaningNorm.includes(normQuery) ||
        expRaw.includes(rawQuery) ||
        expNorm.includes(normQuery) ||
        usageRaw.includes(rawQuery) ||
        usageNorm.includes(normQuery) ||
        noteLower.includes(rawQuery) ||
        noteNorm.includes(normQuery)
      );
    });

    // Update filter pill styles
    const btnAll = document.getElementById('btn-filter-all');
    const btnNoted = document.getElementById('btn-filter-noted');
    if (this.listFilter === 'all') {
      btnAll?.classList.add('bg-brand-50', 'text-brand-700', 'font-bold');
      btnAll?.classList.remove('bg-slate-100', 'text-slate-600', 'font-medium');
      btnNoted?.classList.remove('bg-brand-50', 'text-brand-700', 'font-bold');
      btnNoted?.classList.add('bg-slate-100', 'text-slate-600', 'font-medium');
    } else {
      btnNoted?.classList.add('bg-brand-50', 'text-brand-700', 'font-bold');
      btnNoted?.classList.remove('bg-slate-100', 'text-slate-600', 'font-medium');
      btnAll?.classList.remove('bg-brand-50', 'text-brand-700', 'font-bold');
      btnAll?.classList.add('bg-slate-100', 'text-slate-600', 'font-medium');
    }

    if (displayWords.length === 0) {
      if (rawQuery) {
        container.innerHTML = `
          <div class="text-center py-8 px-4 bg-slate-50/80 rounded-2xl">
            <p class="text-xs font-bold text-slate-700">Không tìm thấy từ nào phù hợp với "${this.listSearchQuery}"</p>
            <p class="text-[11px] text-slate-400 mt-1">Thử gõ từ khóa ngắn hơn hoặc gõ không dấu.</p>
          </div>
        `;
      } else {
        container.innerHTML = `
          <div class="text-center py-8 px-4 bg-slate-50/80 rounded-2xl">
            <p class="text-xs font-bold text-slate-700">Chưa có từ nào được đánh dấu hoặc ghi chú</p>
            <p class="text-[11px] text-slate-400 mt-1">Chuyển về tab "Tất cả" để đánh dấu từ cần học lại lần sau.</p>
          </div>
        `;
      }
      return;
    }

    const getSpeechRate = () => parseFloat(Storage.getSettings().speech_rate) || 1.0;

    // Offset/Positional Pagination (page numbers, not cursor load-more)
    const pageSize = this.pageSize || 25;
    const { items: pagedWords, page, totalPages, startIndex, endIndex, totalItems } = paginateList(
      displayWords,
      this.currentPage || 1,
      pageSize
    );
    this.currentPage = page;

    // Compact Pagination Summary at top of list
    const summaryBar = document.createElement('div');
    summaryBar.className = 'flex items-center justify-between text-[11px] text-slate-500 px-1';
    summaryBar.innerHTML = `<span>Hiển thị <strong>${startIndex + 1}–${endIndex}</strong> / <strong>${totalItems}</strong> từ</span><span>Trang <strong>${page}</strong> / ${totalPages}</span>`;
    container.appendChild(summaryBar);

    pagedWords.forEach((word) => {
      const existingNote = Storage.getWordNote(word.id);
      let isBookmarked = Storage.isWordBookmarked(word.id);
      const ex = word.examples && word.examples[0] ? word.examples[0] : null;
      const collocationsText = Array.isArray(word.collocations) && word.collocations.length > 0
        ? word.collocations.join(', ')
        : '';

      const isGrammar = String(word.topic_id || '').startsWith('gram_') || (this.currentStudyTopic && String(this.currentStudyTopic.id || '').startsWith('gram_'));

      if (isGrammar) {
        const item = document.createElement('div');
        item.className = 'bg-slate-200/75 rounded-2xl p-4 space-y-3 shadow-xs';

        // 1. Top bar: Rule Name & Type Badge + Audio/Bookmark Buttons
        const topRow = document.createElement('div');
        topRow.className = 'flex items-start justify-between gap-2';

        const titleCol = document.createElement('div');
        titleCol.className = 'min-w-0 flex-1 space-y-1';

        const badgeRow = document.createElement('div');
        badgeRow.className = 'flex items-center flex-wrap gap-1.5';

        const typeBadge = document.createElement('span');
        typeBadge.className = 'px-2 py-0.5 rounded-md bg-white shadow-xs text-brand-700 text-[10px] font-black uppercase tracking-wider';
        typeBadge.textContent = word.part_of_speech || 'Ngữ pháp';
        badgeRow.appendChild(typeBadge);

        const ruleHeading = document.createElement('h4');
        ruleHeading.className = 'text-base font-black text-slate-900 leading-snug';
        ruleHeading.textContent = word.word;

        titleCol.appendChild(badgeRow);
        titleCol.appendChild(ruleHeading);

        const actionsCol = document.createElement('div');
        actionsCol.className = 'flex items-center space-x-1.5 shrink-0';

        const speakBtn = document.createElement('button');
        speakBtn.type = 'button';
        speakBtn.className = 'w-9 h-9 rounded-full bg-white shadow-xs text-brand-600 hover:bg-brand-50 flex items-center justify-center transition active:scale-90';
        speakBtn.title = 'Nghe phát âm câu ví dụ';
        speakBtn.setAttribute('aria-label', `Nghe ví dụ ${word.word}`);
        speakBtn.innerHTML = `<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" /></svg>`;
        speakBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          if (ex && ex.en) {
            AudioPlayer.speak(ex.en, 'en-US', getSpeechRate());
          } else {
            AudioPlayer.speak(word.word, 'en-US', getSpeechRate());
          }
        });

        const noteToggleBtn = document.createElement('button');
        noteToggleBtn.type = 'button';
        const applyBookmarkStyle = () => {
          noteToggleBtn.title = isBookmarked ? 'Đã lưu công thức' : 'Lưu công thức ngữ pháp';
          noteToggleBtn.className = `w-9 h-9 rounded-full flex items-center justify-center transition active:scale-90 ${
            isBookmarked ? 'bg-brand-600 text-white' : 'bg-white shadow-xs text-slate-400 hover:bg-slate-100'
          }`;
          noteToggleBtn.innerHTML = `<svg class="w-4 h-4" fill="${isBookmarked ? 'currentColor' : 'none'}" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.1" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" /></svg>`;
        };
        applyBookmarkStyle();
        noteToggleBtn.addEventListener('click', (e) => {
          e.stopPropagation();
          isBookmarked = Storage.toggleWordBookmark(word.id);
          applyBookmarkStyle();
          if (this.listFilter === 'noted' && !isBookmarked && !existingNote.trim()) {
            this.renderTopicWordsList();
          }
        });

        actionsCol.appendChild(speakBtn);
        actionsCol.appendChild(noteToggleBtn);

        topRow.appendChild(titleCol);
        topRow.appendChild(actionsCol);
        item.appendChild(topRow);

        // 2. High-contrast Formula Box
        if (word.ipa) {
          const formulaBox = document.createElement('div');
          formulaBox.className = 'bg-[#061529] text-cyan-300 rounded-xl p-3 shadow-xs space-y-1';
          formulaBox.innerHTML = `
            <div class="flex items-center justify-between text-[10px] font-bold uppercase tracking-wider text-slate-400">
              <span>📐 CÔNG THỨC / CẤU TRÚC</span>
            </div>
            <p class="text-xs font-mono font-bold text-cyan-300 leading-relaxed select-text break-words">${word.ipa}</p>
          `;
          item.appendChild(formulaBox);
        }

        // 3. Meaning & Usage
        const contentBox = document.createElement('div');
        contentBox.className = 'bg-white shadow-xs rounded-xl p-3 space-y-1.5';
        contentBox.innerHTML = `
          <p class="text-xs font-bold text-slate-900 leading-snug">${word.meaning_vi || ''}</p>
          ${word.explanation_vi ? `<p class="text-[11px] text-slate-600 leading-relaxed pt-1.5 border-t border-slate-100 whitespace-pre-line">${word.explanation_vi}</p>` : ''}
        `;
        item.appendChild(contentBox);

        // 4. Signal words / Usage notes badge
        if (word.usage_notes) {
          const usageBox = document.createElement('div');
          usageBox.className = 'bg-brand-50 rounded-xl p-2.5 text-[11px] text-brand-900 leading-relaxed font-medium';
          usageBox.textContent = `📌 ${word.usage_notes}`;
          item.appendChild(usageBox);
        }

        // 5. Bilingual Examples
        if (word.examples && word.examples.length > 0) {
          const exBox = document.createElement('div');
          exBox.className = 'bg-white shadow-xs rounded-xl p-3 space-y-2';
          const exLabel = document.createElement('p');
          exLabel.className = 'text-[10px] font-bold uppercase tracking-wider text-slate-400';
          exLabel.textContent = 'Ví dụ minh họa:';
          exBox.appendChild(exLabel);

          word.examples.forEach(itemEx => {
            const row = document.createElement('div');
            row.className = 'flex items-start justify-between gap-2 text-xs';
            const textWrap = document.createElement('div');
            textWrap.className = 'min-w-0 flex-1 space-y-0.5';
            textWrap.innerHTML = `
              <p class="font-bold text-slate-900 italic">"${itemEx.en}"</p>
              <p class="text-[11px] text-slate-500">${itemEx.vi}</p>
            `;
            const btn = document.createElement('button');
            btn.type = 'button';
            btn.className = 'text-[10px] font-bold text-brand-600 shrink-0 hover:underline pt-0.5';
            btn.textContent = '🔊';
            btn.addEventListener('click', () => AudioPlayer.speak(itemEx.en, 'en-US', getSpeechRate()));

            row.appendChild(textWrap);
            row.appendChild(btn);
            exBox.appendChild(row);
          });
          item.appendChild(exBox);
        }

        // 6. Action Drawer (Mark Understood + Note)
        const footerRow = document.createElement('div');
        footerRow.className = 'flex items-center justify-between gap-2 pt-1';

        const markLearnedBtn = document.createElement('button');
        markLearnedBtn.type = 'button';
        const wordProg = Storage.getWordProgress(word.id);
        const isLearned = wordProg && wordProg.level >= 2;
        markLearnedBtn.className = `px-3 py-1.5 rounded-xl text-xs font-bold transition shadow-xs ${
          isLearned
            ? 'bg-brand-600 text-white'
            : 'bg-white shadow-xs text-slate-700 hover:bg-slate-50'
        }`;
        markLearnedBtn.textContent = isLearned ? '✓ Đã thuộc quy tắc' : 'Đánh dấu đã hiểu';
        markLearnedBtn.addEventListener('click', () => {
          Storage.saveWordRating(word.id, 'easy');
          this.updateHeaderStreak();
          markLearnedBtn.className = 'px-3 py-1.5 rounded-xl text-xs font-bold bg-brand-600 text-white shadow-xs';
          markLearnedBtn.textContent = '✓ Đã thuộc quy tắc';
        });

        const gramNoteBtn = document.createElement('button');
        gramNoteBtn.type = 'button';
        gramNoteBtn.className = 'px-3 py-1.5 rounded-xl text-xs font-bold bg-white shadow-xs text-slate-700 hover:bg-slate-50 transition flex items-center gap-1.5';
        gramNoteBtn.innerHTML = `<span>📝</span><span>${existingNote ? 'Xem ghi chú (Phóng to)' : 'Ghi chú cá nhân'}</span>`;
        gramNoteBtn.addEventListener('click', () => {
          this.openNoteZoomModal(word);
        });

        footerRow.appendChild(markLearnedBtn);
        footerRow.appendChild(gramNoteBtn);
        item.appendChild(footerRow);

        container.appendChild(item);
        return;
      }

      const item = document.createElement('div');
      item.className = 'bg-slate-200/75 rounded-2xl p-3.5 space-y-2';

      // Compact Main Row: Từ vựng + IPA + Từ loại (POS) + Dịch | Button Sound + Icon Đánh dấu học lại
      // Ấn vào từ để xem chi tiết
      const mainRow = document.createElement('div');
      mainRow.className = 'flex items-center justify-between gap-2.5';

      const infoCol = document.createElement('div');
      infoCol.className = 'min-w-0 flex-1 space-y-0.5 cursor-pointer select-none';
      infoCol.title = 'Ấn để xem chi tiết từ vựng';

      const wordLine = document.createElement('div');
      wordLine.className = 'flex items-baseline flex-wrap gap-x-2 gap-y-0.5';

      const wordHeading = document.createElement('h4');
      wordHeading.className = 'text-base font-black text-slate-900';
      wordHeading.textContent = word.word;

      const ipaText = document.createElement('span');
      ipaText.className = 'text-xs text-slate-400 font-medium';
      ipaText.textContent = word.ipa || '';

      const posBadge = document.createElement('span');
      posBadge.className = 'px-2 py-0.5 rounded bg-brand-50 text-brand-700 text-[10px] font-bold uppercase';
      posBadge.textContent = word.part_of_speech || 'word';

      wordLine.appendChild(wordHeading);
      if (word.ipa) wordLine.appendChild(ipaText);
      wordLine.appendChild(posBadge);

      const meaningDiv = document.createElement('p');
      meaningDiv.className = 'text-sm font-bold text-brand-600 leading-snug';
      meaningDiv.textContent = word.meaning_vi;

      infoCol.appendChild(wordLine);
      infoCol.appendChild(meaningDiv);

      // Right Action Buttons: Sound + Đánh dấu học lại lần sau
      const actionsCol = document.createElement('div');
      actionsCol.className = 'flex items-center space-x-1.5 shrink-0';

      const speakBtn = document.createElement('button');
      speakBtn.type = 'button';
      speakBtn.className = 'w-9 h-9 rounded-full bg-white text-brand-600 hover:bg-brand-50 flex items-center justify-center transition active:scale-90';
      speakBtn.title = 'Nghe phát âm';
      speakBtn.setAttribute('aria-label', `Phát âm ${word.word}`);
      speakBtn.innerHTML = `<svg class="w-4 h-4" fill="none" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.2" d="M15.536 8.464a5 5 0 010 7.072m2.828-9.9a9 9 0 010 12.728M5.586 15H4a1 1 0 01-1-1v-4a1 1 0 011-1h1.586l4.707-4.707C10.923 3.663 12 4.109 12 5v14c0 .891-1.077 1.337-1.707.707L5.586 15z" /></svg>`;
      speakBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        AudioPlayer.speak(word.word, 'en-US', getSpeechRate());
      });

      const noteToggleBtn = document.createElement('button');
      noteToggleBtn.type = 'button';
      const applyBookmarkStyle = () => {
        noteToggleBtn.title = isBookmarked
          ? 'Đã đánh dấu học lại lần sau (ấn để bỏ)'
          : 'Đánh dấu học lại lần sau';
        noteToggleBtn.setAttribute('aria-label', `Đánh dấu học lại ${word.word}`);
        noteToggleBtn.setAttribute('aria-pressed', isBookmarked ? 'true' : 'false');
        noteToggleBtn.className = `w-9 h-9 rounded-full flex items-center justify-center transition active:scale-90 ${
          isBookmarked
            ? 'bg-brand-600 text-white'
            : 'bg-white text-slate-400 hover:bg-slate-100'
        }`;
        noteToggleBtn.innerHTML = `<svg class="w-4 h-4" fill="${isBookmarked ? 'currentColor' : 'none'}" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.1" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" /></svg>`;
      };
      applyBookmarkStyle();

      actionsCol.appendChild(speakBtn);
      actionsCol.appendChild(noteToggleBtn);

      mainRow.appendChild(infoCol);
      mainRow.appendChild(actionsCol);

      // Expandable Detail + Note Drawer (Hidden until clicking word)
      const drawer = document.createElement('div');
      drawer.className = 'hidden pt-2.5 mt-1 border-t border-slate-200/70 space-y-2';

      const detailMeta = document.createElement('div');
      detailMeta.className = 'flex items-center justify-between gap-2';
      const detailLabel = document.createElement('span');
      detailLabel.className = 'text-[10px] font-bold uppercase tracking-wider text-slate-400';
      detailLabel.textContent = isBookmarked ? 'Đã đánh dấu học lại lần sau' : 'Chi tiết từ vựng';
      const markLearnedBtn = document.createElement('button');
      markLearnedBtn.type = 'button';
      const wordProg = Storage.getWordProgress(word.id);
      const isLearned = wordProg && wordProg.level >= 2;
      markLearnedBtn.className = `px-2 py-0.5 rounded-lg text-[10px] font-bold transition ${
        isLearned
          ? 'bg-brand-600 text-white'
          : 'bg-white text-slate-600 hover:bg-brand-50 hover:text-brand-700'
      }`;
      markLearnedBtn.textContent = isLearned ? '✓ Đã thuộc' : 'Đánh dấu đã thuộc';
      markLearnedBtn.addEventListener('click', () => {
        Storage.saveWordRating(word.id, 'easy');
        this.updateHeaderStreak();
        markLearnedBtn.className = 'px-2 py-0.5 rounded-lg text-[10px] font-bold bg-brand-600 text-white';
        markLearnedBtn.textContent = '✓ Đã thuộc';
      });
      detailMeta.appendChild(detailLabel);
      detailMeta.appendChild(markLearnedBtn);
      drawer.appendChild(detailMeta);

      if (word.explanation_vi || word.usage_notes || collocationsText || ex) {
        const extraBox = document.createElement('div');
        extraBox.className = 'text-[11px] text-slate-600 bg-white p-2.5 rounded-xl space-y-1 leading-relaxed';
        if (word.explanation_vi) {
          const p = document.createElement('p');
          p.textContent = `Giải thích: ${word.explanation_vi}`;
          extraBox.appendChild(p);
        }
        if (word.usage_notes) {
          const p = document.createElement('p');
          p.textContent = `Cách dùng: ${word.usage_notes}`;
          extraBox.appendChild(p);
        }
        if (collocationsText) {
          const p = document.createElement('p');
          p.textContent = `Cụm từ đi kèm: ${collocationsText}`;
          extraBox.appendChild(p);
        }
        if (ex) {
          const exRow = document.createElement('div');
          exRow.className = 'pt-1 flex items-start justify-between gap-2';
          const p = document.createElement('p');
          p.className = 'italic text-slate-700 flex-1';
          p.textContent = `"${ex.en}" — ${ex.vi}`;
          const exSpeak = document.createElement('button');
          exSpeak.type = 'button';
          exSpeak.className = 'text-[10px] font-bold text-brand-600 shrink-0 hover:underline';
          exSpeak.textContent = 'Nghe câu';
          exSpeak.addEventListener('click', () => AudioPlayer.speak(ex.en, 'en-US', getSpeechRate()));
          exRow.appendChild(p);
          exRow.appendChild(exSpeak);
          extraBox.appendChild(exRow);
        }
        drawer.appendChild(extraBox);
      }

      const noteSection = document.createElement('div');
      noteSection.className = `p-2.5 rounded-xl space-y-1.5 ${existingNote ? 'bg-brand-50/70' : 'bg-white'}`;

      const noteHeader = document.createElement('div');
      noteHeader.className = 'flex items-center justify-between';
      const noteLabelWrap = document.createElement('div');
      noteLabelWrap.className = 'flex items-center gap-1.5';
      const noteLabel = document.createElement('label');
      noteLabel.className = 'text-[11px] font-bold text-slate-700';
      noteLabel.textContent = 'Ghi chú của bạn:';
      const noteSavedBadge = document.createElement('span');
      noteSavedBadge.className = 'text-[10px] text-brand-600 font-bold hidden';
      noteSavedBadge.textContent = 'Đã lưu ✓';
      noteLabelWrap.appendChild(noteLabel);
      noteLabelWrap.appendChild(noteSavedBadge);

      const zoomNoteBtn = document.createElement('button');
      zoomNoteBtn.type = 'button';
      zoomNoteBtn.className = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-slate-100 hover:bg-slate-200 text-slate-700 text-[10px] font-bold transition active:scale-95';
      zoomNoteBtn.innerHTML = '<span>⤢</span><span>Phóng to</span>';
      zoomNoteBtn.title = 'Phóng to ô ghi chú';
      zoomNoteBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        this.openNoteZoomModal(word);
      });

      noteHeader.appendChild(noteLabelWrap);
      noteHeader.appendChild(zoomNoteBtn);

      const noteTextarea = document.createElement('textarea');
      noteTextarea.rows = 2;
      noteTextarea.placeholder = 'Nhập mẹo nhớ, ngữ cảnh hoặc bấm Phóng to...';
      noteTextarea.className = 'w-full text-xs p-2 rounded-xl bg-slate-50 focus:bg-white outline-none resize-none cursor-pointer';
      noteTextarea.value = existingNote;
      noteTextarea.addEventListener('click', () => {
        this.openNoteZoomModal(word);
      });

      const noteFooter = document.createElement('div');
      noteFooter.className = 'flex items-center justify-between gap-2';
      const noteHint = document.createElement('span');
      noteHint.className = 'text-[10px] text-slate-400';
      noteHint.textContent = 'Tự động lưu hoặc bấm Lưu';

      const saveNoteBtn = document.createElement('button');
      saveNoteBtn.type = 'button';
      saveNoteBtn.className = 'px-2.5 py-1 rounded-lg bg-brand-600 hover:bg-brand-700 text-white text-[11px] font-bold transition active:scale-95';
      saveNoteBtn.textContent = 'Lưu ghi chú';

      let itemSaveTimer = null;
      const commitItemNote = (showFlash = true) => {
        const val = noteTextarea.value;
        Storage.saveWordNote(word.id, val);
        const hasNote = Boolean(val.trim());
        noteSection.className = `p-2.5 rounded-xl space-y-1.5 ${hasNote ? 'bg-brand-50/70' : 'bg-white'}`;
        if (showFlash) {
          noteSavedBadge.classList.remove('hidden');
          setTimeout(() => noteSavedBadge.classList.add('hidden'), 1800);
        }
      };

      noteTextarea.addEventListener('input', () => {
        clearTimeout(itemSaveTimer);
        itemSaveTimer = setTimeout(() => commitItemNote(true), 500);
      });
      noteTextarea.addEventListener('blur', () => commitItemNote(false));
      saveNoteBtn.addEventListener('click', () => {
        clearTimeout(itemSaveTimer);
        commitItemNote(true);
      });

      // Click word text -> toggle full detail drawer
      infoCol.addEventListener('click', () => {
        drawer.classList.toggle('hidden');
      });

      // Click bookmark button -> toggle bookmark / mark for next study session
      noteToggleBtn.addEventListener('click', (e) => {
        e.stopPropagation();
        isBookmarked = Storage.toggleWordBookmark(word.id);
        applyBookmarkStyle();
        detailLabel.textContent = isBookmarked ? 'Đã đánh dấu học lại lần sau' : 'Chi tiết từ vựng';
        if (this.listFilter === 'noted' && !isBookmarked && !noteTextarea.value.trim()) {
          this.renderTopicWordsList();
        }
      });

      noteFooter.appendChild(noteHint);
      noteFooter.appendChild(saveNoteBtn);
      noteSection.appendChild(noteHeader);
      noteSection.appendChild(noteTextarea);
      noteSection.appendChild(noteFooter);
      drawer.appendChild(noteSection);

      item.appendChild(mainRow);
      item.appendChild(drawer);
      container.appendChild(item);
    });

    // Positional Page-Number Pagination Bar
    if (totalPages > 1) {
      const goToPage = (targetPage) => {
        this.currentPage = targetPage;
        this.renderTopicWordsList();
        const scrollEl = document.getElementById('study-list-mode');
        if (scrollEl) scrollEl.scrollTop = 0;
      };

      const pagerWrap = document.createElement('div');
      pagerWrap.id = 'study-pagination';
      pagerWrap.className = 'pt-2 pb-4 flex flex-col items-center gap-2';

      const btnRow = document.createElement('div');
      btnRow.className = 'flex items-center justify-center flex-wrap gap-1';

      const prevBtn = document.createElement('button');
      prevBtn.type = 'button';
      prevBtn.textContent = '‹ Trước';
      prevBtn.disabled = page <= 1;
      prevBtn.className = `px-2.5 py-1.5 rounded-xl text-xs font-bold border transition ${
        page <= 1
          ? 'bg-slate-50 text-slate-300 border-slate-100 cursor-not-allowed'
          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
      }`;
      prevBtn.addEventListener('click', () => goToPage(page - 1));
      btnRow.appendChild(prevBtn);

      const pageTokens = buildPageNumbers(page, totalPages);
      pageTokens.forEach((tok) => {
        if (tok === '...') {
          const dots = document.createElement('span');
          dots.className = 'px-1 text-xs text-slate-400';
          dots.textContent = '…';
          btnRow.appendChild(dots);
        } else {
          const pBtn = document.createElement('button');
          pBtn.type = 'button';
          pBtn.textContent = String(tok);
          const isActive = tok === page;
          pBtn.className = `min-w-[30px] px-2 py-1.5 rounded-xl text-xs font-bold border transition ${
            isActive
              ? 'bg-brand-600 text-white border-brand-600 shadow-xs'
              : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
          }`;
          pBtn.addEventListener('click', () => goToPage(tok));
          btnRow.appendChild(pBtn);
        }
      });

      const nextBtn = document.createElement('button');
      nextBtn.type = 'button';
      nextBtn.textContent = 'Sau ›';
      nextBtn.disabled = page >= totalPages;
      nextBtn.className = `px-2.5 py-1.5 rounded-xl text-xs font-bold border transition ${
        page >= totalPages
          ? 'bg-slate-50 text-slate-300 border-slate-100 cursor-not-allowed'
          : 'bg-white text-slate-700 border-slate-200 hover:bg-slate-50'
      }`;
      nextBtn.addEventListener('click', () => goToPage(page + 1));
      btnRow.appendChild(nextBtn);

      pagerWrap.appendChild(btnRow);

      // Quick jump dropdown when many pages exist
      if (totalPages > 5) {
        const jumpRow = document.createElement('div');
        jumpRow.className = 'flex items-center gap-1.5 text-[11px] text-slate-500';
        const jumpLabel = document.createElement('span');
        jumpLabel.textContent = 'Nhảy tới trang:';
        const jumpSelect = document.createElement('select');
        jumpSelect.className = 'px-2 py-1 rounded-lg border border-slate-200 bg-white text-xs font-bold text-slate-700';
        for (let i = 1; i <= totalPages; i++) {
          const opt = document.createElement('option');
          opt.value = String(i);
          opt.textContent = `Trang ${i}`;
          if (i === page) opt.selected = true;
          jumpSelect.appendChild(opt);
        }
        jumpSelect.addEventListener('change', (e) => goToPage(parseInt(e.target.value, 10) || 1));
        jumpRow.appendChild(jumpLabel);
        jumpRow.appendChild(jumpSelect);
        pagerWrap.appendChild(jumpRow);
      }

      container.appendChild(pagerWrap);
    }

    if (!this.isVipUser() && (this.studyLockedRemainder || 0) > 0) {
      const vipLockBanner = document.createElement('div');
      vipLockBanner.className = 'mt-3 p-4 rounded-2xl bg-[#061529] text-white flex items-center justify-between gap-3';
      vipLockBanner.innerHTML = `
        <div class="space-y-0.5 min-w-0">
          <p class="text-xs font-black text-white">Giới hạn tài khoản Miễn phí (1 chủ đề đầu • tối đa 100 từ/chương)</p>
          <p class="text-[11px] text-slate-300">Còn <strong>${this.studyLockedRemainder.toLocaleString('vi-VN')}</strong> mục đang khóa. Mở khóa toàn bộ với gói VIP.</p>
        </div>
        <button type="button" class="btn-upgrade-vip-inline px-3 py-2 rounded-xl bg-brand-600 hover:bg-brand-700 text-white text-xs font-bold shrink-0 transition">Mở khóa VIP</button>
      `;
      vipLockBanner.querySelector('.btn-upgrade-vip-inline')?.addEventListener('click', () => {
        this.openVipModal();
      });
      container.appendChild(vipLockBanner);
    }
  }

  bindStudyEvents() {
    document.getElementById('btn-filter-all')?.addEventListener('click', () => {
      this.listFilter = 'all';
      this.currentPage = 1;
      this.renderTopicWordsList();
    });
    document.getElementById('btn-filter-noted')?.addEventListener('click', () => {
      this.listFilter = 'noted';
      this.currentPage = 1;
      this.renderTopicWordsList();
    });
    document.getElementById('study-search-input')?.addEventListener('input', (e) => {
      this.listSearchQuery = e.target.value || '';
      this.currentPage = 1;
      this.renderTopicWordsList();
    });
    document.getElementById('btn-study-add-word')?.addEventListener('click', () => {
      this.openAddWordModal(this.currentStudyTopic?.id || null);
    });
    document.getElementById('btn-fetch-topic-online')?.addEventListener('click', async () => {
      if (!this.isVipUser()) {
        this.openVipModal();
        return;
      }
      const btn = document.getElementById('btn-fetch-topic-online');
      const topicId = this.currentStudyTopic?.id || 'daily_life';
      const oldText = btn ? btn.textContent : '🌐 Tải thêm';
      if (btn) {
        btn.disabled = true;
        btn.textContent = '⏳ Đang tải...';
      }
      try {
        const existingSet = new Set(this.vocabularies.map(v => (v.word || '').toLowerCase()));
        const result = await VocabApiService.fetchTopicPack(topicId, {
          ttlMs: this.getCacheTtlMs(),
          existingWords: existingSet,
          limit: 10
        });
        const existingIds = new Set(this.vocabularies.map(v => v.id));
        const newlyAdded = result.words.filter(w => !existingIds.has(w.id));
        if (newlyAdded.length > 0) {
          this.vocabularies = [...this.vocabularies, ...newlyAdded];
          this.studyWords = [...this.studyWords, ...newlyAdded];
          const countEl = document.getElementById('study-topic-count');
          if (countEl) countEl.textContent = `${this.studyWords.length} từ vựng`;
          this.renderTopicWordsList();
          this.renderHome();
        }
        const statusMsg = result.cacheStatus === 'fresh'
          ? `Đã nạp ${result.words.length} từ từ Cache (${formatRemainingTTL(result.remainingMs)})`
          : result.cacheStatus === 'stale-offline'
            ? `Offline: Dùng ${result.words.length} từ đã lưu trong Cache cũ`
            : `Đã tải thêm ${newlyAdded.length} từ mới & lưu Cache TTL!`;
        alert(statusMsg);
      } catch (err) {
        alert(err.message || 'Không tải được thêm từ Online.');
      } finally {
        if (btn) {
          btn.disabled = false;
          btn.textContent = oldText;
        }
      }
    });
  }

  populatePracticeSelectors() {
    const chapterSelect = document.getElementById('practice-chapter-select');
    const topicSelect = document.getElementById('practice-topic-select');
    const countSelect = document.getElementById('practice-count-select');
    if (!chapterSelect || !topicSelect) return;

    const accessibleAll = this.getAccessibleVocabularies();
    const groups = this.topics.filter(t => t.is_group);
    chapterSelect.innerHTML = '';
    const allChapOpt = document.createElement('option');
    allChapOpt.value = 'all';
    allChapOpt.textContent = this.isVipUser()
      ? `Tất cả chương (${accessibleAll.length} từ)`
      : `Tất cả Free (${accessibleAll.length} từ — 100 từ/chương)`;
    chapterSelect.appendChild(allChapOpt);

    // Option: Luyện riêng các từ đã đánh dấu 🔖 & ghi chú
    const savedWords = accessibleAll.filter(
      w => Storage.isWordBookmarked(w.id) || Storage.getWordNote(w.id).trim().length > 0
    );
    const bookmarkedOpt = document.createElement('option');
    bookmarkedOpt.value = 'bookmarked';
    bookmarkedOpt.textContent = `🔖 Từ đã đánh dấu & ghi chú (${savedWords.length} mục)`;
    chapterSelect.appendChild(bookmarkedOpt);

    groups.forEach(g => {
      const childIds = new Set(this.topics.filter(c => c.parent_id === g.id).map(c => c.id));
      const count = accessibleAll.filter(v => childIds.has(v.topic_id)).length;
      const opt = document.createElement('option');
      opt.value = g.id;
      opt.textContent = this.isVipUser()
        ? `${g.icon} ${g.title_vi} (${count} từ)`
        : `${g.icon} ${g.title_vi} (Free ${count} từ)`;
      chapterSelect.appendChild(opt);
    });

    chapterSelect.value = this.practiceChapterId || 'all';

    if (this.practiceChapterId === 'bookmarked') {
      topicSelect.innerHTML = '';
      const bOpt = document.createElement('option');
      bOpt.value = 'all';
      bOpt.textContent = `🔖 Tất cả ${savedWords.length} mục đã đánh dấu`;
      topicSelect.appendChild(bOpt);
      topicSelect.disabled = true;
    } else {
      topicSelect.disabled = false;
      const leafTopics = this.topics.filter(t => !t.is_group);
      const filteredLeaves = this.practiceChapterId && this.practiceChapterId !== 'all'
        ? leafTopics.filter(t => t.parent_id === this.practiceChapterId)
        : leafTopics;

      topicSelect.innerHTML = '';
      const allTopicOpt = document.createElement('option');
      allTopicOpt.value = 'all';
      allTopicOpt.textContent = this.practiceChapterId !== 'all'
        ? (this.isVipUser() ? '🌟 Tất cả từ trong chương này' : '🌟 Chủ đề miễn phí trong chương này (100 từ)')
        : (this.isVipUser() ? '🌟 Tất cả chủ đề' : '🌟 Tất cả chủ đề Free');
      topicSelect.appendChild(allTopicOpt);

      filteredLeaves.forEach(t => {
        const unlocked = this.isTopicAccessible(t.id);
        const count = unlocked
          ? accessibleAll.filter(v => v.topic_id === t.id).length
          : this.vocabularies.filter(v => v.topic_id === t.id).length;
        const opt = document.createElement('option');
        opt.value = t.id;
        const prefix = this.practiceChapterId === 'all' && t.parent_id
          ? `[${t.parent_id === 'common' ? 'Thông dụng' : t.parent_id.toUpperCase()}] `
          : '';
        opt.textContent = unlocked
          ? `${t.icon} ${prefix}${t.title_vi} (${count})`
          : `🔒 ${t.icon} ${prefix}${t.title_vi} (${count} • VIP)`;
        topicSelect.appendChild(opt);
      });

      const validTopicIds = new Set(['all', ...filteredLeaves.map(t => t.id)]);
      if (!validTopicIds.has(this.practiceTopicId) || (this.practiceTopicId !== 'all' && !this.isTopicAccessible(this.practiceTopicId))) {
        this.practiceTopicId = 'all';
      }
      topicSelect.value = this.practiceTopicId;
    }

    if (countSelect) {
      countSelect.value = String(this.practiceCount || '10');
    }
    this.updateMistakesBadge();
  }

  updateMistakesBadge() {
    const count = Storage.getMistakeWordIds().length;
    const countEl = document.getElementById('practice-mistakes-count');
    const btn = document.getElementById('btn-practice-mistakes');
    if (countEl) countEl.textContent = String(count);
    if (btn) {
      if (this.practiceScopeType === 'mistakes') {
        btn.className = 'px-2.5 py-1.5 rounded-xl bg-[#061529] text-white font-bold text-[11px] transition shrink-0';
      } else {
        btn.className = 'px-2.5 py-1.5 rounded-xl bg-white hover:bg-slate-100 text-slate-700 font-bold text-[11px] transition shrink-0';
      }
    }
  }

  clearPracticeAutoAdvance() {
    if (this.practiceAutoAdvanceTimer) {
      clearTimeout(this.practiceAutoAdvanceTimer);
      this.practiceAutoAdvanceTimer = null;
    }
  }

  setPracticeMode(mode) {
    this.practiceMode = mode === 'fill' ? 'fill' : 'mc';
    const mcBtn = document.getElementById('btn-practice-mode-mc');
    const fillBtn = document.getElementById('btn-practice-mode-fill');
    const activeCls = 'px-3 py-1.5 rounded-lg text-xs font-bold bg-white text-brand-600 shadow-xs transition';
    const idleCls = 'px-3 py-1.5 rounded-lg text-xs font-bold text-slate-600 hover:text-slate-900 transition';
    if (mcBtn) mcBtn.className = this.practiceMode === 'mc' ? activeCls : idleCls;
    if (fillBtn) fillBtn.className = this.practiceMode === 'fill' ? activeCls : idleCls;
    this.startPractice(this.practiceScopeType === 'mistakes' ? 'mistakes' : 'standard');
  }

  startMistakesPractice() {
    const mistakeIds = Storage.getMistakeWordIds();
    if (!mistakeIds || mistakeIds.length === 0) {
      alert('Chưa có từ làm sai nào được lưu. Khi bạn làm sai ở phần Trắc nghiệm hoặc Điền từ, app sẽ tự lưu tại đây để luyện lại!');
      return;
    }
    this.startPractice('mistakes');
  }

  startPractice(scopeType = 'standard') {
    this.clearPracticeAutoAdvance();
    this.practiceScopeType = scopeType === 'mistakes' ? 'mistakes' : (scopeType === 'bookmarked' || this.practiceChapterId === 'bookmarked' ? 'bookmarked' : 'standard');

    if (this.practiceTopicId && this.practiceTopicId !== 'all' && !this.isTopicAccessible(this.practiceTopicId)) {
      this.practiceTopicId = 'all';
    }

    const accessibleVocabs = this.getAccessibleVocabularies();
    const accessibleIdSet = new Set(accessibleVocabs.map(w => w.id));

    let scope;
    let countVal;
    if (this.practiceScopeType === 'mistakes') {
      const mistakeIds = Storage.getMistakeWordIds().filter(id => accessibleIdSet.has(id));
      if (mistakeIds.length === 0) {
        this.practiceScopeType = 'standard';
        scope = {
          chapterId: this.practiceChapterId || 'all',
          topicId: this.practiceTopicId || 'all'
        };
        countVal = this.practiceCount === 'all' ? 'all' : (parseInt(this.practiceCount, 10) || 10);
      } else {
        scope = { wordIds: mistakeIds };
        countVal = 'all';
      }
    } else if (this.practiceScopeType === 'bookmarked' || this.practiceChapterId === 'bookmarked') {
      const savedIds = accessibleVocabs
        .filter(w => Storage.isWordBookmarked(w.id) || Storage.getWordNote(w.id).trim().length > 0)
        .map(w => w.id);
      if (savedIds.length === 0) {
        alert('Bạn chưa đánh dấu từ nào để luyện tập. Hãy bấm 🔖 trên các từ cần học để lưu vào đây nhé!');
        this.practiceScopeType = 'standard';
        this.practiceChapterId = 'all';
        scope = { chapterId: 'all', topicId: 'all' };
        countVal = this.practiceCount === 'all' ? 'all' : (parseInt(this.practiceCount, 10) || 10);
      } else {
        scope = { wordIds: savedIds };
        countVal = this.practiceCount === 'all' ? 'all' : (parseInt(this.practiceCount, 10) || Math.min(10, savedIds.length));
      }
    } else {
      scope = {
        chapterId: this.practiceChapterId || 'all',
        topicId: this.practiceTopicId || 'all'
      };
      countVal = this.practiceCount === 'all' ? 'all' : (parseInt(this.practiceCount, 10) || 10);
    }

    this.currentQuizIndex = 0;
    this.quizScore = 0;
    this.practiceAnswers = {};
    this.sessionMistakeIds = [];

    document.getElementById('quiz-result-card')?.classList.add('hidden');
    document.getElementById('practice-stage')?.classList.remove('hidden');
    this.updateMistakesBadge();

    if (this.practiceMode === 'fill') {
      this.fillQuestions = generateFillQuestions(accessibleVocabs, scope, countVal, this.topics);
      document.getElementById('quiz-card')?.classList.add('hidden');
      document.getElementById('fill-card')?.classList.remove('hidden');
      this.renderCurrentFill();
    } else {
      this.quizQuestions = generateQuizQuestions(accessibleVocabs, scope, countVal, this.topics);
      document.getElementById('fill-card')?.classList.add('hidden');
      document.getElementById('quiz-card')?.classList.remove('hidden');
      this.renderCurrentQuiz();
    }
  }

  startQuiz(topicId = null) {
    this.practiceScopeType = 'standard';
    if (topicId) {
      const topicObj = this.topics.find(t => t.id === topicId);
      if (topicObj?.is_group) {
        this.practiceChapterId = topicId;
        this.practiceTopicId = 'all';
      } else if (topicObj) {
        if (!this.isTopicAccessible(topicId)) {
          this.openVipModal();
          return;
        }
        this.practiceChapterId = topicObj.parent_id || 'all';
        this.practiceTopicId = topicId;
      }
    }
    this.practiceMode = 'mc';
    this.populatePracticeSelectors();
    this.startPractice('standard');
  }

  getActivePracticeList() {
    return this.practiceMode === 'fill' ? this.fillQuestions : this.quizQuestions;
  }

  updatePracticeStageMeta(currentWord) {
    const bookmarkBtn = document.getElementById('btn-practice-bookmark');
    if (bookmarkBtn && currentWord) {
      const renderBookmarkState = () => {
        const isBookmarked = Storage.isWordBookmarked(currentWord.id);
        bookmarkBtn.className = isBookmarked
          ? 'inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-brand-600 text-white text-[11px] font-bold transition active:scale-95'
          : 'inline-flex items-center gap-1 px-2.5 py-1 rounded-full bg-slate-100 text-slate-600 hover:bg-slate-200 text-[11px] font-bold transition active:scale-95';
        bookmarkBtn.innerHTML = isBookmarked ? '<span>Đã đánh dấu</span>' : '<span>Đánh dấu học sau</span>';
      };
      renderBookmarkState();
      bookmarkBtn.onclick = () => {
        Storage.toggleWordBookmark(currentWord.id);
        renderBookmarkState();
      };
    }
  }

  prevPracticeQuestion() {
    this.clearPracticeAutoAdvance();
    if (this.currentQuizIndex <= 0) {
      // Đã ở câu đầu tiên: lướt sang phải quay về trang chủ
      this.switchView('home');
      return;
    }
    this.currentQuizIndex--;
    if (this.practiceMode === 'fill') {
      this.renderCurrentFill();
    } else {
      this.renderCurrentQuiz();
    }
  }

  nextPracticeQuestion() {
    this.clearPracticeAutoAdvance();
    const list = this.getActivePracticeList();
    if (this.currentQuizIndex < list.length - 1) {
      this.currentQuizIndex++;
      if (this.practiceMode === 'fill') {
        this.renderCurrentFill();
      } else {
        this.renderCurrentQuiz();
      }
    } else {
      this.showQuizResult();
    }
  }

  renderCurrentQuiz() {
    if (this.quizQuestions.length === 0) return;
    const q = this.quizQuestions[this.currentQuizIndex];
    if (!q) return;

    const saved = this.practiceAnswers[this.currentQuizIndex];

    document.getElementById('quiz-progress-text').textContent = `Câu ${this.currentQuizIndex + 1}/${this.quizQuestions.length}`;
    document.getElementById('quiz-score-badge').textContent = `${this.quizScore} điểm`;

    document.getElementById('quiz-word-target').textContent = q.word;
    document.getElementById('quiz-word-ipa').textContent = q.ipa || '';
    document.getElementById('quiz-word-pos').textContent = q.part_of_speech || '';

    const container = document.getElementById('quiz-options-container');
    if (!container) return;
    container.innerHTML = '';

    q.options.forEach((optText) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'w-full py-3 px-4 rounded-2xl border border-slate-200 text-left text-xs font-semibold text-slate-800 bg-slate-50 hover:bg-slate-100 active:scale-98 transition flex items-center justify-between';

      const textSpan = document.createElement('span');
      textSpan.textContent = optText;
      btn.appendChild(textSpan);

      if (saved && saved.answered) {
        btn.disabled = true;
        if (optText === q.correctAnswer) {
          btn.classList.remove('bg-slate-50', 'border-slate-200');
          btn.classList.add('bg-emerald-50', 'border-emerald-500', 'text-emerald-800');
          const check = document.createElement('span');
          check.className = 'text-emerald-600 font-bold ml-2';
          check.textContent = '✓';
          btn.appendChild(check);
        } else if (optText === saved.selectedText && !saved.isCorrect) {
          btn.classList.remove('bg-slate-50', 'border-slate-200');
          btn.classList.add('bg-rose-50', 'border-rose-500', 'text-rose-800');
          const cross = document.createElement('span');
          cross.className = 'text-rose-600 font-bold ml-2';
          cross.textContent = '✗';
          btn.appendChild(cross);
        }
      } else {
        btn.addEventListener('click', () => this.handleQuizAnswer(btn, optText, q.correctAnswer));
      }
      container.appendChild(btn);
    });

    const quizAudioBtn = document.getElementById('btn-quiz-audio');
    if (quizAudioBtn) {
      quizAudioBtn.onclick = () => AudioPlayer.speak(q.word);
    }

    this.updatePracticeStageMeta(q);
  }

  handleQuizAnswer(selectedBtn, selectedText, correctAnswer) {
    const idx = this.currentQuizIndex;
    if (this.practiceAnswers[idx]?.answered) return;

    const currentQ = this.quizQuestions[idx];
    const container = document.getElementById('quiz-options-container');
    const buttons = container.querySelectorAll('button');
    buttons.forEach(b => { b.disabled = true; });

    const isCorrect = selectedText === correctAnswer;
    this.practiceAnswers[idx] = { answered: true, selectedText, isCorrect };

    if (isCorrect) {
      selectedBtn.classList.remove('bg-slate-50', 'border-slate-200');
      selectedBtn.classList.add('bg-emerald-50', 'border-emerald-500', 'text-emerald-800');
      const checkMark = document.createElement('span');
      checkMark.className = 'text-emerald-600 font-bold ml-2';
      checkMark.textContent = '✓';
      selectedBtn.appendChild(checkMark);
      this.quizScore += 10;
      Storage.saveWordRating(currentQ.id, 'good');
      Storage.clearMistakeWord(currentQ.id);
    } else {
      selectedBtn.classList.remove('bg-slate-50', 'border-slate-200');
      selectedBtn.classList.add('bg-rose-50', 'border-rose-500', 'text-rose-800');
      const crossMark = document.createElement('span');
      crossMark.className = 'text-rose-600 font-bold ml-2';
      crossMark.textContent = '✗';
      selectedBtn.appendChild(crossMark);

      buttons.forEach(b => {
        const span = b.querySelector('span');
        if (span && span.textContent === correctAnswer) {
          b.classList.remove('bg-slate-50');
          b.classList.add('bg-emerald-50', 'border-emerald-500', 'text-emerald-800');
          const check = document.createElement('span');
          check.className = 'text-emerald-600 font-bold ml-2';
          check.textContent = '✓';
          b.appendChild(check);
        }
      });
      Storage.saveWordRating(currentQ.id, 'again');
      Storage.recordMistakeWord(currentQ.id);
      if (!this.sessionMistakeIds.includes(currentQ.id)) {
        this.sessionMistakeIds.push(currentQ.id);
      }
    }

    document.getElementById('quiz-score-badge').textContent = `${this.quizScore} điểm`;
    this.updateHeaderStreak();
    this.updateMistakesBadge();

    this.clearPracticeAutoAdvance();
    this.practiceAutoAdvanceTimer = setTimeout(() => {
      if (this.currentQuizIndex !== idx || this.activeView !== 'quiz') return;
      if (this.currentQuizIndex < this.quizQuestions.length - 1) {
        this.currentQuizIndex++;
        this.renderCurrentQuiz();
      } else {
        this.showQuizResult();
      }
    }, 900);
  }

  renderCurrentFill() {
    if (this.fillQuestions.length === 0) return;
    const q = this.fillQuestions[this.currentQuizIndex];
    if (!q) return;

    const saved = this.practiceAnswers[this.currentQuizIndex];

    document.getElementById('quiz-progress-text').textContent = `Câu ${this.currentQuizIndex + 1}/${this.fillQuestions.length}`;
    document.getElementById('quiz-score-badge').textContent = `${this.quizScore} điểm`;

    const posEl = document.getElementById('fill-word-pos');
    const meaningEl = document.getElementById('fill-meaning-vi');
    const ipaEl = document.getElementById('fill-word-ipa');
    const sentEnEl = document.getElementById('fill-sentence-en');
    const sentViEl = document.getElementById('fill-sentence-vi');
    const hintBox = document.getElementById('fill-hint-box');
    const input = document.getElementById('fill-answer-input');
    const submitBtn = document.getElementById('btn-fill-submit');
    const hintBtn = document.getElementById('btn-fill-hint');
    const feedback = document.getElementById('fill-feedback');
    const feedbackText = document.getElementById('fill-feedback-text');

    if (posEl) posEl.textContent = `${q.part_of_speech || 'word'} • ${q.letterCount} chữ cái`;
    if (meaningEl) meaningEl.textContent = q.meaning_vi || '';
    if (ipaEl) ipaEl.textContent = q.ipa || '';

    if (sentEnEl) {
      sentEnEl.textContent = q.hasSentenceMatch
        ? q.sentenceBlank
        : (q.explanation_vi || 'Hãy nhập từ tiếng Anh khớp với nghĩa ở trên.');
    }
    if (sentViEl) {
      sentViEl.textContent = q.hasSentenceMatch ? (q.sentenceVi || '') : '';
    }

    hintBox?.classList.add('hidden');
    if (hintBox) hintBox.textContent = `Gợi ý: ${q.maskedHint} (${q.letterCount} chữ cái)`;

    if (saved && saved.answered) {
      if (input) {
        input.value = saved.userAns || '';
        input.disabled = true;
      }
      if (submitBtn) submitBtn.disabled = true;
      if (hintBtn) hintBtn.disabled = true;
      if (feedback) {
        feedback.className = saved.isCorrect
          ? 'rounded-2xl p-3 text-xs space-y-2 bg-emerald-50 border border-emerald-200 text-emerald-900'
          : 'rounded-2xl p-3 text-xs space-y-2 bg-rose-50 border border-rose-200 text-rose-900';
      }
      if (feedbackText) {
        feedbackText.textContent = saved.isCorrect
          ? `✓ Chính xác! "${q.word}" ${q.ipa || ''}`
          : `✗ Chưa đúng. Đáp án đúng: "${q.word}" ${q.ipa || ''}`;
      }
      feedback?.classList.remove('hidden');
    } else {
      feedback?.classList.add('hidden');
      if (input) {
        input.value = '';
        input.disabled = false;
      }
      if (submitBtn) submitBtn.disabled = false;
      if (hintBtn) hintBtn.disabled = false;
    }

    const audioBtn = document.getElementById('btn-fill-audio');
    if (audioBtn) audioBtn.onclick = () => AudioPlayer.speak(q.word);

    this.updatePracticeStageMeta(q);
  }

  checkFillAnswer() {
    const idx = this.currentQuizIndex;
    if (this.practiceAnswers[idx]?.answered) return;

    const q = this.fillQuestions[idx];
    if (!q) return;

    const input = document.getElementById('fill-answer-input');
    const submitBtn = document.getElementById('btn-fill-submit');
    const hintBtn = document.getElementById('btn-fill-hint');
    const feedback = document.getElementById('fill-feedback');
    const feedbackText = document.getElementById('fill-feedback-text');

    const rawVal = input?.value || '';
    const userAns = normalizeFillAnswer(rawVal);
    if (!userAns) {
      input?.focus();
      return;
    }

    if (input) input.disabled = true;
    if (submitBtn) submitBtn.disabled = true;
    if (hintBtn) hintBtn.disabled = true;

    const isCorrect = userAns === normalizeFillAnswer(q.word);
    this.practiceAnswers[idx] = { answered: true, userAns: rawVal, isCorrect };

    if (isCorrect) {
      this.quizScore += 10;
      Storage.saveWordRating(q.id, 'good');
      Storage.clearMistakeWord(q.id);
      if (feedback) {
        feedback.className = 'rounded-2xl p-3 text-xs space-y-2 bg-emerald-50 border border-emerald-200 text-emerald-900';
      }
      if (feedbackText) {
        feedbackText.textContent = `✓ Chính xác! "${q.word}" ${q.ipa || ''}`;
      }
    } else {
      Storage.saveWordRating(q.id, 'again');
      Storage.recordMistakeWord(q.id);
      if (!this.sessionMistakeIds.includes(q.id)) {
        this.sessionMistakeIds.push(q.id);
      }
      if (feedback) {
        feedback.className = 'rounded-2xl p-3 text-xs space-y-2 bg-rose-50 border border-rose-200 text-rose-900';
      }
      if (feedbackText) {
        feedbackText.textContent = `✗ Chưa đúng. Đáp án đúng: "${q.word}" ${q.ipa || ''}`;
      }
    }

    feedback?.classList.remove('hidden');
    document.getElementById('quiz-score-badge').textContent = `${this.quizScore} điểm`;
    this.updateHeaderStreak();
    this.updateMistakesBadge();
  }

  nextFillQuestion() {
    this.nextPracticeQuestion();
  }

  showQuizResult() {
    this.clearPracticeAutoAdvance();
    document.getElementById('practice-stage')?.classList.add('hidden');
    document.getElementById('quiz-card')?.classList.add('hidden');
    document.getElementById('fill-card')?.classList.add('hidden');
    const resultCard = document.getElementById('quiz-result-card');
    if (resultCard) {
      resultCard.classList.remove('hidden');
      const totalQuestions = this.practiceMode === 'fill'
        ? this.fillQuestions.length
        : this.quizQuestions.length;
      const finalMsg = document.getElementById('quiz-final-score-text');
      if (finalMsg) {
        finalMsg.textContent = `Tổng điểm: ${this.quizScore} / ${totalQuestions * 10} điểm (${this.quizScore / 10}/${totalQuestions} câu đúng)!`;
      }

      const retryMistakesBtn = document.getElementById('btn-quiz-retry-mistakes');
      if (retryMistakesBtn) {
        const mistakeTotal = Storage.getMistakeWordIds().length;
        if (mistakeTotal > 0) {
          retryMistakesBtn.classList.remove('hidden');
          retryMistakesBtn.textContent = `🔁 Làm lại ngay các từ làm sai (${mistakeTotal} từ)`;
        } else {
          retryMistakesBtn.classList.add('hidden');
        }
      }
    }
  }

  bindQuizEvents() {
    document.getElementById('btn-practice-mode-mc')?.addEventListener('click', () => {
      this.setPracticeMode('mc');
    });
    document.getElementById('btn-practice-mode-fill')?.addEventListener('click', () => {
      this.setPracticeMode('fill');
    });
    document.getElementById('practice-chapter-select')?.addEventListener('change', (e) => {
      this.practiceChapterId = e.target.value || 'all';
      this.practiceTopicId = 'all';
      this.populatePracticeSelectors();
      this.startPractice('standard');
    });
    document.getElementById('practice-topic-select')?.addEventListener('change', (e) => {
      const nextTopicId = e.target.value || 'all';
      if (nextTopicId !== 'all' && !this.isTopicAccessible(nextTopicId)) {
        e.target.value = this.practiceTopicId || 'all';
        this.openVipModal();
        return;
      }
      this.practiceTopicId = nextTopicId;
      this.startPractice('standard');
    });
    document.getElementById('practice-count-select')?.addEventListener('change', (e) => {
      this.practiceCount = e.target.value || '10';
      this.startPractice('standard');
    });
    document.getElementById('btn-practice-mistakes')?.addEventListener('click', () => {
      this.startMistakesPractice();
    });
    document.getElementById('btn-practice-shuffle')?.addEventListener('click', () => {
      this.startPractice(this.practiceScopeType === 'mistakes' ? 'mistakes' : 'standard');
    });

    // Horizontal touch swipe inside practice stage (swipe left = next, swipe right = prev)
    const stage = document.getElementById('practice-stage');
    if (stage) {
      let touchStartX = 0;
      let touchStartY = 0;
      let ignoreSwipe = false;

      stage.addEventListener('touchstart', (e) => {
        const t = e.touches && e.touches[0];
        if (!t) return;
        const tag = (e.target && e.target.tagName) ? e.target.tagName.toLowerCase() : '';
        ignoreSwipe = tag === 'input' || tag === 'textarea' || tag === 'select';
        touchStartX = t.clientX;
        touchStartY = t.clientY;
      }, { passive: true });

      stage.addEventListener('touchend', (e) => {
        if (ignoreSwipe) return;
        const t = e.changedTouches && e.changedTouches[0];
        if (!t) return;
        const dx = t.clientX - touchStartX;
        const dy = t.clientY - touchStartY;
        if (Math.abs(dx) > 48 && Math.abs(dx) > Math.abs(dy) * 1.25) {
          if (dx < 0) {
            this.nextPracticeQuestion();
          } else {
            if (touchStartX <= 75 || this.currentQuizIndex <= 0) {
              this.switchView('home');
            } else {
              this.prevPracticeQuestion();
            }
          }
        }
      }, { passive: true });
    }

    document.getElementById('fill-answer-form')?.addEventListener('submit', (e) => {
      e.preventDefault();
      this.checkFillAnswer();
    });
    document.getElementById('btn-fill-hint')?.addEventListener('click', () => {
      document.getElementById('fill-hint-box')?.classList.remove('hidden');
      document.getElementById('fill-answer-input')?.focus();
    });

    document.getElementById('btn-quiz-retry-mistakes')?.addEventListener('click', () => {
      this.startMistakesPractice();
    });
    document.getElementById('btn-quiz-restart')?.addEventListener('click', () => {
      this.startPractice(this.practiceScopeType === 'mistakes' ? 'mistakes' : 'standard');
    });
    document.getElementById('btn-quiz-back-home')?.addEventListener('click', () => {
      this.switchView('home');
    });
  }

  renderSettings() {
    const settings = Storage.getSettings();
    const reminderToggle = document.getElementById('setting-reminder-toggle');
    const reminderTime = document.getElementById('setting-reminder-time');
    const speechRate = document.getElementById('setting-speech-rate');
    const cacheTtl = document.getElementById('setting-cache-ttl');

    if (reminderToggle) reminderToggle.checked = Boolean(settings.reminder_enabled);
    if (reminderTime) reminderTime.value = settings.reminder_time || '20:00';
    if (speechRate) speechRate.value = String(settings.speech_rate || '1.0');
    if (cacheTtl) cacheTtl.value = String(settings.cache_ttl_hours || 24);
    this.updateCacheStatsUI();
  }

  updateCacheStatsUI() {
    const statsEl = document.getElementById('cache-stats-text');
    if (!statsEl) return;
    const stats = TTLCache.getStats();
    statsEl.textContent = `Đang lưu ${stats.total} mục (${stats.freshCount} còn hạn, ${stats.expiredCount} hết hạn).`;
  }

  bindSettingsEvents() {
    const reminderToggle = document.getElementById('setting-reminder-toggle');
    const reminderTime = document.getElementById('setting-reminder-time');
    const speechRate = document.getElementById('setting-speech-rate');

    reminderToggle?.addEventListener('change', async (e) => {
      if (e.target.checked) {
        const granted = await NotificationManager.requestPermission();
        if (!granted) {
          alert('Vui lòng cấp quyền thông báo trên trình duyệt/điện thoại để kích hoạt tính năng nhắc nhở.');
          e.target.checked = false;
          Storage.saveSettings({ reminder_enabled: false });
          return;
        }
        Storage.saveSettings({ reminder_enabled: true });
        NotificationManager.scheduleDailyReminder(reminderTime.value, () => this.getRandomWord());
        NotificationManager.sendLocalNotification('🔔 Đã bật nhắc nhở học tập!', `Hệ thống sẽ nhắc bạn học vào lúc ${reminderTime.value} hàng ngày.`);
      } else {
        Storage.saveSettings({ reminder_enabled: false });
        NotificationManager.cancelDailyReminder();
      }
    });

    reminderTime?.addEventListener('change', (e) => {
      Storage.saveSettings({ reminder_time: e.target.value });
      if (reminderToggle.checked) {
        NotificationManager.scheduleDailyReminder(e.target.value, () => this.getRandomWord());
      }
    });

    speechRate?.addEventListener('change', (e) => {
      Storage.saveSettings({ speech_rate: parseFloat(e.target.value) || 1.0 });
    });

    // Cache TTL controls
    document.getElementById('setting-cache-ttl')?.addEventListener('change', (e) => {
      const hours = parseInt(e.target.value, 10) || 24;
      Storage.saveSettings({ cache_ttl_hours: hours });
    });

    document.getElementById('btn-prune-cache')?.addEventListener('click', () => {
      const removed = TTLCache.pruneExpired();
      this.updateCacheStatsUI();
      alert(`Đã dọn ${removed} mục cache hết hạn.`);
    });

    document.getElementById('btn-clear-cache')?.addEventListener('click', () => {
      const removed = TTLCache.clearAll();
      this.updateCacheStatsUI();
      alert(`Đã xóa ${removed} mục cache API (dữ liệu ghi chú & tiến độ của bạn vẫn được giữ nguyên).`);
    });

    // Export user data
    document.getElementById('btn-export-data')?.addEventListener('click', () => {
      const data = Storage.getProgress();
      const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `english_progress_${new Date().toISOString().slice(0, 10)}.json`;
      a.click();
      URL.revokeObjectURL(url);
    });

    // Import custom vocabulary JSON
    const fileImport = document.getElementById('file-import-vocab');
    fileImport?.addEventListener('change', (e) => {
      const file = e.target.files[0];
      if (!file) return;

      const reader = new FileReader();
      reader.onload = (evt) => {
        try {
          const imported = JSON.parse(evt.target.result);
          if (Array.isArray(imported)) {
            const existingCustom = JSON.parse(localStorage.getItem('english_custom_vocabularies') || '[]');
            const existingIds = new Set(this.vocabularies.map(v => v.id));
            const validImported = imported.filter(v => v && v.id && !existingIds.has(v.id));

            const merged = [...existingCustom, ...validImported];
            localStorage.setItem('english_custom_vocabularies', JSON.stringify(merged));
            this.vocabularies = [...this.vocabularies, ...validImported];
            alert(`Nhập thành công ${validImported.length} từ vựng mới!`);
            this.renderHome();
          } else {
            alert('File JSON phải chứa một mảng danh sách từ vựng.');
          }
        } catch (err) {
          alert('Lỗi định dạng file JSON: ' + err.message);
        }
      };
      reader.readAsText(file);
    });
  }

  bindApiLookup() {
    const form = document.getElementById('form-api-lookup');
    const input = document.getElementById('input-api-lookup');
    const suggestionsEl = document.getElementById('api-lookup-suggestions');
    const statusEl = document.getElementById('api-lookup-status');
    const resultEl = document.getElementById('api-lookup-result');
    const submitBtn = document.getElementById('btn-api-lookup');
    if (!form || !input || !resultEl) return;

    let debounceTimer = null;

    const hideSuggestions = () => {
      if (suggestionsEl) {
        suggestionsEl.classList.add('hidden');
        suggestionsEl.innerHTML = '';
      }
    };

    const showSuggestions = (matches) => {
      if (!suggestionsEl) return;
      suggestionsEl.innerHTML = '';
      if (!matches || matches.length === 0) {
        hideSuggestions();
        return;
      }

      matches.forEach(item => {
        const row = document.createElement('button');
        row.type = 'button';
        row.className = 'w-full px-3 py-2 text-left hover:bg-slate-50 flex items-center justify-between gap-2 transition';
        row.innerHTML = `
          <div class="min-w-0 flex-1">
            <div class="flex items-center gap-1.5">
              <span class="font-bold text-xs text-slate-900">${item.word}</span>
              <span class="text-[9px] px-1 py-0.2 rounded bg-brand-50 text-brand-700 font-semibold uppercase">${item.part_of_speech || 'word'}</span>
              ${item.ipa ? `<span class="text-[10px] text-slate-400 font-normal">${item.ipa}</span>` : ''}
            </div>
            <p class="text-[11px] text-slate-500 truncate mt-0.5">${item.meaning_vi || ''}</p>
          </div>
          <span class="text-[10px] text-brand-600 font-semibold shrink-0">Xem ➔</span>
        `;
        row.addEventListener('click', () => {
          input.value = item.word;
          hideSuggestions();
          executeLookup(item.word);
        });
        suggestionsEl.appendChild(row);
      });

      suggestionsEl.classList.remove('hidden');
    };

    input.addEventListener('input', () => {
      clearTimeout(debounceTimer);
      const val = (input.value || '').trim();
      if (val.length < 2) {
        hideSuggestions();
        return;
      }
      debounceTimer = setTimeout(() => {
        const matches = searchLocalVocabularies(val, this.vocabularies, 6);
        showSuggestions(matches);
      }, 150);
    });

    // Ẩn gợi ý khi click ra ngoài ô tìm kiếm
    document.addEventListener('click', (e) => {
      if (!form.contains(e.target) && !suggestionsEl?.contains(e.target)) {
        hideSuggestions();
      }
    });

    const executeLookup = async (queryToSearch) => {
      hideSuggestions();
      const wordQuery = (queryToSearch || input.value || '').trim();
      if (!wordQuery) return;

      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = '⏳...';
      }
      if (statusEl) {
        statusEl.classList.remove('hidden');
        statusEl.textContent = 'Đang tra cứu từ vựng...';
      }
      resultEl.classList.add('hidden');
      resultEl.innerHTML = '';

      try {
        const entry = await VocabApiService.lookupWord(wordQuery, {
          ttlMs: this.getCacheTtlMs(),
          localVocabularies: this.vocabularies
        });

        if (statusEl) statusEl.classList.add('hidden');
        renderWordResult(entry);
      } catch (err) {
        if (statusEl) {
          statusEl.classList.remove('hidden');
          statusEl.textContent = '⚠️ ' + (err.message || 'Không tra được từ.');
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = 'Tra từ';
        }
      }
    };

    const renderWordResult = (entry) => {
      resultEl.innerHTML = '';
      if (!entry) return;

      let targetWord = this.vocabularies.find(
        v => (v.word || '').toLowerCase() === (entry.word || '').toLowerCase()
      ) || (entry.id ? this.vocabularies.find(v => v.id === entry.id) : null) || null;

      if (targetWord) {
        entry = {
          ...entry,
          word: targetWord.word || entry.word,
          ipa: entry.ipa || targetWord.ipa || '',
          part_of_speech: entry.part_of_speech || targetWord.part_of_speech || 'word',
          meaning_vi: targetWord.meaning_vi || entry.meaning_vi,
          explanation_vi: entry.explanation_vi || targetWord.explanation_vi || '',
          examples: (entry.examples && entry.examples.length > 0)
            ? entry.examples
            : (targetWord.examples || [])
        };
      }

      let noteInput = null;
      const ensureWordInVocab = () => {
        if (targetWord) return targetWord;
        const existing = this.vocabularies.find(
          v => (v.word || '').toLowerCase() === (entry.word || '').toLowerCase()
        );
        if (existing) {
          targetWord = existing;
          return targetWord;
        }
        const created = Storage.addCustomVocabulary({
          ...entry,
          id: `custom_${Date.now()}_${(entry.word || 'word').toLowerCase().replace(/[^a-z0-9]+/g, '_')}`,
          user_note: (noteInput?.value || '').trim()
        });
        this.vocabularies.push(created);
        targetWord = created;
        return targetWord;
      };

      let isBookmarked = targetWord ? Storage.isWordBookmarked(targetWord.id) : false;
      const existingNote = targetWord ? Storage.getWordNote(targetWord.id) : '';

      // Vietnamese Search Banner (nếu tìm theo nghĩa tiếng Việt)
      if (entry.isVietnameseQuery && entry.originalQuery) {
        const viBanner = document.createElement('div');
        viBanner.className = 'flex items-center justify-between gap-2 p-2 rounded-xl bg-brand-50 text-brand-700 text-xs font-semibold';
        viBanner.innerHTML = `
          <div class="flex items-center gap-1.5 truncate">
            <span>🇻🇳 Nghĩa tiếng Việt:</span>
            <strong class="font-bold text-brand-900 truncate">"${entry.originalQuery}"</strong>
          </div>
          ${entry.translatedEn ? `<span class="text-[10px] bg-white px-2 py-0.5 rounded-full text-brand-600 shadow-xs shrink-0">Dịch ➔ 🇬🇧 ${entry.translatedEn}</span>` : ''}
        `;
        resultEl.appendChild(viBanner);
      }

      // Header
      const header = document.createElement('div');
      header.className = 'flex items-start justify-between gap-2';

      const left = document.createElement('div');
      const titleRow = document.createElement('div');
      titleRow.className = 'flex items-center flex-wrap gap-1.5';

      const wTitle = document.createElement('h4');
      wTitle.className = 'text-sm font-black text-slate-900';
      wTitle.textContent = entry.word;

      const posEl = document.createElement('span');
      posEl.className = 'px-1.5 py-0.5 rounded bg-brand-50 text-brand-700 text-[10px] font-bold uppercase';
      posEl.textContent = entry.part_of_speech || 'word';

      titleRow.appendChild(wTitle);
      titleRow.appendChild(posEl);

      const ipaEl = document.createElement('p');
      ipaEl.className = 'text-[11px] text-slate-400 mt-0.5';
      ipaEl.textContent = entry.ipa || '';

      left.appendChild(titleRow);
      left.appendChild(ipaEl);

      const headerActions = document.createElement('div');
      headerActions.className = 'flex items-center gap-1.5 shrink-0';

      const speakBtn = document.createElement('button');
      speakBtn.type = 'button';
      speakBtn.className = 'px-2.5 py-1 rounded-lg bg-brand-50 text-brand-700 font-bold text-[11px] hover:bg-brand-100 shrink-0';
      speakBtn.textContent = '🔊';
      speakBtn.addEventListener('click', () => {
        const rate = parseFloat(Storage.getSettings().speech_rate) || 1.0;
        AudioPlayer.speak(entry.word, 'en-US', rate);
      });

      const bookmarkIconBtn = document.createElement('button');
      bookmarkIconBtn.type = 'button';

      headerActions.appendChild(speakBtn);
      headerActions.appendChild(bookmarkIconBtn);

      header.appendChild(left);
      header.appendChild(headerActions);

      const meaningEl = document.createElement('p');
      meaningEl.className = 'text-xs font-bold text-brand-600';
      meaningEl.textContent = entry.meaning_vi;

      const expEl = document.createElement('p');
      expEl.className = 'text-[11px] text-slate-600 leading-relaxed';
      expEl.textContent = entry.explanation_vi || '';

      const ex = entry.examples && entry.examples[0] ? entry.examples[0] : null;
      const exEl = document.createElement('p');
      exEl.className = 'text-[11px] italic text-slate-500';
      exEl.textContent = ex ? `"${ex.en}"${ex.vi ? ` — ${ex.vi}` : ''}` : '';

      // Personal Note + Zoom Box
      const noteSection = document.createElement('div');
      noteSection.className = 'p-2.5 rounded-xl bg-slate-100/90 space-y-1.5';

      const noteHeader = document.createElement('div');
      noteHeader.className = 'flex items-center justify-between gap-2';

      const noteLabelWrap = document.createElement('div');
      noteLabelWrap.className = 'flex items-center gap-1.5';
      const noteLabel = document.createElement('label');
      noteLabel.className = 'text-[11px] font-bold text-slate-700';
      noteLabel.textContent = 'Ghi chú của bạn:';
      const noteSavedBadge = document.createElement('span');
      noteSavedBadge.className = 'text-[10px] text-brand-600 font-bold hidden';
      noteSavedBadge.textContent = 'Đã lưu ghi chú ✓';
      noteLabelWrap.appendChild(noteLabel);
      noteLabelWrap.appendChild(noteSavedBadge);

      const zoomNoteBtn = document.createElement('button');
      zoomNoteBtn.type = 'button';
      zoomNoteBtn.className = 'inline-flex items-center gap-1 px-2 py-0.5 rounded-lg bg-white hover:bg-slate-200 text-slate-700 text-[10px] font-bold transition active:scale-95';
      zoomNoteBtn.innerHTML = '<span>⤢</span><span>Phóng to</span>';
      zoomNoteBtn.title = 'Phóng to ô ghi chú';
      zoomNoteBtn.addEventListener('click', () => {
        const w = ensureWordInVocab();
        if (noteInput && noteInput.value.trim()) {
          Storage.saveWordNote(w.id, noteInput.value);
        }
        this.activeLookupWordId = w.id;
        this.activeLookupNoteInput = noteInput;
        this.openNoteZoomModal(w);
      });

      noteHeader.appendChild(noteLabelWrap);
      noteHeader.appendChild(zoomNoteBtn);

      noteInput = document.createElement('textarea');
      noteInput.rows = 2;
      noteInput.placeholder = 'Thêm ghi chú cá nhân cho từ này (tự động lưu)...';
      noteInput.className = 'w-full px-2.5 py-1.5 rounded-lg bg-white text-xs text-slate-800 outline-none focus:ring-2 focus:ring-brand-500 resize-none';
      noteInput.value = existingNote;

      const saveBtn = document.createElement('button');
      saveBtn.type = 'button';

      const saveNoteBtn = document.createElement('button');
      saveNoteBtn.type = 'button';
      saveNoteBtn.className = 'px-3 py-2 rounded-xl bg-slate-200 hover:bg-slate-300 text-slate-800 font-bold text-[11px] transition active:scale-95 shrink-0';
      saveNoteBtn.textContent = '💾 Lưu ghi chú';

      const updateBookmarkUI = () => {
        bookmarkIconBtn.title = isBookmarked
          ? 'Đã lưu vào Sổ tay ghi nhớ (ấn để bỏ)'
          : 'Lưu vào Sổ tay ghi nhớ';
        bookmarkIconBtn.className = `w-8 h-8 rounded-lg flex items-center justify-center transition active:scale-90 ${
          isBookmarked
            ? 'bg-brand-600 text-white'
            : 'bg-slate-100 text-slate-500 hover:bg-slate-200'
        }`;
        bookmarkIconBtn.innerHTML = `<svg class="w-4 h-4" fill="${isBookmarked ? 'currentColor' : 'none'}" stroke="currentColor" viewBox="0 0 24 24"><path stroke-linecap="round" stroke-linejoin="round" stroke-width="2.1" d="M5 5a2 2 0 012-2h10a2 2 0 012 2v16l-7-3.5L5 21V5z" /></svg>`;

        saveBtn.className = isBookmarked
          ? 'flex-1 py-2 px-3 rounded-xl bg-brand-50 text-brand-700 hover:bg-brand-100 font-bold text-[11px] transition active:scale-95'
          : 'flex-1 py-2 px-3 rounded-xl bg-brand-600 hover:bg-brand-700 text-white font-bold text-[11px] transition active:scale-95';
        saveBtn.textContent = isBookmarked
          ? '✓ Đã lưu vào Sổ tay 🔖'
          : '🔖 Lưu vào Sổ tay ghi nhớ';
      };
      updateBookmarkUI();

      let lookupNoteTimer = null;
      const commitLookupNote = (showFlash = true) => {
        const w = ensureWordInVocab();
        Storage.saveWordNote(w.id, noteInput.value);
        if (showFlash) {
          noteSavedBadge.classList.remove('hidden');
          setTimeout(() => noteSavedBadge.classList.add('hidden'), 1800);
        }
        this.renderHome();
      };

      noteInput.addEventListener('input', () => {
        clearTimeout(lookupNoteTimer);
        lookupNoteTimer = setTimeout(() => commitLookupNote(true), 400);
      });

      saveNoteBtn.addEventListener('click', () => {
        clearTimeout(lookupNoteTimer);
        commitLookupNote(true);
      });

      const handleToggleBookmark = () => {
        const w = ensureWordInVocab();
        if (noteInput.value.trim()) {
          Storage.saveWordNote(w.id, noteInput.value);
        }
        isBookmarked = Storage.toggleWordBookmark(w.id);
        updateBookmarkUI();
        this.renderHome();
      };

      bookmarkIconBtn.addEventListener('click', handleToggleBookmark);
      saveBtn.addEventListener('click', handleToggleBookmark);

      const actionsRow = document.createElement('div');
      actionsRow.className = 'flex items-center gap-2 pt-0.5';
      actionsRow.appendChild(saveBtn);
      actionsRow.appendChild(saveNoteBtn);

      noteSection.appendChild(noteHeader);
      noteSection.appendChild(noteInput);
      noteSection.appendChild(actionsRow);

      resultEl.appendChild(header);
      resultEl.appendChild(meaningEl);
      if (entry.explanation_vi) resultEl.appendChild(expEl);
      if (ex) resultEl.appendChild(exEl);
      resultEl.appendChild(noteSection);

      // Related matches carousel / pills nếu có nhiều từ tiếng Anh cùng mang nghĩa tiếng Việt này
      const related = Array.isArray(entry.relatedMatches) ? entry.relatedMatches : [];
      if (related.length > 0) {
        const relatedWrap = document.createElement('div');
        relatedWrap.className = 'pt-2 border-t border-slate-100 space-y-1.5';

        const relatedTitle = document.createElement('p');
        relatedTitle.className = 'text-[11px] font-bold text-slate-700 flex items-center justify-between';
        relatedTitle.innerHTML = `<span>Các từ vựng tiếng Anh tương đương khác:</span> <span class="text-slate-400 font-normal">(${related.length} từ)</span>`;
        relatedWrap.appendChild(relatedTitle);

        const pillsBox = document.createElement('div');
        pillsBox.className = 'flex flex-wrap gap-1.5';

        related.forEach((relWord, relIdx) => {
          const pill = document.createElement('button');
          pill.type = 'button';
          pill.className = 'px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-brand-50 hover:text-brand-700 text-slate-700 text-[11px] font-medium transition active:scale-95 text-left';
          pill.innerHTML = `<strong class="font-bold text-slate-900">${relWord.word}</strong> <span class="text-[10px] text-slate-400">(${relWord.part_of_speech || 'word'})</span>: ${relWord.meaning_vi || ''}`;
          pill.addEventListener('click', () => {
            const nextRelated = [
              entry,
              ...related.filter((_, i) => i !== relIdx)
            ];
            renderWordResult({
              ...relWord,
              isVietnameseQuery: entry.isVietnameseQuery,
              originalQuery: entry.originalQuery,
              relatedMatches: nextRelated
            });
          });
          pillsBox.appendChild(pill);
        });

        relatedWrap.appendChild(pillsBox);
        resultEl.appendChild(relatedWrap);
      }

      resultEl.classList.remove('hidden');
    };

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      executeLookup();
    });
  }

  openAddWordModal(defaultTopicId = null) {
    const modal = document.getElementById('modal-add-word');
    const topicSelect = document.getElementById('input-word-topic');
    if (topicSelect && this.topics.length > 0) {
      topicSelect.innerHTML = '';
      this.topics.filter(t => !t.is_group).forEach(t => {
        const opt = document.createElement('option');
        opt.value = t.id;
        const parentLabel = t.parent_id === 'common'
          ? 'Thông dụng'
          : (t.parent_id ? t.parent_id.toUpperCase() : '');
        opt.textContent = parentLabel
          ? `${t.icon} [${parentLabel}] ${t.title_vi}`
          : `${t.icon} ${t.title_vi}`;
        topicSelect.appendChild(opt);
      });
      if (defaultTopicId) topicSelect.value = defaultTopicId;
    }
    modal?.classList.remove('hidden');
  }

  closeAddWordModal() {
    document.getElementById('modal-add-word')?.classList.add('hidden');
  }

  bindCustomWordModal() {
    document.getElementById('btn-open-add-word')?.addEventListener('click', () => {
      this.openAddWordModal();
    });
    document.getElementById('btn-close-add-word')?.addEventListener('click', () => {
      this.closeAddWordModal();
    });
    document.getElementById('btn-cancel-add-word')?.addEventListener('click', () => {
      this.closeAddWordModal();
    });

    const modal = document.getElementById('modal-add-word');
    modal?.addEventListener('click', (e) => {
      if (e.target === modal) this.closeAddWordModal();
    });

    const form = document.getElementById('form-add-word');
    form?.addEventListener('submit', (e) => {
      e.preventDefault();
      const topicId = document.getElementById('input-word-topic')?.value || 'daily_life';
      const pos = document.getElementById('input-word-pos')?.value || 'noun';
      const word = (document.getElementById('input-word-en')?.value || '').trim();
      const ipa = (document.getElementById('input-word-ipa')?.value || '').trim();
      const meaning = (document.getElementById('input-word-meaning')?.value || '').trim();
      const explanation = (document.getElementById('input-word-explanation')?.value || '').trim();
      const exEn = (document.getElementById('input-word-ex-en')?.value || '').trim();
      const exVi = (document.getElementById('input-word-ex-vi')?.value || '').trim();
      const userNote = (document.getElementById('input-word-note')?.value || '').trim();

      if (!word || !meaning) {
        alert('Vui lòng nhập Từ tiếng Anh và Nghĩa tiếng Việt.');
        return;
      }

      const examples = exEn ? [{ en: exEn, vi: exVi || meaning }] : [];
      const created = Storage.addCustomVocabulary({
        topic_id: topicId,
        part_of_speech: pos,
        word,
        ipa,
        meaning_vi: meaning,
        explanation_vi: explanation || 'Từ vựng cá nhân bạn tự thêm.',
        usage_notes: 'Bạn có thể chỉnh sửa ghi chú riêng bên dưới.',
        examples,
        user_note: userNote
      });

      this.vocabularies.push(created);
      form.reset();
      this.closeAddWordModal();
      this.renderHome();

      // Update active study list if user is currently browsing words
      if (this.activeView === 'study') {
        this.studyWords = [created, ...this.studyWords];
        const countEl = document.getElementById('study-topic-count');
        if (countEl) countEl.textContent = `${this.studyWords.length} từ vựng`;
        this.renderStudyTopicPills();
        this.renderTopicWordsList();
      }
    });
  }

  getRandomWord() {
    if (this.vocabularies.length === 0) return null;
    const randomIndex = Math.floor(Math.random() * this.vocabularies.length);
    return this.vocabularies[randomIndex];
  }

  isVipUser() {
    return Boolean(this.currentProfile?.is_vip);
  }

  getFirstLeafTopicIdOfChapter(chapterId) {
    if (!chapterId) return null;
    const firstChild = this.topics.find(t => !t.is_group && t.parent_id === chapterId);
    return firstChild ? firstChild.id : null;
  }

  isTopicAccessible(topicId) {
    if (this.isVipUser()) return true;
    if (!topicId || topicId === 'all') return true;
    const topicObj = this.topics.find(t => t.id === topicId);
    if (!topicObj) return true;
    if (topicObj.is_group) return true;
    if (!topicObj.parent_id) {
      const firstRootLeaf = this.topics.find(t => !t.is_group && !t.parent_id);
      return firstRootLeaf ? firstRootLeaf.id === topicObj.id : false;
    }
    return this.getFirstLeafTopicIdOfChapter(topicObj.parent_id) === topicObj.id;
  }

  getTopicWordsForUser(topicId, rawList = null) {
    const base = Array.isArray(rawList)
      ? rawList
      : this.vocabularies.filter(v => v.topic_id === topicId);
    if (this.isVipUser()) return base;
    if (!this.isTopicAccessible(topicId)) return [];
    return base.slice(0, 100);
  }

  getAccessibleWordIdSet() {
    if (this.isVipUser()) {
      return new Set(this.vocabularies.map(w => w.id));
    }
    const allowedTopicCounts = new Map();
    const groups = this.topics.filter(t => t.is_group);
    groups.forEach(g => {
      const firstLeafId = this.getFirstLeafTopicIdOfChapter(g.id);
      if (firstLeafId) allowedTopicCounts.set(firstLeafId, 0);
    });
    if (allowedTopicCounts.size === 0) {
      const firstLeaf = this.topics.find(t => !t.is_group);
      if (firstLeaf) allowedTopicCounts.set(firstLeaf.id, 0);
    }

    const idSet = new Set();
    for (const w of this.vocabularies) {
      if (w.is_custom || Storage.isWordBookmarked(w.id) || Storage.getWordNote(w.id).trim().length > 0) {
        idSet.add(w.id);
        continue;
      }
      if (allowedTopicCounts.has(w.topic_id)) {
        const count = allowedTopicCounts.get(w.topic_id);
        if (count < 100) {
          idSet.add(w.id);
          allowedTopicCounts.set(w.topic_id, count + 1);
        }
      }
    }
    return idSet;
  }

  getAccessibleVocabularies() {
    if (this.isVipUser()) return this.vocabularies;
    const idSet = this.getAccessibleWordIdSet();
    return this.vocabularies.filter(w => idSet.has(w.id));
  }

  async initAuth() {
    try {
      const session = await AuthService.getCurrentSession();
      if (session?.user) {
        this.currentUser = session.user;
        this.currentProfile = await AuthService.getCurrentProfile();
      } else {
        this.currentUser = null;
        this.currentProfile = null;
      }
      this.updateAuthUI();

      AuthService.onAuthStateChange(async (event, session) => {
        if (session?.user) {
          this.currentUser = session.user;
          this.currentProfile = await AuthService.getCurrentProfile();
        } else {
          this.currentUser = null;
          this.currentProfile = null;
        }
        this.updateAuthUI();
        this.renderHome();
        if (this.activeView === 'quiz') {
          this.populatePracticeSelectors();
          this.startPractice(this.practiceScopeType === 'mistakes' ? 'mistakes' : 'standard');
        } else if (this.activeView === 'study') {
          if (this.currentStudyTopic?.id && !this.isTopicAccessible(this.currentStudyTopic.id)) {
            this.studyWords = [];
            this.switchView('home');
          } else {
            this.renderStudyTopicPills();
          }
        }
      });
    } catch (e) {
      console.warn('Lỗi initAuth:', e);
    }
  }

  updateAuthUI() {
    const label = document.getElementById('auth-header-label');
    const vipBadge = document.getElementById('vip-status-badge');
    const vipBanner = document.getElementById('home-vip-banner');

    if (this.currentUser) {
      const email = this.currentUser.email || '';
      const shortName = email.split('@')[0] || 'Tài khoản';
      if (label) label.textContent = shortName;

      if (this.isVipUser()) {
        vipBadge?.classList.remove('hidden');
        vipBanner?.classList.add('hidden');
      } else {
        vipBadge?.classList.add('hidden');
        vipBanner?.classList.remove('hidden');
      }
    } else {
      if (label) label.textContent = 'Đăng nhập';
      vipBadge?.classList.add('hidden');
      vipBanner?.classList.remove('hidden');
    }
  }

  openAuthModal() {
    const modal = document.getElementById('modal-auth');
    if (!modal) return;
    modal.classList.remove('hidden');

    const loggedInView = document.getElementById('auth-logged-in-view');
    const formAuth = document.getElementById('form-auth');
    const userEmailEl = document.getElementById('auth-user-email');
    const userVipEl = document.getElementById('auth-user-vip-status');

    if (this.currentUser) {
      formAuth?.classList.add('hidden');
      loggedInView?.classList.remove('hidden');
      if (userEmailEl) userEmailEl.textContent = this.currentUser.email;
      if (userVipEl) {
        userVipEl.textContent = this.isVipUser()
          ? '👑 Thành viên VIP (Đã mở khóa toàn bộ)'
          : '⚡ Gói Miễn Phí (Free)';
      }
    } else {
      formAuth?.classList.remove('hidden');
      loggedInView?.classList.add('hidden');
    }
  }

  closeAuthModal() {
    document.getElementById('modal-auth')?.classList.add('hidden');
  }

  openVipModal() {
    if (!this.currentUser) {
      this.openAuthModal();
      alert('Vui lòng đăng nhập hoặc tạo tài khoản trước khi nâng cấp gói VIP!');
      return;
    }
    const modal = document.getElementById('modal-vip');
    modal?.classList.remove('hidden');
  }

  closeVipModal() {
    if (this.paymentCheckTimer) {
      clearInterval(this.paymentCheckTimer);
      this.paymentCheckTimer = null;
    }
    document.getElementById('payos-qr-section')?.classList.add('hidden');
    document.getElementById('payos-bank-info')?.classList.add('hidden');
    document.getElementById('btn-payos-create-qr')?.classList.remove('hidden');
    document.getElementById('modal-vip')?.classList.add('hidden');
  }

  bindAuthEvents() {
    document.getElementById('btn-auth-header')?.addEventListener('click', () => {
      this.openAuthModal();
    });

    document.getElementById('btn-close-auth-modal')?.addEventListener('click', () => {
      this.closeAuthModal();
    });

    let authMode = 'login'; // 'login' | 'signup'
    const tabLogin = document.getElementById('tab-auth-login');
    const tabSignup = document.getElementById('tab-auth-signup');
    const nameField = document.getElementById('auth-name-field');
    const submitBtn = document.getElementById('btn-auth-submit');
    const titleEl = document.getElementById('auth-modal-title');
    const errorEl = document.getElementById('auth-error-msg');
    const successEl = document.getElementById('auth-success-msg');

    tabLogin?.addEventListener('click', () => {
      authMode = 'login';
      tabLogin.className = 'py-1.5 rounded-lg bg-white text-slate-900 shadow-xs transition';
      tabSignup.className = 'py-1.5 rounded-lg text-slate-500 hover:text-slate-800 transition';
      nameField?.classList.add('hidden');
      if (submitBtn) submitBtn.textContent = 'Đăng nhập ngay';
      if (titleEl) titleEl.textContent = 'Đăng nhập tài khoản';
      errorEl?.classList.add('hidden');
      successEl?.classList.add('hidden');
    });

    tabSignup?.addEventListener('click', () => {
      authMode = 'signup';
      tabSignup.className = 'py-1.5 rounded-lg bg-white text-slate-900 shadow-xs transition';
      tabLogin.className = 'py-1.5 rounded-lg text-slate-500 hover:text-slate-800 transition';
      nameField?.classList.remove('hidden');
      if (submitBtn) submitBtn.textContent = 'Tạo tài khoản mới';
      if (titleEl) titleEl.textContent = 'Đăng ký tài khoản';
      errorEl?.classList.add('hidden');
      successEl?.classList.add('hidden');
    });

    document.getElementById('form-auth')?.addEventListener('submit', async (e) => {
      e.preventDefault();
      const email = document.getElementById('input-auth-email')?.value.trim();
      const password = document.getElementById('input-auth-password')?.value;
      const fullName = document.getElementById('input-auth-name')?.value.trim();

      errorEl?.classList.add('hidden');
      successEl?.classList.add('hidden');
      if (submitBtn) {
        submitBtn.disabled = true;
        submitBtn.textContent = 'Đang xử lý...';
      }

      try {
        if (authMode === 'signup') {
          await AuthService.signUp(email, password, fullName);
          if (successEl) {
            successEl.textContent = 'Đăng ký thành công! Bạn có thể đăng nhập ngay.';
            successEl.classList.remove('hidden');
          }
          tabLogin?.click();
        } else {
          await AuthService.signIn(email, password);
          this.closeAuthModal();
        }
      } catch (err) {
        if (errorEl) {
          errorEl.textContent = err.message || 'Lỗi xác thực tài khoản';
          errorEl.classList.remove('hidden');
        }
      } finally {
        if (submitBtn) {
          submitBtn.disabled = false;
          submitBtn.textContent = authMode === 'signup' ? 'Tạo tài khoản mới' : 'Đăng nhập ngay';
        }
      }
    });

    document.getElementById('btn-auth-logout')?.addEventListener('click', async () => {
      await AuthService.signOut();
      this.closeAuthModal();
    });

    document.getElementById('btn-google-login')?.addEventListener('click', async () => {
      try {
        await AuthService.signInWithGoogle();
      } catch (err) {
        alert(err.message || 'Lỗi đăng nhập Google');
      }
    });
  }

  bindVipPaymentEvents() {
    document.getElementById('btn-open-vip-modal')?.addEventListener('click', () => {
      this.openVipModal();
    });

    document.getElementById('btn-close-vip-modal')?.addEventListener('click', () => {
      this.closeVipModal();
    });

    const createQrBtn = document.getElementById('btn-payos-create-qr');
    const createQrLabel = document.getElementById('btn-payos-label');
    const qrSection = document.getElementById('payos-qr-section');
    const qrImg = document.getElementById('payos-qr-image');
    const qrAmount = document.getElementById('payos-qr-amount');
    const qrCodeEl = document.getElementById('payos-qr-code');
    const bankInfoEl = document.getElementById('payos-bank-info');
    const checkoutLink = document.getElementById('payos-checkout-link');
    const promoInput = document.getElementById('input-promo-code');
    const applyPromoBtn = document.getElementById('btn-apply-promo');
    const promoMsg = document.getElementById('promo-status-msg');
    const lifetimeCard = document.getElementById('plan-card-lifetime');
    const monthlyCard = document.getElementById('plan-card-monthly');
    const planRadios = document.querySelectorAll('input[name="vip_plan_choice"]');

    let activePromoCode = '';

    const syncPlanCardsUI = () => {
      const selected = document.querySelector('input[name="vip_plan_choice"]:checked')?.value || 'lifetime_vip';
      const activeCls = 'cursor-pointer border-2 border-brand-500 bg-brand-50/40 rounded-2xl p-3 flex flex-col justify-between transition shadow-xs';
      const idleCls = 'cursor-pointer border-2 border-slate-200 bg-white rounded-2xl p-3 flex flex-col justify-between hover:border-slate-300 transition';
      if (lifetimeCard) lifetimeCard.className = selected === 'lifetime_vip' ? activeCls : idleCls;
      if (monthlyCard) monthlyCard.className = selected === 'monthly_vip' ? activeCls : idleCls;
      if (createQrLabel) {
        createQrLabel.textContent = selected === 'monthly_vip'
          ? 'Quét mã VietQR — 29.000đ'
          : 'Quét mã VietQR — 99.000đ';
      }
    };

    syncPlanCardsUI();

    planRadios.forEach((radio) => {
      radio.addEventListener('change', () => {
        syncPlanCardsUI();
        // Reset QR cũ nếu người dùng đổi gói học
        if (this.paymentCheckTimer) {
          clearInterval(this.paymentCheckTimer);
          this.paymentCheckTimer = null;
        }
        qrSection?.classList.add('hidden');
        bankInfoEl?.classList.add('hidden');
        createQrBtn?.classList.remove('hidden');
      });
    });

    applyPromoBtn?.addEventListener('click', async () => {
      const code = promoInput?.value.trim().toUpperCase();
      if (!code) {
        alert('Vui lòng nhập mã khuyến mãi');
        return;
      }
      if (!this.currentUser) {
        this.openAuthModal();
        return;
      }

      const session = await AuthService.getCurrentSession();
      const token = session?.access_token;

      applyPromoBtn.disabled = true;
      applyPromoBtn.textContent = '...';
      promoMsg?.classList.add('hidden');

      try {
        const res = await fetch('/api/apply-promo', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({ promo_code: code })
        });
        const json = await res.json();
        if (!json.success) throw new Error(json.message);

        activePromoCode = code;
        if (promoMsg) {
          promoMsg.textContent = json.message;
          promoMsg.className = 'text-xs font-bold text-emerald-600 block';
        }

        // Nếu mã kích hoạt trực tiếp VIP (100%)
        if (json.activated) {
          setTimeout(async () => {
            this.closeVipModal();
            this.currentProfile = await AuthService.getCurrentProfile();
            this.updateAuthUI();
            this.renderHome();
            alert('🎉 Kích hoạt VIP thành công! Bạn đã mở khóa toàn bộ bài học.');
          }, 800);
        }
      } catch (err) {
        if (promoMsg) {
          promoMsg.textContent = err.message || 'Mã không hợp lệ';
          promoMsg.className = 'text-xs font-bold text-rose-600 block';
        }
      } finally {
        applyPromoBtn.disabled = false;
        applyPromoBtn.textContent = 'Áp dụng';
      }
    });

    createQrBtn?.addEventListener('click', async () => {
      if (!this.currentUser) {
        this.openAuthModal();
        return;
      }

      const planChoice = document.querySelector('input[name="vip_plan_choice"]:checked')?.value || 'lifetime_vip';
      const session = await AuthService.getCurrentSession();
      const token = session?.access_token;

      if (!token) {
        alert('Phiên đăng nhập hết hạn. Vui lòng đăng nhập lại!');
        this.openAuthModal();
        return;
      }

      if (createQrBtn) createQrBtn.disabled = true;
      if (createQrLabel) createQrLabel.textContent = 'Đang tạo mã VietQR...';

      try {
        const res = await fetch('/api/create-payment', {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            'Authorization': `Bearer ${token}`
          },
          body: JSON.stringify({ plan_type: planChoice, promo_code: activePromoCode })
        });

        const json = await res.json();
        if (!json.success) {
          throw new Error(json.message || 'Không thể tạo mã thanh toán');
        }

        const {
          orderCode,
          amount,
          checkoutUrl,
          qrCode,
          qrImageUrl,
          qrFallbackUrl,
          accountNumber,
          accountName,
          description
        } = json.data || {};

        if (qrImg) {
          qrImg.dataset.fallbackTried = '';
          qrImg.onerror = () => {
            if (qrFallbackUrl && qrImg.dataset.fallbackTried !== '1') {
              qrImg.dataset.fallbackTried = '1';
              qrImg.src = qrFallbackUrl;
            }
          };
          qrImg.src = qrImageUrl || qrFallbackUrl || qrCode || '';
        }
        if (qrAmount) qrAmount.textContent = `${Number(amount || 0).toLocaleString('vi-VN')}đ`;
        if (qrCodeEl) qrCodeEl.textContent = String(orderCode || '');
        if (checkoutLink && checkoutUrl) checkoutLink.href = checkoutUrl;
        if (bankInfoEl) {
          if (accountNumber || accountName) {
            bankInfoEl.textContent = `STK: ${accountNumber || '—'} • Chủ TK: ${accountName || 'PayOS'} • ND: ${description || orderCode}`;
            bankInfoEl.classList.remove('hidden');
          } else {
            bankInfoEl.classList.add('hidden');
          }
        }

        qrSection?.classList.remove('hidden');
        createQrBtn?.classList.add('hidden');

        // Bắt đầu kiểm tra trạng thái thanh toán tự động (polling an toàn)
        this.startPaymentPolling(orderCode, token);

      } catch (err) {
        alert(err.message || 'Lỗi kết nối tạo thanh toán');
      } finally {
        if (createQrBtn) createQrBtn.disabled = false;
        syncPlanCardsUI();
      }
    });
  }

  startPaymentPolling(orderCode, token) {
    if (this.paymentCheckTimer) clearInterval(this.paymentCheckTimer);

    this.paymentCheckTimer = setInterval(async () => {
      try {
        const res = await fetch(`/api/check-payment?orderCode=${orderCode}`, {
          headers: { 'Authorization': `Bearer ${token}` }
        });
        const json = await res.json();
        if (json.success && json.data?.status === 'PAID') {
          clearInterval(this.paymentCheckTimer);
          this.paymentCheckTimer = null;
          this.closeVipModal();

          const totalWordStr = (this.vocabularies?.length || 0).toLocaleString('vi-VN');
          alert(`🎉 Chúc mừng! Bạn đã nâng cấp gói VIP thành công. Toàn bộ ${totalWordStr} từ vựng và tính năng nâng cao đã được mở khóa!`);
          this.currentProfile = await AuthService.getCurrentProfile();
          this.updateAuthUI();
          this.renderHome();
          if (this.activeView === 'quiz') {
            this.populatePracticeSelectors();
            this.startPractice('standard');
          }
        }
      } catch (err) {
        console.warn('Lỗi kiểm tra thanh toán:', err);
      }
    }, 3000);
  }
}

// Instantiate and start app
const app = new AppController();
if (typeof window !== 'undefined') {
  window.addEventListener('DOMContentLoaded', () => {
    app.init();
  });
}

export { app, AppController };
