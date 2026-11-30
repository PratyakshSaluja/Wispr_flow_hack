import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { useVoice } from '../../ui/voice';
import { Icon, type IconName } from './icons';

type Side = 'l' | 'r';
type Chip = 'brand' | 'ink';

interface Module {
  n: string;
  title: string;
  body: string;
  /** Sentence a person can say. */
  say: string;
  to: string;
  linkLabel: string;
  /** Run the sentence on click (false = static quote, e.g. the wake-word example). */
  runnable: boolean;
  note?: string;
  side: Side;
  chip: Chip;
  icon: IconName;
}

const MODULES: Module[] = [
  {
    n: '01',
    title: 'Orders',
    body: 'Find any set of orders by saying who, where and how much. Filters apply on screen as you speak, and follow-ups narrow them down.',
    say: 'COD orders above 2000 in Jaipur',
    to: '/orders',
    linkLabel: 'Open Orders',
    runnable: true,
    side: 'l',
    chip: 'brand',
    icon: 'bag',
  },
  {
    n: '02',
    title: 'Deliveries',
    body: 'Every parcel that failed, stalled or is coming back, in one list. Ask for the slice you care about instead of opening a courier panel.',
    say: 'show failed deliveries from the last 7 days',
    to: '/deliveries',
    linkLabel: 'Open Deliveries',
    runnable: true,
    side: 'r',
    chip: 'ink',
    icon: 'truck',
  },
  {
    n: '03',
    title: 'Inventory',
    body: 'Hear about a bestseller running low while you can still do something about it, not after the sale is gone.',
    say: 'what is running low',
    to: '/inventory',
    linkLabel: 'Open Inventory',
    runnable: true,
    side: 'l',
    chip: 'brand',
    icon: 'box',
  },
  {
    n: '04',
    title: 'WhatsApp campaigns',
    body: 'Describe an audience and an offer in one sentence. Brik drafts the campaign and shows who is in it. In this demo nothing is ever sent.',
    say: 'send 10% off to everyone who bought a rug last month',
    to: '/campaigns',
    linkLabel: 'Open Campaigns',
    runnable: true,
    note: 'drafted, never sent',
    side: 'r',
    chip: 'ink',
    icon: 'chat',
  },
  {
    n: '05',
    title: 'Journeys',
    body: 'Turn a rule you would otherwise remember into one that runs itself: when something happens, do the next thing.',
    say: 'when a COD delivery fails twice, WhatsApp the customer',
    to: '/journeys',
    linkLabel: 'Open Journeys',
    runnable: true,
    side: 'l',
    chip: 'brand',
    icon: 'spark',
  },
  {
    n: '06',
    title: 'Daily report',
    body: 'Your numbers, read out the way a colleague would: orders, revenue, what shipped and what is stuck.',
    say: 'how did we do today',
    to: '/report',
    linkLabel: 'Open the report',
    runnable: true,
    side: 'r',
    chip: 'ink',
    icon: 'report',
  },
  {
    n: '07',
    title: 'Always listening',
    body: 'Switch it on and Brik listens to the room. Questions get answered on their own. Anything that changes data waits for the wake word “Brik”, so a chat across the desk never edits an order.',
    say: 'Brik, mark these for reattempt',
    to: '/app',
    linkLabel: 'Try it in the app',
    runnable: false,
    note: 'changes need the wake word',
    side: 'l',
    chip: 'brand',
    icon: 'ear',
  },
];

interface Anchor {
  x: number;
  y: number;
}

export function ModulesSection() {
  const voice = useVoice();
  const sectionRef = useRef<HTMLElement>(null);
  const flowRef = useRef<HTMLDivElement>(null);
  const drawRef = useRef<SVGPathElement>(null);
  const tipRef = useRef<SVGCircleElement>(null);
  const dotRefs = useRef<Array<SVGCircleElement | null>>([]);
  const tileRefs = useRef<Array<HTMLDivElement | null>>([]);
  const rowRefs = useRef<Array<HTMLDivElement | null>>([]);

  const [pathD, setPathD] = useState('');
  const [box, setBox] = useState({ w: 1120, h: 2100 });
  const [anchors, setAnchors] = useState<Anchor[]>([]);
  const anchorLensRef = useRef<number[]>([]);

  // Measure tile positions and build the weaving spine in container-pixel space.
  useLayoutEffect(() => {
    const flow = flowRef.current;
    if (!flow) return;

    const measure = () => {
      const flowRect = flow.getBoundingClientRect();
      const w = flowRect.width;
      const h = flowRect.height;
      // Keep the spine in a narrow central lane (weaving toward whichever side the
      // tile is on) so it never crosses into the flanking text blocks.
      const center = w / 2;
      const off = Math.min(85, w * 0.08);
      const pts: Anchor[] = [];
      MODULES.forEach((m, i) => {
        const tile = tileRefs.current[i];
        if (!tile) return;
        const r = tile.getBoundingClientRect();
        const y = r.top - flowRect.top + r.height / 2;
        const x = center + (m.side === 'l' ? -off : off);
        pts.push({ x, y });
      });
      if (pts.length < 2) return;

      const first = pts[0]!;
      const last = pts[pts.length - 1]!;
      const nodes: Anchor[] = [{ x: first.x, y: 0 }, ...pts, { x: last.x, y: h }];
      let d = `M ${nodes[0]!.x} ${nodes[0]!.y}`;
      for (let i = 1; i < nodes.length; i++) {
        const prev = nodes[i - 1]!;
        const cur = nodes[i]!;
        const dy = (cur.y - prev.y) * 0.5;
        d += ` C ${prev.x} ${prev.y + dy} ${cur.x} ${cur.y - dy} ${cur.x} ${cur.y}`;
      }
      setBox({ w, h });
      setAnchors(pts);
      setPathD(d);
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(flow);
    // Observe every TILE too, not just the flow: a late webfont can reflow a
    // tile (moving its center — the spine's anchor) without changing the
    // flow's own box, and the flow-only observer never fires. That is the
    // "dots detached from the line" state the founder screenshotted
    // (2026-08-09) — the path and dots stay mutually consistent but both sit
    // where the tiles USED to be.
    for (const tile of tileRefs.current) if (tile) ro.observe(tile);
    // Belt for the same brace: re-measure once all fonts are actually in.
    document.fonts?.ready.then(measure).catch(() => undefined);
    window.addEventListener('load', measure);
    return () => {
      ro.disconnect();
      window.removeEventListener('load', measure);
    };
  }, []);

  // Once the path exists, measure its length + each anchor's length, then drive
  // the draw/dot on scroll.
  useEffect(() => {
    const draw = drawRef.current;
    const section = sectionRef.current;
    const flow = flowRef.current;
    const tip = tipRef.current;
    if (!draw || !section || !flow || !tip || !pathD) return;

    const len = draw.getTotalLength();
    draw.style.strokeDasharray = String(len);

    // Map each module anchor to its length along the spine.
    const N = 260;
    const samples: Array<{ l: number; x: number; y: number }> = [];
    for (let i = 0; i <= N; i++) {
      const l = (len * i) / N;
      const pt = draw.getPointAtLength(l);
      samples.push({ l, x: pt.x, y: pt.y });
    }
    anchorLensRef.current = anchors.map((a) => {
      let best = 0;
      let bestD = Infinity;
      for (const s of samples) {
        const dd = (s.x - a.x) ** 2 + (s.y - a.y) ** 2;
        if (dd < bestD) {
          bestD = dd;
          best = s.l;
        }
      }
      return best;
    });

    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    let raf = 0;
    const render = () => {
      raf = 0;
      const vh = window.innerHeight;
      const fr = flow.getBoundingClientRect();
      const p = reduce
        ? 1
        : Math.min(1, Math.max(0, (vh * 0.62 - fr.top) / (fr.height - vh * 0.28)));

      draw.style.strokeDashoffset = String(len * (1 - p));
      const drawn = len * p;
      const tp = draw.getPointAtLength(Math.max(0.001, drawn));
      tip.setAttribute('cx', String(tp.x));
      tip.setAttribute('cy', String(tp.y));
      tip.style.opacity = p > 0.004 && p < 0.996 ? '1' : '0';

      anchorLensRef.current.forEach((al, i) => {
        const dot = dotRefs.current[i];
        if (dot) dot.classList.toggle('is-on', drawn >= al - 4);
      });
    };

    const onScroll = () => {
      if (!raf) raf = requestAnimationFrame(render);
    };
    window.addEventListener('scroll', onScroll, { passive: true });
    window.addEventListener('resize', onScroll);
    render();
    return () => {
      window.removeEventListener('scroll', onScroll);
      window.removeEventListener('resize', onScroll);
      if (raf) cancelAnimationFrame(raf);
    };
  }, [pathD, anchors]);

  // Reveal each module row as it enters the viewport.
  useEffect(() => {
    const rows = rowRefs.current.filter((r): r is HTMLDivElement => r !== null);
    const reduce = window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    if (reduce) {
      rows.forEach((r) => r.classList.add('is-in'));
      return;
    }
    const io = new IntersectionObserver(
      (entries) => {
        for (const e of entries) {
          if (e.isIntersecting) {
            e.target.classList.add('is-in');
            io.unobserve(e.target);
          }
        }
      },
      { threshold: 0.28, rootMargin: '0px 0px -10% 0px' },
    );
    rows.forEach((r) => io.observe(r));
    return () => io.disconnect();
  }, []);

  return (
    <section className="lp-modules" id="modules" ref={sectionRef} aria-label="What you can say to Brik">
      <div className="lp-modules__head">
        <p className="lp-eyebrow">
          <span className="lp-eyebrow__n">01</span> · What you can say
        </p>
        <h2>Seven things to say. Each one opens the real&nbsp;screen.</h2>
        <p className="lp-modules__lead">
          Every module here works in the demo. Say the example out loud, type it, or press it, and Brik takes you to
          the screen with the filters already applied.
        </p>
      </div>

      <div className="lp-modules__flow" ref={flowRef}>
        <svg
          className="lp-spine"
          viewBox={`0 0 ${box.w} ${box.h}`}
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <path className="lp-spine__track" d={pathD} vectorEffect="non-scaling-stroke" />
          <path className="lp-spine__draw" ref={drawRef} d={pathD} vectorEffect="non-scaling-stroke" />
          {anchors.map((a, i) => (
            <circle
              key={i}
              className="lp-spine__node"
              ref={(el) => {
                dotRefs.current[i] = el;
              }}
              cx={a.x}
              cy={a.y}
              r="7"
              vectorEffect="non-scaling-stroke"
            />
          ))}
          <circle className="lp-spine__tip" ref={tipRef} r="7.5" cx="0" cy="0" />
        </svg>

        {MODULES.map((m, i) => (
          <div
            key={m.n}
            className={`lp-module lp-module--${m.side}`}
            ref={(el) => {
              rowRefs.current[i] = el;
            }}
          >
            <div
              className="lp-module__tile"
              ref={(el) => {
                tileRefs.current[i] = el;
              }}
            >
              <span className="lp-module__bignum" aria-hidden="true">
                {m.n}
              </span>
              <span className={`lp-module__chip lp-module__chip--${m.chip}`}>
                <Icon name={m.icon} size={24} />
              </span>
              <span className="lp-module__tiletitle">{m.title}</span>
            </div>

            <div className="lp-module__text">
              <h3>{m.title}</h3>
              <p>{m.body}</p>
              {m.runnable ? (
                <button
                  type="button"
                  className="lp-say"
                  onClick={() => void voice.run(m.say, 'chip')}
                  aria-label={`Run: ${m.say}`}
                >
                  <Icon name="mic" size={15} />
                  <span>&ldquo;{m.say}&rdquo;</span>
                </button>
              ) : (
                <p className="lp-say lp-say--static">
                  <Icon name="mic" size={15} />
                  <span>&ldquo;{m.say}&rdquo;</span>
                </p>
              )}
              {m.note ? <p className="lp-module__tag">→ {m.note}</p> : null}
              <Link className="lp-module__link" to={m.to}>
                {m.linkLabel} →
              </Link>
            </div>
          </div>
        ))}
      </div>
    </section>
  );
}
