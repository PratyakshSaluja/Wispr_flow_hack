// Always-listening mode: the browser mic stays on, Brik hears the room, and acts only on sentences
// addressed to it. addressed() is the pure decision; useAmbient() is the recogniser loop.
import { cartChangesData } from '../cart/voice';
import { returnsChangesData } from '../returns/voice';
import { useCallback, useEffect, useRef, useState } from 'react';
import type { Command, ParseContext } from '../types';
import { normalise } from './lexicon';
import { parse } from './parse';
import { MIC_ERRORS, claimMic, isSpeaking, onSpeakingChange, recognitionCtor, type Recognition } from './speech';

export type HeardWhy = 'wake' | 'question' | 'command' | 'chatter' | 'needs_wake';
/** text = what to run (wake word stripped). */
export interface Heard { raw: string; text: string; run: boolean; why: HeardWhy }

// Wake word. Speech-to-text rarely spells "Brik" right, so the usual mis-hearings count too. A wake
// word only ever runs something when the rest of the sentence parses, so a loose list is safe.
const NAME = '(?:brik|brick|bric|brikk|briks|bricks|brig|breek|brink|break|brake|b r i k)';
// Real English words among those: on their own they only count when what follows is itself a request.
const LOOSE_NAME = /^[\s"'“]*(?:brig|brink|break|brake)\b/i;
// A bare phrase with one of these is a sentence about something, not a request.
const SENTENCE_WORD = /\b(?:is|are|am|be|been|being|have|has|had|should|would|could|will|wont|cant|called|calling|talk|said|says|think|such|honestly|again|later|problem|crazy|headache|yeah|yes|no|nah)\b/;
const WAKE = `(?:(?:hey|hi|ok|okay|hello)[\\s,]+)?${NAME}`;
const WAKE_START = new RegExp(`^[\\s"'“]*${WAKE}\\b[\\s,.:;!?-]*`, 'i');
const WAKE_END = new RegExp(`[\\s,.;-]*\\b${WAKE}[\\s.!?"'”]*$`, 'i');
const SHORT = 8; // a trailing wake word only counts on short sentences ("only COD, Brik")
const MAX_WORDS = 18;
const BARE_MAX = 8; // a bare phrase with no verb ("failed deliveries this week") must be this short

const QUESTION = /^(?:how many|how much|how is|how are|how did|how do|which|what|whats|where|wheres|why|who|whos|when|is|are|do we|does|did|have we|has|any|kitne|kitna|kitni|kahan|kaha|kyun|kyon)\b/;
const INSTRUCTION = /^(?:show|open|list|give me|tell me|find|get me|get|go to|take me|close|next|previous|go back|back|sort|only|just|what about|how about|remove|clear|sirf|pull up|bring up|display|filter|check|see|search|look up|i want|i need|i would like|id like|we need|we want|let me see|lets see|lets look|can i see|can we see|read|dark mode|light mode|scroll|help)\b/;
// Hinglish forms, checked on the raw words (normalise rewrites them): question words anywhere, "dikhao/batao" at the end
const HINGLISH_QUESTION = /\b(?:kitne|kitna|kitni|kahan|kaha|kyun|kyon|kyu)\b/;
const HINGLISH_END = /\b(?:dikhao|dikha do|batao|bata do|dikhaao|kholo|khol do)\s*[.!?]*$/;
const HINGLISH_START = /^\s*(?:sirf|bas)\b/;
// Talk about the business rather than a request to Brik: opinions, reports of what happened, hedges.
const STATEMENT = /^(?:i think|i guess|i feel|i believe|i heard|i told|i said|i saw|i was|i am|im|we were|we are|we had|we have|they|he|she|you|it was|it is|its|that was|that is|thats|there was|there were|the|those|these|this|yesterday|maybe|probably|because|but|actually|honestly)\b|\b(?:was|were|seems?|looks like|i think|should have|must have|told me|said that)\b/;

/** Commands that change data or leave the read-only world: never without the wake word. */
function changesData(cmd: Command): boolean {
  return (
    cmd.kind === 'tag' ||
    cmd.kind === 'journey_create' || cmd.kind === 'journey_edit' || cmd.kind === 'journey_status' ||
    cmd.kind === 'broadcast_create' || cmd.kind === 'broadcast_edit' || cmd.kind === 'broadcast_status' ||
    (cmd.kind === 'mod' && (cmd.mod === 'returns' ? returnsChangesData(cmd) : cartChangesData(cmd))) ||
    (cmd.kind === 'control' && cmd.what === 'export')
  );
}

const words = (s: string) => s.split(/\s+/).filter(Boolean).length;

/** Does this read as a request to Brik rather than talk about the business? */
function requestShape(text: string): 'question' | 'command' | null {
  const n = normalise(text).replace(/^(?:(?:ok(?:ay)?|so|and|now|hey|um+|uh+|achha|acha|alright|right|well)\s+)+/, '');
  const low = text.toLowerCase();
  if (QUESTION.test(n) || HINGLISH_QUESTION.test(low)) return 'question';
  if (INSTRUCTION.test(n) || HINGLISH_END.test(low) || HINGLISH_START.test(low)) return 'command';
  if (STATEMENT.test(n) || SENTENCE_WORD.test(n)) return null;
  // a bare phrase that parses cleanly, e.g. "failed deliveries this week", "COD orders from Jaipur"
  return words(text) <= BARE_MAX ? 'command' : null;
}

/** Was this sentence meant for Brik? Pure. */
export function addressed(raw: string, ctx: ParseContext): Heard {
  const trimmed = raw.trim();
  const chatter = (why: HeardWhy = 'chatter'): Heard => ({ raw, text: trimmed, run: false, why });

  // 1. wake word at the start, or at the end of a short sentence
  let rest: string | null = null;
  if (WAKE_START.test(trimmed)) rest = trimmed.replace(WAKE_START, '');
  else if (WAKE_END.test(trimmed) && words(trimmed) <= SHORT) rest = trimmed.replace(WAKE_END, '');
  if (rest !== null) {
    rest = rest.trim();
    if (!rest || parse(rest, ctx).kind === 'unknown') return { raw, text: rest, run: false, why: 'chatter' };
    // "break the stuck ones down later" is not "Brik, ...": a loose name needs a request after it
    if (LOOSE_NAME.test(trimmed) && !requestShape(rest)) return chatter();
    return { raw, text: rest, run: true, why: 'wake' };
  }

  // 2. no wake word: must parse, must be safe, must be short, and must read as a request
  const cmd = parse(trimmed, ctx);
  if (cmd.kind === 'unknown') return chatter();
  if (changesData(cmd)) return chatter('needs_wake');
  if (words(trimmed) > MAX_WORDS) return chatter();
  const shape = requestShape(trimmed);
  return shape ? { raw, text: trimmed, run: true, why: shape } : chatter();
}

/** Opt-in trace: run localStorage.setItem('brik-voice.debug', '1') in the console to log every heard sentence. */
export function traceHeard(h: Heard): void {
  try {
    if (localStorage.getItem('brik-voice.debug') === '1') console.info('[brik-voice] heard', h.why, h.run ? 'RUN' : 'ignored', JSON.stringify(h.raw));
  } catch {
    /* storage blocked */
  }
}

export const ambientSupported: boolean = recognitionCtor() !== undefined;

const DEDUPE_MS = 3000;
const PERMISSION = new Set(['not-allowed', 'service-not-allowed', 'audio-capture']);

/**
 * Continuous recognition while `on`. Restarts when the browser ends the session (with a small backoff),
 * pauses while Brik is speaking and while the tab is hidden, hands the mic over to push-to-talk
 * (useMic) and back off for good on permission errors.
 */
export function useAmbient(
  getCtx: () => ParseContext,
  onHeard: (h: Heard) => void,
): { on: boolean; interim: string; error: string | null; start(): void; stop(): void; toggle(): void } {
  const [on, setOn] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);
  const onRef = useRef(false);
  const recRef = useRef<Recognition | null>(null);
  const releaseRef = useRef<(() => void) | null>(null);
  const timerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const backoffRef = useRef(250);
  const lastRef = useRef<{ text: string; at: number }>({ text: '', at: 0 });
  const getCtxRef = useRef(getCtx);
  getCtxRef.current = getCtx;
  const onHeardRef = useRef(onHeard);
  onHeardRef.current = onHeard;

  const clearTimer = () => {
    if (timerRef.current) clearTimeout(timerRef.current);
    timerRef.current = null;
  };

  /** Stop the current recogniser without turning the mode off (pause). */
  const halt = useCallback(() => {
    clearTimer();
    const rec = recRef.current;
    recRef.current = null;
    if (rec) {
      rec.onresult = null;
      rec.onerror = null;
      rec.onend = null;
      rec.abort();
    }
    releaseRef.current?.();
    releaseRef.current = null;
    setInterim('');
  }, []);

  const turnOff = useCallback(() => {
    onRef.current = false;
    setOn(false);
    halt();
  }, [halt]);

  const listen = useCallback(() => {
    clearTimer();
    if (!onRef.current || recRef.current) return;
    if (typeof document !== 'undefined' && document.hidden) return;
    if (isSpeaking()) return;
    const Ctor = recognitionCtor();
    if (!Ctor) return;
    const rec = new Ctor();
    rec.lang = 'en-IN';
    rec.continuous = true;
    rec.interimResults = true;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      let live = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const text = (r?.[0]?.transcript ?? '').trim();
        if (!r?.isFinal) {
          live += `${text} `;
          continue;
        }
        backoffRef.current = 250;
        const now = Date.now();
        if (!text || (text.toLowerCase() === lastRef.current.text && now - lastRef.current.at < DEDUPE_MS)) continue;
        lastRef.current = { text: text.toLowerCase(), at: now };
        const heard = addressed(text, getCtxRef.current());
        traceHeard(heard);
        onHeardRef.current(heard);
      }
      setInterim(live.trim());
    };
    rec.onerror = (e) => {
      if (PERMISSION.has(e.error)) {
        setError(MIC_ERRORS[e.error] ?? `Mic error: ${e.error}.`);
        turnOff();
      }
      // no-speech, aborted, network: onend follows and restarts with backoff
    };
    rec.onend = () => {
      recRef.current = null;
      releaseRef.current?.(); // give the mic back before the restart claims it again
      releaseRef.current = null;
      setInterim('');
      if (!onRef.current) return;
      const wait = backoffRef.current;
      backoffRef.current = Math.min(wait * 2, 5000);
      timerRef.current = setTimeout(listen, wait);
    };
    recRef.current = rec;
    releaseRef.current = claimMic(turnOff); // push-to-talk taking the mic turns this mode off
    try {
      rec.start();
    } catch {
      recRef.current = null;
      releaseRef.current?.();
      releaseRef.current = null;
      timerRef.current = setTimeout(listen, 1000);
    }
  }, [turnOff]);

  const start = useCallback(() => {
    if (!recognitionCtor()) {
      setError('This browser has no speech recognition. Always listening needs Chrome or Edge.');
      return;
    }
    setError(null);
    onRef.current = true;
    setOn(true);
    backoffRef.current = 250;
    listen();
  }, [listen]);

  const toggle = useCallback(() => (onRef.current ? turnOff() : start()), [start, turnOff]);

  // pause while Brik speaks, and while the tab is hidden
  useEffect(() => {
    const offSpeak = onSpeakingChange((speaking) => {
      if (!onRef.current) return;
      if (speaking) halt();
      else timerRef.current = setTimeout(listen, 400);
    });
    const onVis = () => {
      if (!onRef.current) return;
      if (document.hidden) halt();
      else listen();
    };
    document.addEventListener('visibilitychange', onVis);
    return () => {
      offSpeak();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [halt, listen]);

  useEffect(
    () => () => {
      onRef.current = false;
      halt();
    },
    [halt],
  );

  return { on, interim, error, start, stop: turnOff, toggle };
}
