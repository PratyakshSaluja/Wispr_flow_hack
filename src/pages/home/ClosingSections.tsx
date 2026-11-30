import { Link } from 'react-router-dom';
import { BrikMark, Wordmark } from '../../ui/Brand';
import { useVoice } from '../../ui/voice';
import { Icon } from './icons';

function Check({ tone = 'brand' }: { tone?: 'brand' | 'green' }) {
  return (
    <svg className={`lp-chk lp-chk--${tone}`} width="16" height="16" viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path d="m5 12.5 4.2 4.2L19 7" stroke="currentColor" strokeWidth="2.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

/** Say-it band: a spoken question, one straight answer, and the line that says what the number counted. */
function AskSection() {
  const voice = useVoice();
  return (
    <section className="lp-askband" id="ask">
      <div className="lp-askband__copy">
        <p className="lp-eyebrow">
          <span className="lp-eyebrow__n">02</span> · Say it, see it
        </p>
        <h2>Ask the way you talk. Get a straight&nbsp;answer.</h2>
        <ul className="lp-list">
          <li>
            <Check tone="green" />
            English, Hinglish or a mix. “kal ke failed deliveries dikhao” works as well as the English version.
          </li>
          <li>
            <Check tone="green" />
            Follow-ups stick. Say “only COD”, then “what about last week”, and the screen narrows with you.
          </li>
          <li>
            <Check tone="green" />
            Every answer says what it counted, so you can read the number out on a call without second-guessing it.
          </li>
        </ul>
      </div>

      <div className="lp-askband__viz">
        <div className="lp-vignette">
          <div className="lp-vignette__glow" aria-hidden="true" />
          <img className="lp-askcard__mascot" src="/mascots/peeking.png" alt="" width={92} height={118} />
          <p className="lp-vignette__q">kal ke failed deliveries dikhao</p>
          <div className="lp-vignette__a">
            <span className="lp-vignette__avatar" aria-hidden="true">
              <BrikMark size={30} />
            </span>
            <div className="lp-vignette__body">
              <p className="lp-vignette__text">
                <strong>Deliveries</strong> opened with yesterday&rsquo;s failed attempts, grouped by courier, COD
                first.
              </p>
              <p className="lp-askcard__trust">Demo data · yesterday (IST) · cancelled orders left out</p>
            </div>
          </div>
          <div className="lp-askcard__chips">
            {['only COD', 'how many are in Jaipur', 'mark them for reattempt'].map((s) => (
              <span key={s}>{s}</span>
            ))}
          </div>
          <button type="button" className="lp-askcard__try" onClick={() => void voice.run('show failed deliveries from the last 7 days', 'chip')}>
            <Icon name="mic" size={15} /> Try one yourself
          </button>
        </div>
      </div>
    </section>
  );
}

/** Always-listening band: the room transcript, with what Brik ignored, answered and acted on. */
function ListeningSection() {
  return (
    <section className="lp-wa" id="listening">
      <div className="lp-wa__chat">
        <div className="lp-chat">
          <div className="lp-chat__head">
            <span className="lp-chat__avatar" aria-hidden="true">
              <Icon name="ear" size={18} />
            </span>
            <span className="lp-chat__meta">
              <strong>Always listening</strong>
              <em>the room, as Brik hears it</em>
            </span>
          </div>
          <div className="lp-chat__body">
            <div className="lp-bubble lp-bubble--in">
              chai aa gayi kya?
              <span className="lp-bubble__time">ignored</span>
            </div>
            <div className="lp-bubble lp-bubble--in">
              show failed deliveries from the last 7 days
              <span className="lp-bubble__time">question</span>
            </div>
            <div className="lp-chat__pill lp-chat__pill--soft">Answered on its own · Deliveries opened</div>
            <div className="lp-bubble lp-bubble--out">
              Brik, mark these for reattempt
              <span className="lp-bubble__time">wake word</span>
            </div>
            <div className="lp-chat__pill">✓ Done · 6 parcels marked for reattempt</div>
          </div>
        </div>
      </div>

      <div className="lp-wa__copy">
        <p className="lp-eyebrow">
          <span className="lp-eyebrow__n">03</span> · Always listening
        </p>
        <h2>It hears the room. It acts only when you say&nbsp;“Brik”.</h2>
        <ul className="lp-list">
          <li>
            <Check tone="green" />
            Questions are answered as soon as you ask them. Nothing is changed by a question.
          </li>
          <li>
            <Check tone="green" />
            Anything that changes data needs the wake word first, so a conversation across the desk never edits an
            order.
          </li>
          <li>
            <Check tone="green" />
            You can see what it ignored, and switch the mic off at any time.
          </li>
        </ul>
      </div>
    </section>
  );
}

function CampaignSection() {
  return (
    <section className="lp-wa" id="wa">
      <div className="lp-wa__copy">
        <p className="lp-eyebrow">
          <span className="lp-eyebrow__n">04</span> · Drafted, never sent
        </p>
        <h2>Say the offer. Check the list. Nothing goes&nbsp;out.</h2>
        <ul className="lp-list">
          <li>
            <Check tone="green" />
            Describe the audience and the offer in one sentence and Brik drafts the WhatsApp campaign.
          </li>
          <li>
            <Check tone="green" />
            You see who is in the audience and what the message says before anything would happen.
          </li>
          <li>
            <Check tone="green" />
            This is a demo: the audience is sample data and no message is ever sent.
          </li>
        </ul>
      </div>

      <div className="lp-wa__chat">
        <div className="lp-chat">
          <div className="lp-chat__head">
            <span className="lp-chat__avatar" aria-hidden="true">
              <Icon name="chat" size={18} />
            </span>
            <span className="lp-chat__meta">
              <strong>Campaign preview</strong>
              <em>demo data · draft</em>
            </span>
          </div>
          <div className="lp-chat__body">
            <div className="lp-bubble lp-bubble--out">
              Hi {'{first_name}'}, thanks for picking up a rug last month. Here is <strong>10% off</strong> your next
              order.
              <span className="lp-bubble__time">draft</span>
            </div>
            <div className="lp-chat__pill">✓ Audience ready · nothing was sent</div>
          </div>
        </div>
      </div>
    </section>
  );
}

function SectionDivider() {
  return (
    <div className="lp-divider" aria-hidden="true">
      <span className="lp-divider__gem" />
    </div>
  );
}

const TRY = ['COD orders above 2000 in Jaipur', 'what is running low', 'how did we do today'];

function TryBand() {
  const voice = useVoice();
  return (
    <section className="lp-ctaband" id="try">
      <div className="lp-ctaband__card">
        <div className="lp-ctaband__copy">
          <p className="lp-eyebrow lp-eyebrow--onDark">
            <span className="lp-eyebrow__n">05</span> · Try it
          </p>
          <h2>Don&rsquo;t click around. Just&nbsp;ask.</h2>
          <p className="lp-ctaband__sub">
            The demo is a full ops desk on sample data. Say something, or press a line on the right, and watch
            the right screen open.
          </p>
          <ul className="lp-ctaband__list lp-ctaband__list--onDark">
            <li>
              <Check /> Orders, deliveries, stock, campaigns, journeys and a daily report
            </li>
            <li>
              <Check /> English and Hinglish, by mic or by typing
            </li>
            <li>
              <Check /> Demo data only. Nothing is sent.
            </li>
          </ul>
        </div>

        <div className="lp-ctaband__panel">
          <p className="lp-ctaband__kicker">Try saying</p>
          <div className="lp-ctaband__says">
            {TRY.map((s) => (
              <button key={s} type="button" className="lp-say" onClick={() => void voice.run(s, 'chip')} aria-label={`Run: ${s}`}>
                <Icon name="mic" size={15} />
                <span>&ldquo;{s}&rdquo;</span>
              </button>
            ))}
          </div>
          <Link className="lp-btn lp-btn--primary lp-btn--block" to="/app">
            Open the demo →
          </Link>
          <p className="lp-ctaband__fineprint">Opens the app with demo data. No sign-in.</p>
        </div>
      </div>
    </section>
  );
}

function SiteFooter() {
  return (
    <footer className="lp-foot">
      <a className="lp-foot__brand" href="#top" aria-label="Brik Voice, back to top">
        <Wordmark size={26} />
      </a>
      <nav className="lp-foot__links" aria-label="Footer">
        <a href="#modules">What you can say</a>
        <a href="#ask">Say it, see it</a>
        <a href="#listening">Always listening</a>
        <a href="#how">What it models</a>
        <Link to="/app">Open the demo</Link>
      </nav>
      <p className="lp-foot__note">Built for India Runs on Voice. Demo data. Nothing is sent.</p>
    </footer>
  );
}

export function ClosingSections() {
  return (
    <>
      <AskSection />
      <ListeningSection />
      <CampaignSection />
      <SectionDivider />
      <TryBand />
      <SiteFooter />
    </>
  );
}
