const database = 'lamthem-web-push-v1';
let storage;

function open() {
  if (storage) return storage;
  storage = new Promise((resolve, reject) => {
    const request = indexedDB.open(database, 1);
    request.onupgradeneeded = () => request.result.createObjectStore('installation');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
    request.onblocked = () => reject(new Error('PUSH_STORAGE_BLOCKED'));
  }).catch(error => {
    storage = null;
    throw error;
  });
  return storage;
}

export async function pushState(change) {
  const db = await open();
  return new Promise((resolve, reject) => {
    const transaction = db.transaction('installation', change ? 'readwrite' : 'readonly');
    const store = transaction.objectStore('installation');
    const request = store.get('state');
    let state;
    transaction.oncomplete = () => resolve(state);
    transaction.onabort = () => reject(transaction.error ?? new Error('PUSH_STORAGE_ABORTED'));
    request.onsuccess = () => {
      state = request.result ?? { installation: null, active: null, pending: null, retired: [], seen: {} };
      if (change) {
        try {
          change(state);
          store.put(state, 'state');
        } catch {
          transaction.abort();
        }
      }
    };
  });
}

async function claimOffer(field, owner, invitation) {
  let claimed = false;
  await pushState(state => {
    const now = Date.now();
    const mark = owner + ':' + invitation;
    const entries = state[field] ?? {};
    if (entries[mark] > now) return;
    state[field] = Object.fromEntries(Object.entries(entries).filter(([, until]) => until > now).slice(-99));
    state[field][mark] = now + 10 * 60_000;
    claimed = true;
  });
  return claimed;
}

export const claimOfferAlert = (owner, invitation) => claimOffer('offerAlerts', owner, invitation);
export const claimOfferPresentation = (owner, invitation) => claimOffer('offerPresentations', owner, invitation);

export function retireBindings(state, match = () => true) {
  for (const key of ['active', 'pending']) {
    const entry = state[key];
    if (!entry || !match(entry)) continue;
    state.retired.push({ binding: entry.binding, revoker: entry.revoker });
    state[key] = null;
  }
  if (!state.active) state.seen = {};
}
