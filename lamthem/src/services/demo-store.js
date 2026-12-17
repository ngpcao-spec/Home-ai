import { isSlot } from '../domain/calendar.js';

export const STORAGE_KEY = 'lamthem.demo.v1';
export const SCREENS = ['home', 'jobs', 'messages', 'calendar', 'profile'];

function normalize(value) {
  return {
    screen: SCREENS.includes(value?.screen) ? value.screen : 'home',
    availabilityUntil: Number.isFinite(value?.availabilityUntil) ? value.availabilityUntil : null,
    slots: Array.isArray(value?.slots) ? value.slots.filter(isSlot) : [],
    notificationsRead: value?.notificationsRead === true,
  };
}

export function createDemoStore(getStorage = () => window.localStorage) {
  let state = normalize(null);
  let persistent = true;

  function read() {
    if (persistent) {
      try {
        state = normalize(JSON.parse(getStorage().getItem(STORAGE_KEY)));
      } catch {
        // Continue in memory when storage is inaccessible or the saved data is invalid.
      }
    }
    return state;
  }

  return {
    read,
    update(changes) {
      state = normalize({ ...read(), ...changes });
      try {
        getStorage().setItem(STORAGE_KEY, JSON.stringify(state));
        persistent = true;
      } catch {
        persistent = false;
      }
      return state;
    },
  };
}
