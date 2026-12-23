/**
 * The last good copy of what a screen showed, for a court with no signal. It lives on this phone and
 * is emptied when they sign out. Every read and write can fail; nothing may depend on it.
 */
const PRE = "rally:seen:";
export type Kept<T> = { value: T; at: number };
export const keep = (path: string, value: unknown): void => { try { localStorage.setItem(PRE + path, JSON.stringify({ value, at: Date.now() })); } catch { /* full or blocked */ } };
export function kept<T>(path: string): Kept<T> | null { try { const s = localStorage.getItem(PRE + path); return s ? JSON.parse(s) as Kept<T> : null; } catch { return null; } }
export const forget = (): void => { try { for (const k of Object.keys(localStorage)) if (k.startsWith("rally:")) localStorage.removeItem(k); } catch { /* blocked */ } };
