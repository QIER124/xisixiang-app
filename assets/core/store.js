// ============================================================
// store.js —— localStorage 读写（静态页面、离线可用）
// ============================================================
import { normalizeState, validateImport } from './logic.js';

export const STORAGE_KEY = 'situ.v1';

function getStorage(storage) {
  try { return storage || globalThis.localStorage || null; } catch { return null; }
}

export function loadState(storage) {
  const s = getStorage(storage);
  if (!s) return normalizeState(null);
  try {
    const raw = s.getItem(STORAGE_KEY);
    if (!raw) return normalizeState(null);
    try { return normalizeState(JSON.parse(raw)); }
    catch {
      try { s.setItem(STORAGE_KEY + '.bak', raw); } catch { /* ignore */ }
      return normalizeState(null);
    }
  } catch { return normalizeState(null); }
}

export function saveState(state, storage) {
  const s = getStorage(storage);
  if (!s) return false;
  try { s.setItem(STORAGE_KEY, JSON.stringify(state)); return true; }
  catch { return false; }
}

export function importState(text) {
  let raw;
  try { raw = JSON.parse(String(text)); } catch { throw new Error('不是有效的 JSON 文件'); }
  return validateImport(raw);
}

export function exportState(state) {
  return JSON.stringify(state, null, 2);
}
