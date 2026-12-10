// Shared DOM kit for every tool (DESIGN_SYSTEM.md §5). app.js imports from here; the build places this
// file first in the page script. Names declared here are reserved in every tool.

export const THEME_KEY = 'surveyTools.theme';
const DOWNLOAD_REVOKE_DELAY_MS = 30000;

/** The status line: one sentence, type = info | success | warning | error. */
export function setStatus(message, type = 'info') {
  const status = document.getElementById('status');
  status.textContent = message;
  status.dataset.status = type;
}

/* ---------- theme ---------- */

export function applyTheme(theme, persist = false) {
  const isDark = theme === 'dark';
  document.documentElement.dataset.theme = isDark ? 'dark' : 'light';
  const toggle = document.getElementById('themeToggle');
  if (toggle) {
    toggle.textContent = isDark ? 'Light mode' : 'Dark mode';
    toggle.setAttribute('aria-pressed', String(isDark));
  }
  if (persist) storageSet(THEME_KEY, isDark ? 'dark' : 'light');
}

/** Stored choice first, then prefers-color-scheme; dark when neither says otherwise. */
export function initTheme() {
  const stored = storageGet(THEME_KEY, null);
  const prefersLight = window.matchMedia?.('(prefers-color-scheme: light)').matches;
  applyTheme(stored === 'dark' || stored === 'light' ? stored : prefersLight ? 'light' : 'dark');
  document.getElementById('themeToggle')?.addEventListener('click', () => {
    applyTheme(document.documentElement.dataset.theme === 'dark' ? 'light' : 'dark', true);
  });
}

/* ---------- storage (optional: private mode or blocked storage must not break the tool) ---------- */

export function storageGet(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw === null ? fallback : JSON.parse(raw);
  } catch {
    return fallback;
  }
}

export function storageSet(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // Persistence is a convenience only.
  }
}

/* ---------- files out ---------- */

export function downloadBlob(blob, fileName) {
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = fileName;
  link.hidden = true;
  document.body.append(link);
  link.click();
  link.remove();
  // Revoke late: slow mobile browsers start the download after click() returns.
  setTimeout(() => URL.revokeObjectURL(url), DOWNLOAD_REVOKE_DELAY_MS);
}

export function downloadText(text, fileName, type = 'text/plain;charset=utf-8') {
  downloadBlob(new Blob([text], { type }), fileName);
}

/** Clipboard API where allowed (secure context), otherwise a hidden-textarea copy. */
export async function copyText(text) {
  if (navigator.clipboard && window.isSecureContext) {
    try {
      await navigator.clipboard.writeText(text);
      return;
    } catch {
      // Permission denied: fall through to the selection copy.
    }
  }
  const area = document.createElement('textarea');
  area.value = text;
  area.setAttribute('readonly', '');
  area.className = 'visually-hidden';
  document.body.append(area);
  area.select();
  const copied = document.execCommand('copy');
  area.remove();
  if (!copied) throw new Error('Clipboard copy is not available in this browser.');
}

/* ---------- files in ---------- */

/** Wires a button.drop-zone and its hidden file input: click, keyboard, drag and drop. */
export function bindDropZone(zone, input, onFiles) {
  zone.addEventListener('click', () => input.click());
  input.addEventListener('change', () => {
    const files = [...input.files];
    input.value = '';
    if (files.length) onFiles(files);
  });
  const over = (event) => {
    event.preventDefault();
    zone.classList.add('drag-over');
  };
  zone.addEventListener('dragenter', over);
  zone.addEventListener('dragover', over);
  zone.addEventListener('dragleave', () => zone.classList.remove('drag-over'));
  zone.addEventListener('drop', (event) => {
    event.preventDefault();
    zone.classList.remove('drag-over');
    const files = [...(event.dataTransfer?.files ?? [])];
    if (files.length) onFiles(files);
  });
  // A file dropped beside the zone must not navigate away from the tool.
  for (const type of ['dragover', 'drop']) {
    window.addEventListener(type, (event) => {
      if (!zone.contains(event.target)) event.preventDefault();
    });
  }
}

/* ---------- small helpers ---------- */

/** Element with an optional class and text (text goes through textContent only). */
export function createNode(tag, className = '', text = '') {
  const node = document.createElement(tag);
  if (className) node.className = className;
  if (text !== '') node.textContent = text;
  return node;
}

export function debounce(callback, delay) {
  let timer;
  return (...args) => {
    clearTimeout(timer);
    timer = setTimeout(() => callback(...args), delay);
  };
}

export function formatBytes(size) {
  if (size < 1024) return size + ' B';
  if (size < 1024 * 1024) return (size / 1024).toFixed(1) + ' KB';
  return (size / 1024 / 1024).toFixed(2) + ' MB';
}
