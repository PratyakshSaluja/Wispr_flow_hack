import { Link } from 'react-router-dom';
import { BrikMark, Wordmark } from '../ui/Brand';
import { VoiceBar } from '../ui/VoiceBar';
import { useVoice } from '../ui/voice';
import { setTheme, useTheme } from '../ui/theme';
import { StackSection } from './home/StackSection';
import { ModulesSection } from './home/ModulesSection';
import { ClosingSections } from './home/ClosingSections';
import './home.css';

export function Home() {
  const voice = useVoice();
  const theme = useTheme();
  const dark = theme === 'dark';

  return (
    <div className="lp" id="top">
      <header className="lp-nav">
        <a className="lp-brand" href="#top" aria-label="Brik Voice, back to top">
          <Wordmark size={28} />
        </a>
        <nav className="lp-nav__links" aria-label="Sections">
          <a href="#modules">What you can say</a>
          <a href="#ask">Say it, see it</a>
          <a href="#listening">Always listening</a>
          <a href="#how">What it models</a>
        </nav>
        <div className="lp-nav__end">
          <button
            type="button"
            className="lp-theme"
            onClick={() => setTheme(dark ? 'light' : 'dark')}
            aria-label={dark ? 'Switch to light mode' : 'Switch to dark mode'}
            title={dark ? 'Light mode' : 'Dark mode'}
          >
            {dark ? (
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" aria-hidden="true">
                <circle cx="12" cy="12" r="4" />
                <path d="M12 2.5v2.2M12 19.3v2.2M2.5 12h2.2M19.3 12h2.2M5.3 5.3l1.6 1.6M17.1 17.1l1.6 1.6M5.3 18.7l1.6-1.6M17.1 6.9l1.6-1.6" />
              </svg>
            ) : (
              <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="M20.5 14.2A8.5 8.5 0 0 1 9.8 3.5 8.5 8.5 0 1 0 20.5 14.2z" />
              </svg>
            )}
          </button>
          <Link className="lp-btn lp-btn--primary lp-btn--sm" to="/app">
            Open the demo
          </Link>
        </div>
      </header>

      <section className="lp-hero">
        <div className="lp-hero__grid" aria-hidden="true" />
        <div className="lp-hero__glints" aria-hidden="true" />
        <div className="lp-hero__inner">
          <div className="lp-hero__mark" aria-hidden="true">
            <BrikMark size={88} />
          </div>
          <h1>
            Don&rsquo;t click around.
            <br />
            Just{' '}
            <span className="lp-hero__hl">
              ask
              <svg className="lp-hero__swoosh" viewBox="0 0 320 24" preserveAspectRatio="none" aria-hidden="true">
                <path d="M4 16 C 70 6, 150 6, 220 12 S 300 20, 316 10" fill="none" stroke="currentColor" strokeWidth="4" strokeLinecap="round" />
              </svg>
            </span>
            .
          </h1>
          <p className="lp-hero__sub">
            Brik is the ops desk for small Indian online brands: orders, deliveries, stock, WhatsApp campaigns. Here
            you run it by talking, in English or Hinglish.
          </p>

          <div className="lp-hero__bar">
            <VoiceBar variant="hero" />
          </div>

          <div className="lp-hero__cta">
            <Link className="lp-btn lp-btn--primary" to="/app">
              Open the demo →
            </Link>
            <button type="button" className="lp-btn lp-btn--ghost" onClick={() => voice.setHelpOpen(true)}>
              What can I say?
            </button>
          </div>
        </div>
      </section>

      <StackSection />
      <ModulesSection />
      <ClosingSections />
    </div>
  );
}
