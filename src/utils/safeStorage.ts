const memoryLocal = new Map<string, string>();
const memorySession = new Map<string, string>();

export function safeGetLocal(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      return window.localStorage.getItem(key);
    }
  } catch {
    // storage blocked in strict iframe / incognito
  }
  return memoryLocal.get(key) ?? null;
}

export function safeSetLocal(key: string, value: string): void {
  memoryLocal.set(key, value);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      window.localStorage.setItem(key, value);
    }
  } catch {
    // ignore quota / security errors
  }
}

export function safeClearLocalPreferences(): void {
  const keys = [
    'nexora_lang',
    'nexora_theme',
    'nexora_bg_settings',
    'nexora_glass_settings_v8',
    'nexora_glass_settings_v72',
  ];
  for (const k of keys) memoryLocal.delete(k);
  try {
    if (typeof window !== 'undefined' && window.localStorage) {
      for (const k of keys) window.localStorage.removeItem(k);
    }
  } catch {
    // ignore
  }
}

export function safeGetSession(key: string): string | null {
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      return window.sessionStorage.getItem(key);
    }
  } catch {
    // storage blocked
  }
  return memorySession.get(key) ?? null;
}

export function safeSetSession(key: string, value: string): void {
  memorySession.set(key, value);
  try {
    if (typeof window !== 'undefined' && window.sessionStorage) {
      window.sessionStorage.setItem(key, value);
    }
  } catch {
    // ignore
  }
}
