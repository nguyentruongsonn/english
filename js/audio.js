/**
 * Audio Player using Web Speech API (SpeechSynthesis)
 * Provides high quality, zero-cost, offline-friendly pronunciation for English words and examples.
 */

export const AudioPlayer = {
  isSupported() {
    return typeof window !== 'undefined' && 'speechSynthesis' in window && 'SpeechSynthesisUtterance' in window;
  },

  async getVoices() {
    if (!this.isSupported()) return [];
    
    return new Promise(resolve => {
      let voices = window.speechSynthesis.getVoices();
      if (voices && voices.length > 0) {
        return resolve(voices);
      }
      window.speechSynthesis.onvoiceschanged = () => {
        voices = window.speechSynthesis.getVoices();
        resolve(voices);
      };
      // Fallback timeout in case event doesn't fire
      setTimeout(() => {
        resolve(window.speechSynthesis.getVoices() || []);
      }, 500);
    });
  },

  stop() {
    if (!this.isSupported()) return;
    try {
      window.speechSynthesis.cancel();
    } catch (err) {
      console.warn('Failed to cancel speech:', err);
    }
  },

  async speak(text, lang = 'en-US', rate = 1.0) {
    if (!text) return;
    if (!this.isSupported()) {
      console.warn('Web Speech API is not supported in this environment');
      return;
    }

    return new Promise((resolve) => {
      try {
        // Cancel ongoing speech to make response immediate
        window.speechSynthesis.cancel();

        const utterance = new window.SpeechSynthesisUtterance(text);
        utterance.lang = lang;
        utterance.rate = Math.max(0.5, Math.min(2.0, rate || 1.0));

        // Find appropriate English voice
        const voices = window.speechSynthesis.getVoices();
        const preferredVoice = voices.find(v => 
          (v.lang === lang || v.lang.startsWith('en')) && 
          (v.name.includes('Google') || v.name.includes('Natural') || v.name.includes('Samantha') || v.name.includes('US'))
        ) || voices.find(v => v.lang.startsWith('en'));

        if (preferredVoice) {
          utterance.voice = preferredVoice;
        }

        utterance.onend = () => resolve();
        utterance.onerror = (e) => {
          console.warn('SpeechSynthesis error:', e);
          resolve();
        };

        window.speechSynthesis.speak(utterance);
      } catch (err) {
        console.warn('Failed to speak utterance:', err);
        resolve();
      }
    });
  }
};
