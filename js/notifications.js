/**
 * Notification Manager
 * Handles Web Notifications and daily study reminders.
 */

let reminderInterval = null;
let lastNotifiedDate = null;

export const NotificationManager = {
  isSupported() {
    return typeof window !== 'undefined' && 'Notification' in window;
  },

  async requestPermission() {
    if (!this.isSupported()) return false;
    try {
      const permission = await window.Notification.requestPermission();
      return permission === 'granted';
    } catch (e) {
      console.warn('Error requesting notification permission:', e);
      return false;
    }
  },

  getPermissionState() {
    if (!this.isSupported()) return 'unsupported';
    return window.Notification.permission;
  },

  async sendLocalNotification(title, body, icon = 'icons/icon-192.png') {
    if (!this.isSupported()) return;
    if (window.Notification.permission !== 'granted') return;

    try {
      if ('serviceWorker' in navigator) {
        const registration = await navigator.serviceWorker.ready;
        if (registration && registration.showNotification) {
          await registration.showNotification(title, {
            body,
            icon,
            badge: icon,
            vibrate: [200, 100, 200]
          });
          return;
        }
      }
      new window.Notification(title, { body, icon });
    } catch (err) {
      console.warn('Failed to send local notification:', err);
    }
  },

  cancelDailyReminder() {
    if (reminderInterval) {
      clearInterval(reminderInterval);
      reminderInterval = null;
    }
  },

  scheduleDailyReminder(timeString = '20:00', getSampleWordFn = null) {
    this.cancelDailyReminder();

    if (!timeString || !timeString.includes(':')) return false;

    // Check periodically if current time matches
    reminderInterval = setInterval(() => {
      const now = new Date();
      const currentHours = String(now.getHours()).padStart(2, '0');
      const currentMinutes = String(now.getMinutes()).padStart(2, '0');
      const currentTime = `${currentHours}:${currentMinutes}`;
      const todayStr = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`;

      if (currentTime === timeString && lastNotifiedDate !== todayStr) {
        lastNotifiedDate = todayStr;

        const sampleWord = typeof getSampleWordFn === 'function' ? getSampleWordFn() : null;
        let title = '🔥 Đã đến giờ học tiếng Anh rồi!';
        let body = 'Hãy dành 5 phút ôn lại các từ vựng hôm nay để giữ chuỗi ngày học nhé.';

        if (sampleWord) {
          title = `✈️ Từ vựng hôm nay: "${sampleWord.word}"`;
          body = `Bạn có nhớ "${sampleWord.word}" (${sampleWord.part_of_speech}) nghĩa là gì không? Chạm để ôn tập ngay!`;
        }

        this.sendLocalNotification(title, body);
      }
    }, 25000); // Check every 25s for reliable minute match without second sensitivity

    return true;
  }
};
