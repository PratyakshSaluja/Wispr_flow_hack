import { useEffect, useRef, useState } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { RECIPES } from '../journeys/build';
import { minuteWords, preview, stepWords, journeySummary, type Journey, type JourneyStep } from '../journeys/model';
import { deleteJourney, saveJourney, useJourneys } from '../journeys/store';
import { PAGE_PATH } from '../query';
import { PageHead } from '../ui/bits';
import { Bubble } from '../ui/Bubble';
import { plural } from '../ui/format';
import { Icon } from '../ui/icons';
import { useToast } from '../ui/Toast';
import { useVoice } from '../ui/voice';
import { VoiceBar } from '../ui/VoiceBar';

const STATUS: Record<Journey['status'], { label: string; cls: string }> = {
  draft: { label: 'Draft', cls: 'jst-draft' },
  live: { label: 'Live', cls: 'jst-live' },
  paused: { label: 'Paused', cls: 'jst-paused' },
};
const NO_REPLY: Record<Extract<JourneyStep, { kind: 'reply' }>['ifNoReply'], string> = {
  call_list: 'Add them to the call list',
  reattempt: 'Book a reattempt',
  notify_team: 'Tell the team',
  send_again: 'Send the message again',
  end: 'End the journey',
};
const journeyUrl = (id?: string) => (id ? `${PAGE_PATH.journeys}?j=${encodeURIComponent(id)}` : PAGE_PATH.journeys);

function StatusPill({ status }: { status: Journey['status'] }) {
  const s = STATUS[status];
  return (
    <span className={`st ${s.cls}`}>
      <i aria-hidden="true" />
      {s.label}
    </span>
  );
}

function Step({ step, pulse }: { step: JourneyStep; pulse: boolean }) {
  const w = stepWords(step);
  return (
    <li className={`jstep jstep-${step.kind}${pulse ? ' is-pulse' : ''}`}>
      <p className="jstep-title">{w.title}</p>
      {step.kind === 'send' ? (
        <Bubble text={step.message} />
      ) : step.kind === 'reply' ? (
        <>
          <p className="jstep-detail">Waits up to {minuteWords(step.waitMinutes)} for an answer.</p>
          <p className="jstep-detail">
            If they reply: <span className="jstep-then">{step.ifReply.charAt(0).toUpperCase() + step.ifReply.slice(1)}</span>
          </p>
          <p className="jstep-detail">
            If no reply in {minuteWords(step.waitMinutes)}: <span className="jstep-then">{NO_REPLY[step.ifNoReply]}</span>
          </p>
        </>
      ) : (
        <p className="jstep-detail">{w.detail}</p>
      )}
    </li>
  );
}

function JourneyList() {
  const v = useVoice();
  const all = useJourneys();
  const navigate = useNavigate();
  const location = useLocation();
  const only = new URLSearchParams(location.search).get('status');
  const journeys = only === 'live' || only === 'draft' || only === 'paused' ? all.filter((j) => j.status === only) : all;
  return (
    <>
      <PageHead title="Journeys" sub="WhatsApp automations you describe in a sentence. Demo: nothing is sent." />

      <section className="card table-card" aria-labelledby="saved-title">
        {only ? (
          <h2 id="saved-title" className="card-title card-title-pad">
            {only === 'live' ? 'Live journeys' : only === 'draft' ? 'Draft journeys' : 'Paused journeys'}
            <Link to={journeyUrl()} className="link card-note">
              Show all
            </Link>
          </h2>
        ) : (
          <h2 id="saved-title" className="sr-only">
            Your journeys
          </h2>
        )}
        {journeys.length === 0 ? (
          <p className="empty-title jlist-empty">{only ? `No ${only} journeys.` : 'No journeys yet.'}</p>
        ) : (
          <ul className="jlist">
            {journeys.map((j) => (
              <li key={j.id}>
                <button className="jrow" onClick={() => navigate(journeyUrl(j.id))}>
                  <span className="jrow-main">
                    <span className="jrow-name">{j.name}</span>
                    <span className="jrow-sum">{journeySummary(j)}</span>
                  </span>
                  <StatusPill status={j.status} />
                </button>
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className="start" aria-labelledby="start-title">
        <h2 id="start-title" className="start-title">
          Start a journey
        </h2>
        <ul className="start-lines">
          {RECIPES.slice(0, 4).map((r) => (
            <li key={r.id}>
              <button className="start-line" onClick={() => void v.run(r.say, 'chip')}>
                {r.say}
              </button>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

function JourneyDetail({ journey }: { journey: Journey }) {
  const v = useVoice();
  const navigate = useNavigate();
  const toast = useToast();
  const [confirm, setConfirm] = useState(false);
  const [pulse, setPulse] = useState<{ ids: Set<string>; n: number }>({ ids: new Set(), n: 0 });
  const prev = useRef(journey);

  // An edit (by voice or a button) pulses the steps that changed, once.
  useEffect(() => {
    const before = prev.current;
    prev.current = journey;
    if (before.id !== journey.id || before === journey) return;
    // Compare by content, not id: an inserted step renumbers the ids of the ones after it.
    const body = (s: JourneyStep) => JSON.stringify({ ...s, id: '' });
    const old = new Set(before.steps.map(body));
    const changed = new Set(journey.steps.filter((s) => !old.has(body(s))).map((s) => s.id));
    if (changed.size) setPulse((p) => ({ ids: changed, n: p.n + 1 }));
  }, [journey]);

  useEffect(() => setConfirm(false), [journey.id]);

  const setStatus = (status: Journey['status']) => {
    saveJourney({ ...journey, status });
    toast(status === 'live' ? 'Journey is live' : 'Journey paused');
  };
  const remove = () => {
    deleteJourney(journey.id);
    toast('Journey deleted');
    navigate(journeyUrl());
  };

  const p = preview(journey);
  const trigger = journey.steps.find((s) => s.kind === 'trigger');
  const span = trigger?.kind === 'trigger' && trigger.event === 'stuck' ? 'stuck right now' : 'in the last 7 days';
  const created = v.journeyChange?.id === journey.id && v.journeyChange.change === 'created';

  return (
    <>
      <div className="jhead">
        <Link to={journeyUrl()} className="jback">
          <Icon name="chevL" size={16} /> Back to journeys
        </Link>
        <div className="jhead-row">
          <div className="jhead-title">
            <h1>{journey.name}</h1>
            <StatusPill status={journey.status} />
          </div>
          <div className="jhead-actions">
            {confirm ? (
              <span className="confirm" role="group" aria-label="Confirm delete">
                Delete this journey?
                <button className="btn btn-danger btn-sm" onClick={remove}>
                  Delete
                </button>
                <button className="btn btn-ghost btn-sm" onClick={() => setConfirm(false)}>
                  Keep
                </button>
              </span>
            ) : (
              <button className="btn btn-ghost" onClick={() => setConfirm(true)}>
                Delete
              </button>
            )}
            {journey.status === 'live' ? (
              <button className="btn btn-primary" onClick={() => setStatus('paused')}>
                Pause
              </button>
            ) : (
              <button className="btn btn-primary" onClick={() => setStatus('live')}>
                Turn on
              </button>
            )}
          </div>
        </div>
        <p className="jsaid">
          You said: <q>{journey.said}</q>
        </p>
      </div>

      <div className="jgrid">
        <section aria-label="Steps" className="card">
          <ol className={`jflow${created ? ' is-new' : ''}`} key={`${journey.id}-${created ? v.journeyChange?.n : 0}`}>
            {journey.steps.map((s) => (
              <Step key={`${s.id}-${pulse.ids.has(s.id) ? pulse.n : 0}`} step={s} pulse={pulse.ids.has(s.id)} />
            ))}
          </ol>
        </section>

        <aside className="card jpreview" aria-labelledby="who-title">
          <h2 id="who-title" className="card-title">
            Who would get this
          </h2>
          {p.matched === 0 ? (
            <p className="muted">No customers matched {span}.</p>
          ) : (
            <>
              <p className="jpreview-n">
                <b>{plural(p.matched, 'customer')}</b> {span}
              </p>
              <div className="jpreview-list">
                {p.sample.map((x) => (
                  <Bubble key={x.order.id} who={x.order.customer} meta={`Order #${x.order.id}, ${x.order.city}`} text={x.message} />
                ))}
              </div>
            </>
          )}
        </aside>
      </div>
    </>
  );
}

export function Journeys() {
  const location = useLocation();
  const journeys = useJourneys();
  const id = new URLSearchParams(location.search).get('j');
  const open = id ? journeys.find((j) => j.id === id) : undefined;
  return (
    <>
      <VoiceBar variant="dock" />
      {id && !open ? (
        <div className="card empty">
          <p className="empty-title">That journey is gone.</p>
          <p className="empty-try">
            <Link to={journeyUrl()} className="link">
              Back to journeys
            </Link>
          </p>
        </div>
      ) : open ? (
        <JourneyDetail journey={open} />
      ) : (
        <JourneyList />
      )}
    </>
  );
}
