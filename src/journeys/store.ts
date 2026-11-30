// Saved journeys, persisted in localStorage. Same pattern as src/store.ts.
import { useSyncExternalStore } from 'react';
import type { Journey } from './model';

const KEY = 'brik-voice.journeys';
const listeners = new Set<() => void>();

function isJourney(x: unknown): x is Journey {
  if (typeof x !== 'object' || x === null) return false;
  const j = x as Partial<Journey>;
  return typeof j.id === 'string' && typeof j.name === 'string' && Array.isArray(j.steps) &&
    (j.status === 'draft' || j.status === 'live' || j.status === 'paused');
}

function load(): readonly Journey[] {
  try {
    const raw = localStorage.getItem(KEY);
    const list: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(list) ? list.filter(isJourney) : [];
  } catch {
    return [];
  }
}

// Replaced (never mutated) on change, so the snapshot identity is stable between changes.
let snapshot: readonly Journey[] = load();

function commit(next: readonly Journey[]): void {
  snapshot = next;
  try {
    localStorage.setItem(KEY, JSON.stringify(next));
  } catch {
    // storage blocked or full: keep the in-memory state
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Newest first. */
export function getJourneys(): readonly Journey[] {
  return snapshot;
}

export function useJourneys(): readonly Journey[] {
  return useSyncExternalStore(subscribe, getJourneys, getJourneys);
}

/** Insert (at the top) or replace by id. */
export function saveJourney(j: Journey): void {
  const i = snapshot.findIndex((x) => x.id === j.id);
  commit(i === -1 ? [j, ...snapshot] : snapshot.map((x) => (x.id === j.id ? j : x)));
}

export function deleteJourney(id: string): void {
  if (!snapshot.some((x) => x.id === id)) return;
  commit(snapshot.filter((x) => x.id !== id));
}
