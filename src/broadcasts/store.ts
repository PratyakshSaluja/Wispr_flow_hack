// Saved WhatsApp campaigns, persisted in localStorage. Seeded with SEEDED on first load.
import { useSyncExternalStore } from 'react';
import { SEEDED, type Broadcast } from './model';

const KEY = 'brik-voice.broadcasts';
const listeners = new Set<() => void>();

function isBroadcast(x: unknown): x is Broadcast {
  if (typeof x !== 'object' || x === null) return false;
  const b = x as Partial<Broadcast>;
  return typeof b.id === 'string' && typeof b.name === 'string' && typeof b.message === 'string' &&
    (b.status === 'draft' || b.status === 'scheduled' || b.status === 'sent') && typeof b.segment === 'object' && b.segment !== null;
}

const newestFirst = (list: readonly Broadcast[]) =>
  [...list].sort((a, b) => Date.parse(b.createdAt) - Date.parse(a.createdAt));

function load(): readonly Broadcast[] {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return newestFirst(SEEDED);
    const list: unknown = JSON.parse(raw);
    return Array.isArray(list) ? newestFirst(list.filter(isBroadcast)) : newestFirst(SEEDED);
  } catch {
    return newestFirst(SEEDED);
  }
}

// Replaced (never mutated) on change, so the snapshot identity is stable between changes.
let snapshot: readonly Broadcast[] = load();

function commit(next: readonly Broadcast[]): void {
  snapshot = newestFirst(next);
  try {
    localStorage.setItem(KEY, JSON.stringify(snapshot));
  } catch {
    // storage blocked or full: keep the in-memory state
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Newest first (by createdAt). */
export function getBroadcasts(): readonly Broadcast[] {
  return snapshot;
}

export function useBroadcasts(): readonly Broadcast[] {
  return useSyncExternalStore(subscribe, getBroadcasts, getBroadcasts);
}

/** Insert or replace by id. */
export function saveBroadcast(b: Broadcast): void {
  const exists = snapshot.some((x) => x.id === b.id);
  commit(exists ? snapshot.map((x) => (x.id === b.id ? b : x)) : [b, ...snapshot]);
}

export function deleteBroadcast(id: string): void {
  if (!snapshot.some((x) => x.id === id)) return;
  commit(snapshot.filter((x) => x.id !== id));
}
