import { useEffect, useRef } from 'react';
import { ambientSupported } from '../voice/ambient';
import { Mascot } from './bits';
import { EXAMPLES } from '../voice/execute';
import { micSupported } from '../voice/speech';
import { Icon } from './icons';
import { HELP_GROUPS } from './suggestions';
import { useVoice } from './voice';

export function HelpSheet() {
  const v = useVoice();
  const ref = useRef<HTMLDivElement>(null);
  const open = v.helpOpen;

  useEffect(() => {
    if (!open) return;
    ref.current?.focus();
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') v.setHelpOpen(false);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [open, v]);

  if (!open) return null;
  const say = (t: string) => {
    v.setHelpOpen(false);
    void v.run(t, 'chip');
  };

  return (
    <div className="sheet-scrim" onClick={() => v.setHelpOpen(false)}>
      <div
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-labelledby="help-title"
        tabIndex={-1}
        ref={ref}
        onClick={(e) => e.stopPropagation()}
      >
        <header className="sheet-head">
          <Mascot pose="support" size={52} className="sheet-mascot" />
          <div className="sheet-head-txt">
            <h2 id="help-title">
              What can I say?
            </h2>
            <p className="page-sub">Click a line to run it. Follow-ups remember what is on screen.</p>
          </div>
          <button className="icon-btn" onClick={() => v.setHelpOpen(false)} aria-label="Close help">
            <Icon name="x" />
          </button>
        </header>
        <div className="sheet-grid">
          {HELP_GROUPS.map((g) => (
            <section key={g.title} className="help-group">
              <h3>{g.title}</h3>
              <p className="help-note">{g.note}</p>
              <ul>
                {g.en.map((t) => (
                  <li key={t}>
                    <button className="help-say" onClick={() => say(t)}>
                      “{t}”
                    </button>
                  </li>
                ))}
                {g.hi.map((t) => (
                  <li key={t}>
                    <button className="help-say hi" onClick={() => say(t)}>
                      “{t}” <span className="lang">Hinglish</span>
                    </button>
                  </li>
                ))}
              </ul>
            </section>
          ))}
          <section className="help-group">
            <h3>Popular</h3>
            <p className="help-note">Good first things to try.</p>
            <ul>
              {EXAMPLES.map((t) => (
                <li key={t}>
                  <button className="help-say" onClick={() => say(t)}>
                    “{t}”
                  </button>
                </li>
              ))}
            </ul>
          </section>
        </div>
        <section className="help-setup" aria-labelledby="help-setup-title">
          <h3 id="help-setup-title">Setup</h3>
          <dl>
            <div>
              <dt>Wispr Flow</dt>
              <dd>Ready. Click the bar and speak.</dd>
            </div>
            <div>
              <dt>Browser mic</dt>
              <dd>{micSupported ? (v.mic.listening ? 'Listening now.' : 'Available. Use the mic button in the bar.') : 'Not supported in this browser.'}</dd>
            </div>
            <div>
              <dt>Always listening</dt>
              <dd>
                {!ambientSupported
                  ? 'Not supported in this browser.'
                  : v.listening
                    ? 'On. Questions run on their own; start with “Brik” for anything that changes data.'
                    : 'Off. When on, questions run on their own; start with “Brik” for anything that changes data.'}
              </dd>
            </div>
            <div>
              <dt>AI fallback</dt>
              <dd>{v.aiOn ? 'On. Sentences the rules miss are rewritten and tried again.' : 'Off. No API key is set.'}</dd>
            </div>
            <div>
              <dt>Shortcuts</dt>
              <dd>
                <kbd>/</kbd> or <kbd>⌘K</kbd> focuses the bar. <kbd>Esc</kbd> closes panels.
              </dd>
            </div>
          </dl>
        </section>
      </div>
    </div>
  );
}
