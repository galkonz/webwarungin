/**
 * Rate limiter sliding-window sederhana di memori untuk mencegah brute-force login/register.
 */
const buckets = new Map();

function prune(key, windowMs, now) {
  const arr = buckets.get(key);
  if (!arr) return [];
  const valid = arr.filter((ts) => now - ts < windowMs);
  if (valid.length === 0) buckets.delete(key);
  else buckets.set(key, valid);
  return valid;
}

export function checkRateLimit(key, { max = 10, windowMs = 15 * 60 * 1000 } = {}) {
  const now = Date.now();
  const valid = prune(key, windowMs, now);
  if (valid.length >= max) {
    const retryAfterSec = Math.ceil((windowMs - (now - valid[0])) / 1000);
    return { allowed: false, retryAfterSec };
  }
  return { allowed: true, retryAfterSec: 0 };
}

export function recordRateLimitHit(key, { windowMs = 15 * 60 * 1000 } = {}) {
  const now = Date.now();
  const valid = prune(key, windowMs, now);
  valid.push(now);
  buckets.set(key, valid);
}

export function clearRateLimit(key) {
  buckets.delete(key);
}

export function resetAllRateLimits() {
  buckets.clear();
}
