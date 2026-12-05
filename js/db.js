// Tiny IndexedDB wrapper. All data stays on the device.
const DB_NAME = 'budget-pwa';
const DB_VERSION = 1;

let dbPromise;

function open() {
  if (!dbPromise) {
    dbPromise = new Promise((resolve, reject) => {
      const req = indexedDB.open(DB_NAME, DB_VERSION);
      req.onupgradeneeded = () => {
        const db = req.result;
        if (!db.objectStoreNames.contains('entries')) db.createObjectStore('entries', { keyPath: 'id' });
        if (!db.objectStoreNames.contains('settings')) db.createObjectStore('settings');
      };
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
  }
  return dbPromise;
}

function tx(storeName, mode, fn) {
  return open().then(db => new Promise((resolve, reject) => {
    const t = db.transaction(storeName, mode);
    const out = fn(t.objectStore(storeName));
    t.oncomplete = () => resolve(out && 'result' in out ? out.result : undefined);
    t.onerror = () => reject(t.error);
    t.onabort = () => reject(t.error);
  }));
}

// Changes since the last backup, for the backup reminder (Settings → Backup). Kept outside the
// data itself (localStorage) so counting never writes the data again.
const CHANGES = 'budget-changes';
export function changesSinceBackup() { return Number(localStorage.getItem(CHANGES)) || 0; }
export function countChanges(n = 1) {
  try { localStorage.setItem(CHANGES, String(changesSinceBackup() + n)); } catch { /* private mode: no reminder count */ }
}
export function resetChanges() { try { localStorage.removeItem(CHANGES); } catch { /* ignore */ } }
const counted = (n, p) => { countChanges(n); return p; };

export const db = {
  allEntries: () => tx('entries', 'readonly', s => s.getAll()),
  putEntry: entry => counted(1, tx('entries', 'readwrite', s => s.put(entry))),
  putEntries: list => counted(list.length, tx('entries', 'readwrite', s => { list.forEach(e => s.put(e)); })),
  deleteEntry: id => counted(1, tx('entries', 'readwrite', s => s.delete(id))),
  clearEntries: () => tx('entries', 'readwrite', s => s.clear()),
  getSettings: () => tx('settings', 'readonly', s => s.get('settings')),
  saveSettings: settings => tx('settings', 'readwrite', s => s.put(settings, 'settings')),
};
