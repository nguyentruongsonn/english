/**
 * SRS (Spaced Repetition System) Engine
 * Implements an optimized spaced repetition schedule for vocabulary retention.
 */

export function formatDate(d = new Date()) {
  const year = d.getFullYear();
  const month = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function addDays(days, fromDate = new Date()) {
  const result = new Date(fromDate);
  result.setDate(result.getDate() + days);
  return result;
}

export function calculateNextReview(currentLevel = 0, rating = 'good') {
  let nextLevel = 0;
  let intervalDays = 1;

  if (rating === 'again') {
    // Forgot word - reset to level 0 and review tomorrow
    nextLevel = 0;
    intervalDays = 1;
  } else if (rating === 'good') {
    if (currentLevel === 0) {
      nextLevel = 1;
      intervalDays = 3;
    } else if (currentLevel === 1) {
      nextLevel = 2;
      intervalDays = 7;
    } else {
      nextLevel = currentLevel + 1;
      intervalDays = Math.min(30, (currentLevel + 1) * 7);
    }
  } else if (rating === 'easy') {
    if (currentLevel === 0) {
      nextLevel = 2;
      intervalDays = 7;
    } else if (currentLevel === 1) {
      nextLevel = 3;
      intervalDays = 14;
    } else {
      nextLevel = currentLevel + 2;
      intervalDays = Math.min(60, (currentLevel + 2) * 7);
    }
  }

  const nextReviewDate = formatDate(addDays(intervalDays));

  return {
    nextLevel,
    intervalDays,
    nextReviewDate
  };
}
