import { useEffect, useRef, useState, type ChangeEvent, type FormEvent } from 'react';
import { useLocation } from 'react-router-dom';
import { pageFromPath } from '../query';
import { ambientSupported } from '../voice/ambient';
import { micSupported } from '../voice/speech';
import { Icon } from './icons';
import { suggestionsFor } from './suggestions';
import { Typed } from './Typed';
import { useVoice, type Caught, type Turn } from './voice';
import { Waveform, type WaveState } from './Waveform';

const AUTO_RUN_MS = 900;
const MAX_SUGGESTIONS = 4;
const CAUGHT: Record<Caught, string> = { wake: 'wake word', question: 'heard a question', command: 'heard a command' };

export function VoiceBar({ variant }: { variant: 'hero' | 'dock' }) {
  const v = useVoice();
  const location = useLocation();
  const [value, setValue] = useState('');
  const [focused, setFocused] = useState(false);
  const [threadOpen, setThreadOpen] = useState(false);
  const [heardOpen, setHeardOpen] = useState(false);
  const [dismissed, setDismissed] = useState<number | null>(null);
  const prevLen = useRef(0);
  const armed = useRef(false);
  const timer = useRef<number | undefined>(undefined);
  const barRef = useRef<HTMLElement>(null);

  // The sticky dock's height feeds the sticky table header offset.
  useEffect(() => {
    const el = barRef.current;
    if (variant !== 'dock' || !el || typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => document.documentElement.style.setProperty('--dock-h', `${el.offsetHeight}px`));
    ro.observe(el);
    return () => ro.disconnect();
  }, [variant]);

  const last: Turn | undefined = v.turns[v.turns.length - 1];
  const listening = v.mic.listening;
  const live = v.listening; // always listening
  const lastIgnored = v.ignored[v.ignored.length - 1];

  useEffect(() => () => window.clearTimeout(timer.current), []);

  const submit = (text: string, source: 'typed' | 'chip' = 'typed') => {
    window.clearTimeout(timer.current);
    armed.current = false;
    prevLen.current = 0;
    if (!text.trim()) return;
    setValue('');
    void v.run(text, source);
  };

  const onChange = (e: ChangeEvent<HTMLInputElement>) => {
    const next = e.target.value;
    // Dictation (Wispr Flow) and paste insert many characters in one input event: auto-run them.
    if (next.length - prevLen.current > 3) armed.current = true;
    if (next.length === 0) armed.current = false;
    prevLen.current = next.length;
    setValue(next);
    window.clearTimeout(timer.current);
    if (armed.current) timer.current = window.setTimeout(() => submit(next), AUTO_RUN_MS);
  };

  const onSubmit = (e: FormEvent) => {
    e.preventDefault();
    submit(value);
  };

  // The waveform is state: it only shows while a microphone is actually open.
  const wave: WaveState | null = listening ? 'listening' : live ? 'live' : null;
  const interim = listening ? v.mic.interim : live ? v.ambient.interim : '';
  const shown = interim || value;
  const micError = v.mic.error ?? v.ambient.error;
  const params = new URLSearchParams(location.search);
  const chips = suggestionsFor(pageFromPath(location.pathname), params).slice(0, MAX_SUGGESTIONS);
  const showReply = !!last && last.id !== dismissed;
  const micTitle = listening
    ? 'Stop listening'
    : `Speak with the browser mic.${v.aiOn ? '' : ' AI fallback is off.'} Wispr Flow also works: click the bar and speak.`;

  return (
    <>
      <section ref={barRef} className={`vb-bar vb-${variant}`} aria-label="Ask Brik">
        <form className={`vb-pill${focused ? ' is-focused' : ''}${listening ? ' is-listening' : ''}${live ? ' is-live' : ''}`} onSubmit={onSubmit}>
          {wave && (
            <span className="vb-wave">
              <Waveform state={wave} bars={10} />
            </span>
          )}
          {live && (
            <span className="vb-live" role="status">
              <i aria-hidden="true" /> Listening
            </span>
          )}
          <label className="sr-only" htmlFor={`vb-input-${variant}`}>
            Ask Brik anything about your orders, parcels, stock or ads
          </label>
          <input
            id={`vb-input-${variant}`}
            ref={v.inputRef}
            className="vb-input"
            value={shown}
            onChange={onChange}
            onFocus={() => setFocused(true)}
            onBlur={() => setFocused(false)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setValue('');
                e.currentTarget.blur();
              }
            }}
            placeholder={listening ? 'Listening…' : live ? 'Say “Brik” to change anything' : 'Ask Brik anything'}
            autoComplete="off"
            spellCheck={false}
            enterKeyHint="go"
          />
          {!focused && !shown && (
            <kbd className="vb-kbd" aria-hidden="true">
              /
            </kbd>
          )}
          {micSupported && (
            <button
              type="button"
              className={`vb-mic${listening ? ' on' : ''}`}
              onClick={v.mic.toggle}
              aria-pressed={listening}
              aria-label={listening ? 'Stop listening' : 'Speak with the browser mic'}
              title={micTitle}
            >
              <Icon name="mic" size={17} />
            </button>
          )}
          {ambientSupported && (
            <button
              type="button"
              className={`vb-always${live ? ' on' : ''}`}
              onClick={v.ambient.toggle}
              aria-pressed={live}
              title={live ? 'Always listening is on. Click to turn the mic off.' : 'Keep the mic on and act when someone talks to Brik'}
            >
              <span className="vb-switch" aria-hidden="true" />
              <span className="vb-always-label">Always listening</span>
            </button>
          )}
          <button type="submit" className="vb-go" aria-label="Run" disabled={!value.trim()}>
            <Icon name="send" size={17} />
          </button>
        </form>

        <div className="vb-line">
          {micError ? (
            <span className="vb-error" role="alert">
              <Icon name="alert" size={14} /> {micError}
            </span>
          ) : v.wakeHint ? (
            <span className="vb-wakehint" role="status">
              Say “Brik, {v.wakeHint}” to do that. Anything that changes data needs the wake word.
            </span>
          ) : showReply && last ? (
            <span className={`vb-reply${last.ok ? '' : ' miss'}`}>
              <span className="vb-said-q">“{last.text}”</span>
              {last.caught && <span className="vb-meta-txt">{CAUGHT[last.caught]}</span>}
              {last.heardAs && <span className="vb-meta-txt">heard as “{last.heardAs}”</span>}
              {!last.ok && <span className="vb-miss-label">Didn’t catch that.</span>}
              <span className="vb-answer">
                <Typed key={last.id} text={last.reply} />
              </span>
            </span>
          ) : (
            <span className="vb-suggs" role="list" aria-label="Things you can say">
              {chips.map((c) => (
                <button key={c} type="button" role="listitem" className="vb-sugg" onClick={() => submit(c, 'chip')}>
                  {c}
                </button>
              ))}
            </span>
          )}
          <span className="vb-line-end">
            {showReply && !micError && !v.wakeHint && (
              <button type="button" className="vb-textbtn" onClick={() => setDismissed(last?.id ?? null)} aria-label="Hide the reply and show suggestions">
                <Icon name="x" size={14} />
              </button>
            )}
            {v.ignored.length > 0 && (
              <button type="button" className="vb-textbtn" aria-expanded={heardOpen} onClick={() => setHeardOpen((o) => !o)}>
                Ignored {v.ignored.length}
              </button>
            )}
            {v.turns.length > (showReply ? 1 : 0) && (
              <button type="button" className="vb-textbtn" aria-expanded={threadOpen} onClick={() => setThreadOpen((o) => !o)}>
                History
              </button>
            )}
          </span>
          <span className="sr-only" aria-live="polite">
            {last ? last.reply : ''}
          </span>
        </div>
        {lastIgnored && live && !heardOpen && (
          <p className="vb-ticker" key={lastIgnored.id} aria-live="off">
            ignored: “{lastIgnored.text}”
          </p>
        )}
        {heardOpen && v.ignored.length > 0 && (
          <ol className="thread heard" aria-label="Sentences Brik heard and did not act on">
            {[...v.ignored].reverse().map((h) => (
              <li key={h.id}>
                <span className="thread-src">Ignored</span>
                <span className="thread-q">“{h.text}”</span>
                <span className="thread-a">Not addressed to Brik, so nothing happened.</span>
              </li>
            ))}
          </ol>
        )}
        {threadOpen && v.turns.length > 0 && (
          <ol className="thread" aria-label="Recent turns, newest first">
            {[...v.turns].reverse().map((t) => (
              <li key={t.id} className={t.ok ? '' : 'miss'}>
                <span className="thread-src">{t.source === 'mic' ? 'Mic' : t.source === 'chip' ? 'Clicked' : 'Typed'}</span>
                <span className="thread-q">
                  “{t.text}”{t.caught && <span className="vb-meta-txt"> {CAUGHT[t.caught]}</span>}
                </span>
                <span className="thread-a">{t.reply}</span>
              </li>
            ))}
          </ol>
        )}
      </section>
    </>
  );
}
