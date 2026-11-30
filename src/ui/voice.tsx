/// <reference types="vite/client" />
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type RefObject,
} from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { aiRewrite, aiStatus } from '../voice/ai';
import { addressed, useAmbient, type Heard } from '../voice/ambient';
import { execute } from '../voice/execute';
import { parse } from '../voice/parse';
import { speak, stopSpeaking, useMic } from '../voice/speech';
import { getTags, setTags } from '../store';
import { pageFromPath, readFilters } from '../query';
import type { Effect, Page, ParseContext } from '../types';
import { exportScreen } from './csv';
import { readPref, reducedMotion, setTheme, writePref } from './theme';
import { useToast } from './Toast';

export type Source = 'mic' | 'typed' | 'chip';
/** How always-listening caught a sentence that it ran. */
export type Caught = 'wake' | 'question' | 'command';

export interface Turn {
  id: number;
  text: string;
  heardAs?: string; // AI rewrite, when used
  caught?: Caught;
  reply: string;
  ok: boolean;
  source: Source;
  page: Page;
}

export interface Ignored {
  id: number;
  text: string;
}

export interface BroadcastChange {
  n: number;
  id: string;
  change: Extract<Effect, { type: 'broadcast' }>['change'];
}

export interface JourneyChange {
  n: number; // bumps on every change so the page can react to repeats
  id: string;
  change: Extract<Effect, { type: 'journey' }>['change'];
}

interface VoiceApi {
  run(text: string, source: Source, caught?: Caught): Promise<void>;
  turns: Turn[];
  busy: boolean;
  aiOn: boolean;
  /** Speak replies to typed and clicked turns too (voice turns are always spoken unless muted). */
  speakOn: boolean;
  setSpeakOn(v: boolean): void;
  muted: boolean;
  setMuted(v: boolean): void;
  helpOpen: boolean;
  setHelpOpen(v: boolean): void;
  inputRef: RefObject<HTMLInputElement | null>;
  focusBar(): void;
  mic: ReturnType<typeof useMic>;
  ambient: ReturnType<typeof useAmbient>;
  /** Always listening is on (or, in dev screenshots only, previewed as on). */
  listening: boolean;
  wakeHint: string | null;
  ignored: Ignored[];
  journeyChange: JourneyChange | null;
  broadcastChange: BroadcastChange | null;
}

const Ctx = createContext<VoiceApi | null>(null);

export function useVoice(): VoiceApi {
  const v = useContext(Ctx);
  if (!v) throw new Error('useVoice outside VoiceProvider');
  return v;
}

export const isListPage = (p: Page): p is 'orders' | 'deliveries' => p === 'orders' || p === 'deliveries';

const SPEAK_KEY = 'brik-speak';
const HINT_MS = 7000;

declare global {
  interface Window {
    /** Dev only: feed a sentence through always-listening as if the mic heard it. */
    __brikHear?: (raw: string) => void;
    /** Dev only: show the always-listening UI without a microphone (headless screenshots). */
    __brikListenPreview?: (on: boolean) => void;
  }
}

export function VoiceProvider({ children }: { children: ReactNode }) {
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const locRef = useRef(location);
  locRef.current = location;

  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [aiOn, setAiOn] = useState(false);
  const [speakOn, setSpeakOnState] = useState(() => readPref(SPEAK_KEY, false));
  const speakRef = useRef(speakOn);
  const [muted, setMutedState] = useState(false);
  const mutedRef = useRef(false);
  const [helpOpen, setHelpOpen] = useState(false);
  const [wakeHint, setWakeHint] = useState<string | null>(null);
  const [ignored, setIgnored] = useState<Ignored[]>([]);
  const [journeyChange, setJourneyChange] = useState<JourneyChange | null>(null);
  const [broadcastChange, setBroadcastChange] = useState<BroadcastChange | null>(null);
  const [preview, setPreview] = useState(false);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const lastReply = useRef('');
  const seq = useRef(0);
  const hintTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    let alive = true;
    void aiStatus().then((on) => alive && setAiOn(on));
    return () => {
      alive = false;
    };
  }, []);

  const setSpeakOn = useCallback((v: boolean) => {
    speakRef.current = v;
    setSpeakOnState(v);
    writePref(SPEAK_KEY, v);
    if (v) {
      mutedRef.current = false;
      setMutedState(false);
    } else stopSpeaking();
  }, []);

  const setMuted = useCallback((v: boolean) => {
    mutedRef.current = v;
    setMutedState(v);
    if (v) stopSpeaking();
  }, []);

  /** The parse context of whatever is on screen right now. */
  const ctxNow = useCallback((): ParseContext => {
    const { pathname, search } = locRef.current;
    const page = pageFromPath(pathname);
    const params = new URLSearchParams(search);
    return {
      page,
      filters: isListPage(page) ? readFilters(params) : {},
      drawerOpen: params.has('order'),
      journeyId: page === 'journeys' ? params.get('j') ?? undefined : undefined,
      broadcastId: page === 'campaigns' ? params.get('c') ?? undefined : undefined,
      params,
    };
  }, []);

  const applyEffect = useCallback(
    (e: Effect, pathname: string, search: string) => {
      switch (e.type) {
        case 'export': {
          const msg = exportScreen(pathname, search, getTags());
          toast(msg || 'Open Orders, Deliveries, Stock or Campaigns to export a list.', msg ? 'ok' : 'warn');
          break;
        }
        case 'theme':
          setTheme(e.value);
          break;
        case 'scroll':
          window.scrollBy({ top: (e.dir === 'down' ? 0.7 : -0.7) * window.innerHeight, behavior: reducedMotion() ? 'auto' : 'smooth' });
          break;
        case 'tag':
          setTags(e.ids, e.tag);
          toast(
            e.tag === 'reattempt'
              ? `${e.ids.length === 1 ? '1 parcel' : `${e.ids.length} parcels`} marked for reattempt`
              : `${e.ids.length === 1 ? '1 customer' : `${e.ids.length} customers`} added to the call list`,
          );
          break;
        case 'voice':
          setMuted(!e.on);
          break;
        case 'repeat':
          if (lastReply.current) speak(lastReply.current);
          break;
        case 'help':
          setHelpOpen(true);
          break;
        case 'journey': {
          setJourneyChange((c) => ({ n: (c?.n ?? 0) + 1, id: e.id, change: e.change }));
          const words = { created: 'Journey drafted', edited: 'Journey updated', live: 'Journey is live', paused: 'Journey paused', deleted: 'Journey deleted' };
          toast(words[e.change]);
          break;
        }
        case 'broadcast': {
          setBroadcastChange((c) => ({ n: (c?.n ?? 0) + 1, id: e.id, change: e.change }));
          const words = {
            created: 'Campaign drafted',
            edited: 'Campaign updated',
            scheduled: 'Campaign scheduled',
            sent: 'Marked as sent (demo: nothing went out)',
            draft: 'Back to draft',
            deleted: 'Campaign deleted',
          };
          toast(words[e.change]);
          break;
        }
      }
    },
    [setMuted, toast],
  );

  const run = useCallback(
    async (raw: string, source: Source, caught?: Caught) => {
      const text = raw.trim();
      if (!text) return;
      const { pathname, search } = locRef.current;
      const page = pageFromPath(pathname);
      const params = new URLSearchParams(search);
      const ctx = ctxNow();
      let cmd = parse(text, ctx);
      let heardAs: string | undefined;
      if (cmd.kind === 'unknown' && aiOn) {
        setBusy(true);
        try {
          const rewritten = await aiRewrite(text, ctx);
          if (rewritten) {
            heardAs = rewritten;
            cmd = parse(rewritten, ctx);
          }
        } finally {
          setBusy(false);
        }
      }
      const out = execute(cmd, { page, params, tags: getTags() });
      if (out.back) navigate(-1);
      else if (out.url && out.url !== pathname + search) navigate(out.url);
      if (out.effect) applyEffect(out.effect, pathname, search);

      setWakeHint(null);
      const isRepeat = out.effect?.type === 'repeat';
      if (!isRepeat) lastReply.current = out.reply;
      setTurns((ts) => [...ts.slice(-4), { id: ++seq.current, text, heardAs, caught, reply: out.reply, ok: out.ok, source, page }]);
      if (!isRepeat && !mutedRef.current && (source === 'mic' || speakRef.current)) speak(out.reply);
    },
    [aiOn, applyEffect, ctxNow, navigate],
  );

  const runRef = useRef(run);
  runRef.current = run;
  const onFinal = useCallback((t: string) => void runRef.current(t, 'mic'), []);
  const mic = useMic(onFinal);

  // Always listening: the engine decides whether a sentence was meant for Brik; the UI shows every outcome.
  const onHeard = useCallback((h: Heard) => {
    if (h.run) {
      const caught: Caught = h.why === 'wake' ? 'wake' : h.why === 'question' ? 'question' : 'command';
      void runRef.current(h.text, 'mic', caught);
      return;
    }
    window.clearTimeout(hintTimer.current);
    if (h.why === 'needs_wake') {
      setWakeHint(h.text);
      hintTimer.current = window.setTimeout(() => setWakeHint(null), HINT_MS);
    } else {
      setIgnored((xs) => [...xs.slice(-2), { id: ++seq.current, text: h.raw.trim() }]);
    }
  }, []);
  const ambient = useAmbient(ctxNow, onHeard);
  const listening = ambient.on || preview;

  // Dev-only hooks so a headless browser (no microphone) can exercise and screenshot this mode.
  useEffect(() => {
    if (!import.meta.env.DEV) return;
    window.__brikHear = (raw) => onHeard(addressed(raw, ctxNow()));
    window.__brikListenPreview = (on) => setPreview(on);
    return () => {
      delete window.__brikHear;
      delete window.__brikListenPreview;
    };
  }, [ctxNow, onHeard]);

  const focusBar = useCallback(() => inputRef.current?.focus(), []);

  // "/" or Cmd/Ctrl+K focuses the bar from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const el = e.target as HTMLElement | null;
      const typing = !!el && (el.tagName === 'INPUT' || el.tagName === 'TEXTAREA' || el.tagName === 'SELECT' || el.isContentEditable);
      if ((e.key === 'k' || e.key === 'K') && (e.metaKey || e.ctrlKey)) {
        e.preventDefault();
        focusBar();
      } else if (e.key === '/' && !typing) {
        e.preventDefault();
        focusBar();
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [focusBar]);

  useEffect(() => () => window.clearTimeout(hintTimer.current), []);

  const api = useMemo<VoiceApi>(
    () => ({
      run, turns, busy, aiOn, speakOn, setSpeakOn, muted, setMuted, helpOpen, setHelpOpen, inputRef, focusBar, mic, ambient,
      listening, wakeHint, ignored, journeyChange, broadcastChange,
    }),
    [run, turns, busy, aiOn, speakOn, setSpeakOn, muted, setMuted, helpOpen, focusBar, mic, ambient, listening, wakeHint, ignored, journeyChange, broadcastChange],
  );
  return <Ctx.Provider value={api}>{children}</Ctx.Provider>;
}
