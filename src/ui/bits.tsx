import { Link, useLocation } from 'react-router-dom';
import { useEffect, useRef, useState, type ReactNode } from 'react';
import { STATUS_LABEL } from '../data';
import { pageFromPath } from '../query';
import type { Page, Status, Tag } from '../types';
import { useVoice } from './voice';

export function StatusPill({ status }: { status: Status }) {
  return (
    <span className={`st st-${status}`}>
      <i aria-hidden="true" />
      {STATUS_LABEL[status]}
    </span>
  );
}

export function TagPill({ tag }: { tag: Tag }) {
  return <span className={`tagpill tag-${tag}`}>{tag === 'reattempt' ? 'Reattempt' : 'Call'}</span>;
}

/** A clickable sentence: runs through the same voice turn as speech. */
export function SayChip({ text, i = 0 }: { text: string; i?: number }) {
  const v = useVoice();
  return (
    <button className="say-chip" style={{ ['--i' as string]: i }} onClick={() => void v.run(text, 'chip')}>
      {text}
    </button>
  );
}

export function Empty({ title, says, children }: { title: string; says: string[]; children?: ReactNode }) {
  return (
    <div className="empty">
      <Mascot pose="napping" size={96} className="empty-mascot" />
      <p className="empty-title">{title}</p>
      {children}
      <p className="empty-try">Try saying</p>
      <div className="empty-chips">
        {says.map((s, i) => (
          <SayChip key={s} text={s} i={i} />
        ))}
      </div>
    </div>
  );
}

export type Pose =
  | 'hero' | 'catch' | 'shipping' | 'inventory' | 'reports' | 'swagger' | 'journeys' | 'happy'
  | 'excited' | 'focused' | 'thinking' | 'helpful' | 'napping' | 'support' | 'peeking';

const PAGE_POSE: Record<Page, Pose> = {
  overview: 'hero',
  orders: 'happy',
  deliveries: 'shipping',
  inventory: 'inventory',
  returns: 'catch',
  campaigns: 'swagger',
  journeys: 'journeys',
  cart: 'helpful',
  report: 'reports',
};

/** The Brik mascot. Decorative: the words next to it always say the same thing. */
export function Mascot({ pose, size = 64, className = '' }: { pose: Pose; size?: number; className?: string }) {
  return <img className={`mascot ${className}`} src={`/mascots/${pose}.png`} alt="" height={size} draggable={false} />;
}

/**
 * The mascot in a page title. It shows the page's own pose, and reacts to the voice bar:
 * leans in while the mic is on, cheers when a request worked, scratches its head when it did not.
 */
function PageMascot() {
  const v = useVoice();
  const page = pageFromPath(useLocation().pathname);
  const last = v.turns[v.turns.length - 1];
  const [flash, setFlash] = useState<Pose | null>(null);
  const seen = useRef(last?.id);
  useEffect(() => {
    if (!last || last.id === seen.current) return;
    seen.current = last.id;
    setFlash(last.ok ? 'excited' : 'thinking');
    const t = window.setTimeout(() => setFlash(null), 2200);
    return () => window.clearTimeout(t);
  }, [last]);
  const pose: Pose = v.mic.listening || v.busy ? 'focused' : flash ?? PAGE_POSE[page];
  return <Mascot key={pose} pose={pose} size={60} className="page-mascot" />;
}

export function PageHead({ title, sub, children }: { title: string; sub?: ReactNode; children?: ReactNode }) {
  return (
    <header className="page-head">
      <div className="page-head-main">
        <PageMascot />
        <div>
          <h1>{title}</h1>
          {sub && <p className="page-sub">{sub}</p>}
        </div>
      </div>
      {children && <div className="page-actions">{children}</div>}
    </header>
  );
}

export interface Stat {
  label: string;
  value: string;
  /** One short qualifier under the number, e.g. "37 of 437 delivered". Leave out when the label says enough. */
  note?: ReactNode;
  /** Only for a number someone has to act on. Most stats have no tone. */
  tone?: 'bad' | 'warn';
  /** Where a click goes. The whole cell becomes the link. */
  to?: string;
  /** Marks the stat the current view is about. */
  current?: boolean;
}

/** The one way this app shows headline numbers: a single quiet band, not a row of cards. */
export function StatStrip({ stats, label }: { stats: Stat[]; label: string }) {
  return (
    <section className="stat-strip" aria-label={label} style={{ ['--stat-n' as string]: stats.length }}>
      {stats.map((s) => {
        const body = (
          <>
            <span className="stat-label">{s.label}</span>
            <span className={`stat-value${s.tone ? ` is-${s.tone}` : ''}`}>{s.value}</span>
            {s.note && <span className="stat-note">{s.note}</span>}
          </>
        );
        const cls = `stat${s.current ? ' is-current' : ''}`;
        return s.to ? (
          <Link key={s.label} className={cls} to={s.to} aria-current={s.current ? 'true' : undefined}>
            {body}
          </Link>
        ) : (
          <div key={s.label} className={cls}>
            {body}
          </div>
        );
      })}
    </section>
  );
}
