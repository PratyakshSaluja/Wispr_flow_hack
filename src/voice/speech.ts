// Browser speech: recognition (mic -> text) and synthesis (reply -> voice). Safe no-ops when unsupported.
import { useCallback, useEffect, useRef, useState } from 'react';

// Minimal Web Speech API typings (not in lib.dom for every TS version).
export interface SpeechAlternative { transcript: string }
export interface SpeechResult { readonly isFinal: boolean; readonly length: number; [i: number]: SpeechAlternative }
export interface SpeechResultList { readonly length: number; [i: number]: SpeechResult }
export interface SpeechResultEvent { resultIndex: number; results: SpeechResultList }
export interface SpeechErrorEvent { error: string }
export interface Recognition {
  lang: string;
  interimResults: boolean;
  continuous: boolean;
  maxAlternatives: number;
  onresult: ((e: SpeechResultEvent) => void) | null;
  onerror: ((e: SpeechErrorEvent) => void) | null;
  onend: (() => void) | null;
  start(): void;
  stop(): void;
  abort(): void;
}
export type RecognitionCtor = new () => Recognition;

export function recognitionCtor(): RecognitionCtor | undefined {
  if (typeof window === 'undefined') return undefined;
  const w = window as unknown as { SpeechRecognition?: RecognitionCtor; webkitSpeechRecognition?: RecognitionCtor };
  return w.SpeechRecognition ?? w.webkitSpeechRecognition;
}

export const micSupported: boolean = recognitionCtor() !== undefined;

export const MIC_ERRORS: Record<string, string> = {
  'not-allowed': 'Microphone permission was denied. Allow the mic for this site and try again.',
  'service-not-allowed': 'Microphone permission was denied. Allow the mic for this site and try again.',
  'no-speech': "I didn't hear anything. Tap the mic and speak.",
  'audio-capture': 'No microphone was found.',
  network: 'The browser speech service could not be reached.',
  'language-not-supported': 'This browser cannot recognise Indian English.',
};

// ---------------------------------------------------------------- one recogniser at a time

let micOwner: { release: () => void } | null = null;

/**
 * Take the microphone. Whoever held it (push-to-talk useMic or always-listening useAmbient) is told to
 * stop first, so two recognisers never run at once. Returns a function that gives the mic back.
 */
export function claimMic(release: () => void): () => void {
  const prev = micOwner;
  const me = { release };
  micOwner = me;
  if (prev) prev.release();
  return () => {
    if (micOwner === me) micOwner = null;
  };
}

// ---------------------------------------------------------------- speaking state (so the mic never hears Brik)

let speaking = false;
const speakingListeners = new Set<(on: boolean) => void>();
function setSpeaking(on: boolean): void {
  if (speaking === on) return;
  speaking = on;
  speakingListeners.forEach((l) => l(on));
}
/** True while a reply is being spoken. */
export function isSpeaking(): boolean {
  return speaking;
}
/** Called with true when Brik starts speaking and false when it stops. Returns an unsubscribe. */
export function onSpeakingChange(listener: (on: boolean) => void): () => void {
  speakingListeners.add(listener);
  return () => {
    speakingListeners.delete(listener);
  };
}

export function useMic(onFinal: (text: string) => void): {
  listening: boolean; interim: string; error: string | null; start(): void; stop(): void; toggle(): void;
} {
  const [listening, setListening] = useState(false);
  const [interim, setInterim] = useState('');
  const [error, setError] = useState<string | null>(null);
  const recRef = useRef<Recognition | null>(null);
  const onFinalRef = useRef(onFinal);
  onFinalRef.current = onFinal;

  const stop = useCallback(() => {
    recRef.current?.stop();
  }, []);

  const start = useCallback(() => {
    const Ctor = recognitionCtor();
    if (!Ctor) {
      setError('This browser has no speech recognition. Use Chrome or Edge, or dictate with Wispr Flow.');
      return;
    }
    if (recRef.current) return;
    stopSpeaking();
    const rec = new Ctor();
    const giveBack = claimMic(() => rec.abort());
    rec.lang = 'en-IN';
    rec.interimResults = true;
    rec.continuous = false;
    rec.maxAlternatives = 1;
    rec.onresult = (e) => {
      let live = '';
      for (let i = e.resultIndex; i < e.results.length; i++) {
        const r = e.results[i];
        const text = r?.[0]?.transcript ?? '';
        if (r?.isFinal) {
          setInterim('');
          if (text.trim()) onFinalRef.current(text.trim());
          rec.stop(); // one command per tap
          return;
        }
        live += text;
      }
      setInterim(live);
    };
    rec.onerror = (e) => {
      if (e.error !== 'aborted') setError(MIC_ERRORS[e.error] ?? `Mic error: ${e.error}.`);
    };
    rec.onend = () => {
      giveBack();
      if (recRef.current === rec) recRef.current = null;
      setListening(false);
      setInterim('');
    };
    recRef.current = rec;
    setError(null);
    setInterim('');
    try {
      rec.start();
      setListening(true);
    } catch {
      giveBack();
      recRef.current = null;
      setError('The mic could not start. Try again.');
    }
  }, []);

  const toggle = useCallback(() => {
    if (recRef.current) stop();
    else start();
  }, [start, stop]);

  useEffect(
    () => () => {
      const rec = recRef.current;
      recRef.current = null;
      if (rec) {
        rec.onresult = null;
        rec.onerror = null;
        rec.onend = null;
        rec.abort();
      }
    },
    [],
  );

  return { listening, interim, error, start, stop, toggle };
}

const synth = (): SpeechSynthesis | undefined =>
  typeof window !== 'undefined' && 'speechSynthesis' in window ? window.speechSynthesis : undefined;

/** Speakable text: '₹2,499' -> '2,499 rupees', '4.2x' -> '4.2 times'. */
function spoken(text: string): string {
  return text
    .replace(/₹\s?([\d,]+(?:\.\d+)?)/g, '$1 rupees')
    .replace(/₹/g, ' rupees ')
    .replace(/(\d)x\b/g, '$1 times');
}

export function speak(text: string): void {
  const s = synth();
  if (!s || !text.trim()) return;
  s.cancel();
  const u = new SpeechSynthesisUtterance(spoken(text));
  u.lang = 'en-IN';
  const voices = s.getVoices();
  const voice =
    voices.find((v) => v.lang.replace('_', '-').toLowerCase() === 'en-in') ?? voices.find((v) => v.lang.toLowerCase().startsWith('en'));
  if (voice) u.voice = voice;
  u.rate = 1.05;
  u.onstart = () => setSpeaking(true);
  u.onend = () => {
    if (!s.speaking) setSpeaking(false);
  };
  u.onerror = () => {
    if (!s.speaking) setSpeaking(false);
  };
  setSpeaking(true);
  s.speak(u);
}

export function stopSpeaking(): void {
  synth()?.cancel();
  setSpeaking(false);
}
