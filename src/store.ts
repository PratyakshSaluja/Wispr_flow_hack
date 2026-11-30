// Order tags (reattempt / call list), shared by voice and the UI, persisted in localStorage.
import { useSyncExternalStore } from 'react';
import type { Tag } from './types';

const KEY = 'brik-voice.tags';
const listeners = new Set<() => void>();

function load(): Map<number, Tag> {
  try {
    const raw = localStorage.getItem(KEY);
    const pairs: unknown = raw ? JSON.parse(raw) : [];
    const map = new Map<number, Tag>();
    if (Array.isArray(pairs)) {
      for (const p of pairs) {
        if (Array.isArray(p) && typeof p[0] === 'number' && (p[1] === 'reattempt' || p[1] === 'call')) map.set(p[0], p[1]);
      }
    }
    return map;
  } catch {
    return new Map();
  }
}

// The snapshot is replaced (never mutated) on change, so its identity is stable between changes.
let snapshot: ReadonlyMap<number, Tag> = load();

function commit(next: Map<number, Tag>): void {
  snapshot = next;
  try {
    localStorage.setItem(KEY, JSON.stringify([...next]));
  } catch {
    // storage full or blocked: keep the in-memory state
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getTags(): ReadonlyMap<number, Tag> {
  return snapshot;
}

export function useTags(): ReadonlyMap<number, Tag> {
  return useSyncExternalStore(subscribe, getTags, getTags);
}

export function setTags(ids: number[], tag: Tag): void {
  if (ids.length === 0) return;
  const next = new Map(snapshot);
  for (const id of ids) next.set(id, tag);
  commit(next);
}

export function clearTags(): void {
  if (snapshot.size === 0) return;
  commit(new Map());
}
