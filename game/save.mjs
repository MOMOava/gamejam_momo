// Save-file layer. Keeps per-level best results, so the level select screen can
// show stars and lock state. Versioned so an old save never breaks a new build.
//
// Shape:
//   {
//     v: 2,
//     cleared: { "<levelIndex>": { stars: 1..3, turns: n, steps: n } },
//     last: <levelIndex>,
//     muted: bool,
//   }

export const SAVE_KEY = 'turn_save_v2';
export const LEGACY_CLEARED = 'turn_v2_cleared';
export const LEGACY_LAST = 'turn_v2_last';

export function emptySave() {
  return { v: 2, cleared: {}, last: 0, muted: false };
}

function storage() {
  try {
    return globalThis.localStorage ?? null;
  } catch {
    return null;    // some file:// contexts throw on access
  }
}

// Read the save, migrating the older "array of cleared indices" format if found.
export function loadSave() {
  const s = storage();
  const base = emptySave();
  if (!s) return base;

  try {
    const raw = s.getItem(SAVE_KEY);
    if (raw) {
      const parsed = JSON.parse(raw);
      if (parsed && parsed.v === 2 && parsed.cleared && typeof parsed.cleared === 'object') {
        return {
          v: 2,
          cleared: parsed.cleared,
          last: Number.isInteger(parsed.last) ? parsed.last : 0,
          muted: !!parsed.muted,
        };
      }
    }
  } catch { /* corrupt save: fall through to migration */ }

  // migrate v1: "cleared" was a bare array of indices with no star data
  try {
    const legacy = s.getItem(LEGACY_CLEARED);
    if (legacy) {
      const arr = JSON.parse(legacy);
      if (Array.isArray(arr)) {
        for (const i of arr) {
          if (Number.isInteger(i)) base.cleared[i] = { stars: 1, turns: null, steps: null };
        }
      }
    }
    const last = s.getItem(LEGACY_LAST);
    if (last !== null && last !== undefined) {
      const n = Number(last);
      if (Number.isFinite(n)) base.last = Math.max(0, Math.floor(n));
    }
  } catch { /* ignore */ }

  return base;
}

export function writeSave(save) {
  const s = storage();
  if (!s) return false;
  try {
    s.setItem(SAVE_KEY, JSON.stringify(save));
    return true;
  } catch {
    return false;   // quota / privacy mode
  }
}

// Record a result. Keeps the BEST (highest stars) result per level.
export function recordResult(save, index, stars, turns, steps) {
  const prev = save.cleared[index];
  if (!prev || stars > prev.stars) {
    save.cleared[index] = { stars, turns, steps };
  }
  return save;
}

export function starsOf(save, index) {
  return save.cleared[index]?.stars ?? 0;
}

export function isCleared(save, index) {
  return Object.prototype.hasOwnProperty.call(save.cleared, index);
}

export function totalStars(save) {
  return Object.values(save.cleared).reduce((n, e) => n + (e.stars || 0), 0);
}

// A level is unlocked if it is the first one, or the previous one is cleared.
export function isUnlocked(save, index) {
  if (index <= 0) return true;
  return isCleared(save, index - 1);
}

export function firstPlayable(save, count) {
  for (let i = 0; i < count; i++) if (!isCleared(save, i)) return i;
  return count - 1;
}
