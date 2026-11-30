// The seller's decisions on return requests, saved in localStorage as overrides on top of the
// generated requests. Voice commands and the page buttons both go through act().
import { useSyncExternalStore } from 'react';
import { RETURNS_SEED, STATUSES, type ReturnRequest } from './data';
import { applyPatch, decide, mergePatch, type Action, type Patch } from './model';

const KEY = 'brik-voice.returns';
const listeners = new Set<() => void>();
type Overrides = Readonly<Record<string, Patch>>;

function isPatch(x: unknown): x is Patch {
  if (typeof x !== 'object' || x === null) return false;
  const p = x as Patch;
  return (p.status === undefined || STATUSES.includes(p.status)) && (p.events === undefined || Array.isArray(p.events));
}

function load(): Overrides {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw === null) return {};
    const obj: unknown = JSON.parse(raw);
    if (typeof obj !== 'object' || obj === null) return {};
    const out: Record<string, Patch> = {};
    for (const [id, p] of Object.entries(obj)) if (isPatch(p) && RETURNS_SEED.some((r) => r.id === id)) out[id] = p;
    return out;
  } catch {
    return {};
  }
}

let overrides: Overrides = load();
let snapshot: readonly ReturnRequest[] = build();

function build(): readonly ReturnRequest[] {
  return RETURNS_SEED.map((r) => applyPatch(r, overrides[r.id]));
}

function commit(next: Overrides): void {
  overrides = next;
  snapshot = build();
  try {
    localStorage.setItem(KEY, JSON.stringify(overrides));
  } catch {
    // storage blocked or full: keep the in-memory state
  }
  listeners.forEach((l) => l());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** Every request with saved changes applied, newest request first. */
export function getReturns(): readonly ReturnRequest[] {
  return snapshot;
}

export function useReturns(): readonly ReturnRequest[] {
  return useSyncExternalStore(subscribe, getReturns, getReturns);
}

export function findReturn(id: string): ReturnRequest | undefined {
  const want = id.trim().toUpperCase();
  return snapshot.find((r) => r.id === want);
}

/** How many requests the seller has changed in this browser. */
export function changedCount(): number {
  return Object.keys(overrides).length;
}

/** Approve, reject, switch to an exchange or store credit, or mark refunded. Saves on success. */
export function act(id: string, action: Action, at: Date = new Date()): { ok: boolean; reply: string } {
  const r = findReturn(id);
  if (!r) return { ok: false, reply: `I can't find return ${id}.` };
  const d = decide(r, action, at);
  if (d.ok) commit({ ...overrides, [r.id]: mergePatch(overrides[r.id], d.patch) });
  return { ok: d.ok, reply: d.reply };
}

/** Undo every saved change (demo reset). */
export function resetReturns(): void {
  commit({});
}
