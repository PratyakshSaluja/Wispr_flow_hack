import { useEffect, useMemo, useState } from 'react';
import { NavLink, useLocation } from 'react-router-dom';
import { useBroadcasts } from '../broadcasts/store';
import { COURIERS } from '../data';
import { useJourneys } from '../journeys/store';
import { inventoryRows, listUrl, PAGE_PATH, pageFromPath, readFilters, rowsFor, writeFilters } from '../query';
import { useTags } from '../store';
import type { Filters, Page } from '../types';
import { BrikMark, Wordmark } from './Brand';
import { Icon, type IconName } from './icons';
import { readPref, setTheme, useTheme, writePref } from './theme';
import { useVoice } from './voice';

interface Sub {
  label: string;
  to: string;
  /** Is this sub-row the screen you are on? */
  on(pathname: string, params: URLSearchParams): boolean;
}
interface Item {
  page: Page;
  label: string;
  short: string;
  icon: IconName;
}

const SECTIONS: { label: string; items: Item[] }[] = [
  {
    label: 'Operations',
    items: [
      { page: 'overview', label: 'Overview', short: 'Home', icon: 'home' },
      { page: 'orders', label: 'Orders', short: 'Orders', icon: 'orders' },
      { page: 'deliveries', label: 'Deliveries', short: 'Parcels', icon: 'truck' },
      { page: 'inventory', label: 'Inventory', short: 'Stock', icon: 'box' },
      { page: 'returns', label: 'Returns', short: 'Returns', icon: 'returns' },
    ],
  },
  {
    label: 'Growth',
    items: [
      { page: 'campaigns', label: 'Campaigns', short: 'Promos', icon: 'megaphone' },
      { page: 'journeys', label: 'Journeys', short: 'Journeys', icon: 'chat' },
      { page: 'cart', label: 'Cart', short: 'Cart', icon: 'cart' },
    ],
  },
  { label: 'Reports', items: [{ page: 'report', label: 'Daily report', short: 'Report', icon: 'report' }] },
];

/** A list sub-row is active when the URL's filters are exactly its filters. */
function listSub(page: 'orders' | 'deliveries', label: string, f: Filters): Sub {
  const want = writeFilters(f);
  return { label, to: listUrl(page, f), on: (path, p) => path === PAGE_PATH[page] && writeFilters(readFilters(p)) === want };
}

const SUBS: Partial<Record<Page, Sub[]>> = {
  orders: [
    listSub('orders', 'Not shipped', { status: ['pending'] }),
    listSub('orders', 'COD', { pay: 'cod' }),
    listSub('orders', 'Amazon', { channel: 'amazon' }),
    listSub('orders', 'High value', { min: 3000 }),
  ],
  deliveries: [
    listSub('deliveries', 'Failed deliveries', { status: ['ndr'] }),
    listSub('deliveries', 'Out for delivery', { status: ['out_for_delivery'] }),
    listSub('deliveries', 'Stuck', { stuck: true }),
    listSub('deliveries', 'Returning (RTO)', { status: ['rto', 'rto_delivered'] }),
  ],
  inventory: [{ label: 'Running low', to: `${PAGE_PATH.inventory}?low=1`, on: (path, p) => path === PAGE_PATH.inventory && p.get('low') === '1' }],
  campaigns: [
    { label: 'WhatsApp campaigns', to: PAGE_PATH.campaigns, on: (path, p) => path === PAGE_PATH.campaigns && !p.has('sort') && p.get('view') !== 'ads' && (!p.has('channel') || p.get('channel') === 'whatsapp') },
    { label: 'Ads performance', to: `${PAGE_PATH.campaigns}?view=ads`, on: (path, p) => path === PAGE_PATH.campaigns && !p.has('c') && (p.has('sort') || p.get('view') === 'ads' || (p.has('channel') && p.get('channel') !== 'whatsapp')) },
  ],
  journeys: [
    { label: 'Live', to: `${PAGE_PATH.journeys}?status=live`, on: (path, p) => path === PAGE_PATH.journeys && p.get('status') === 'live' },
    { label: 'Drafts', to: `${PAGE_PATH.journeys}?status=draft`, on: (path, p) => path === PAGE_PATH.journeys && p.get('status') === 'draft' },
  ],
};

const RAIL_KEY = 'brik-rail-collapsed';

/** Counts beside nav items. `act` marks the ones waiting on the seller; the rest are plain. */
function useCounts(): Partial<Record<Page, { n: number; act?: boolean; title: string }>> {
  const tags = useTags();
  const journeys = useJourneys();
  const broadcasts = useBroadcasts();
  return useMemo(() => {
    const ndr = rowsFor('deliveries', { status: ['ndr'] }, tags).length;
    const pending = rowsFor('orders', { status: ['pending'] }, tags).length;
    const low = inventoryRows().filter((r) => r.low).length;
    const open = broadcasts.filter((b) => b.status !== 'sent').length;
    const live = journeys.filter((j) => j.status === 'live').length;
    return {
      orders: { n: pending, title: `${pending} not shipped` },
      deliveries: { n: ndr, act: true, title: `${ndr} failed deliveries waiting` },
      inventory: { n: low, act: true, title: `${low} products running low` },
      campaigns: { n: open, title: `${open} drafts or scheduled` },
      journeys: { n: live, title: `${live} live` },
    };
  }, [tags, journeys, broadcasts]);
}

function LiveBadge() {
  const v = useVoice();
  if (!v.listening) return null;
  return (
    <button className="live-badge" onClick={v.ambient.stop} title="The mic is on. Click to stop always listening.">
      <i aria-hidden="true" /> <span className="live-badge-txt">Listening</span>
      <span className="live-badge-off"> · turn off</span>
    </button>
  );
}

function Controls() {
  const v = useVoice();
  const theme = useTheme();
  const speak = v.muted ? 'Replies muted' : v.speakOn ? 'Speaking all replies' : 'Speaking voice replies';
  return (
    <>
      <button className="rail-btn" onClick={() => v.setHelpOpen(true)} title="What can I say?">
        <span className="rail-ico">
          <Icon name="help" size={17} />
        </span>
        <span className="rail-label">What can I say?</span>
      </button>
      <button
        className="rail-btn"
        onClick={() => (v.muted ? v.setMuted(false) : v.setSpeakOn(!v.speakOn))}
        aria-pressed={v.speakOn && !v.muted}
        title={v.muted ? 'Replies are muted. Click to unmute.' : v.speakOn ? 'Every reply is spoken' : 'Only replies to voice are spoken'}
      >
        <span className="rail-ico">
          <Icon name={v.muted ? 'speakerOff' : 'speaker'} size={17} />
        </span>
        <span className="rail-label">{speak}</span>
      </button>
      <button className="rail-btn" onClick={() => setTheme(theme === 'dark' ? 'light' : 'dark')} aria-pressed={theme === 'dark'} title={theme === 'dark' ? 'Light mode' : 'Dark mode'}>
        <span className="rail-ico">
          <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={17} />
        </span>
        <span className="rail-label">{theme === 'dark' ? 'Light mode' : 'Dark mode'}</span>
      </button>
    </>
  );
}

export function Rail() {
  const location = useLocation();
  const params = new URLSearchParams(location.search);
  const current = pageFromPath(location.pathname);
  const tags = useTags();
  const counts = useCounts();
  const [collapsed, setCollapsed] = useState(() => readPref(RAIL_KEY, false));
  useEffect(() => {
    document.documentElement.dataset.rail = collapsed ? 'collapsed' : 'open';
    writePref(RAIL_KEY, collapsed);
  }, [collapsed]);

  let reattempt = 0;
  let call = 0;
  tags.forEach((t) => (t === 'reattempt' ? reattempt++ : call++));

  return (
    <>
      <aside className="rail" aria-label="Main">
        <div className="rail-top">
          <NavLink to="/" className="rail-brand" aria-label="Brik Voice home">
            <Wordmark />
          </NavLink>
          <button className="rail-collapse" onClick={() => setCollapsed((c) => !c)} aria-pressed={collapsed} aria-label={collapsed ? 'Expand the sidebar' : 'Collapse the sidebar'} title={collapsed ? 'Expand' : 'Collapse'}>
            <Icon name={collapsed ? 'chevR' : 'chevL'} size={15} />
          </button>
        </div>

        <div className="rail-store" title="Brik Demo Store">
          <span className="rail-store-tile" aria-hidden="true">
            BD
          </span>
          <span className="rail-store-txt">
            <b>Brik Demo Store</b>
            <small>Demo data, {COURIERS.length} couriers</small>
          </span>
        </div>

        <nav className="rail-nav" aria-label="Sections">
          {SECTIONS.map((sec) => (
            <div className="rail-sec" key={sec.label}>
              <p className="rail-heading">{sec.label}</p>
              {sec.items.map((n) => {
                const active = current === n.page && location.pathname !== '/';
                const c = counts[n.page];
                const subs = active ? SUBS[n.page] : undefined;
                return (
                  <div key={n.page} className="rail-item">
                    <NavLink
                      to={PAGE_PATH[n.page]}
                      end={n.page === 'overview'}
                      className={() => `rail-link${active ? ' active' : ''}`}
                      aria-current={active ? 'page' : undefined}
                      title={collapsed ? `${n.label}${c && c.n ? `: ${c.title}` : ''}` : undefined}
                    >
                      <span className="rail-ico">
                        <Icon name={n.icon} size={17} />
                      </span>
                      <span className="rail-label">{n.label}</span>
                      <span className="rail-short">{n.short}</span>
                      {c && c.n > 0 && (
                        <span className={`rail-badge${c.act ? ' is-act' : ''}`} title={c.title} aria-label={c.title}>
                          {c.n}
                        </span>
                      )}
                    </NavLink>
                    {subs && (
                      <div className="rail-sub">
                        {subs.map((s) => {
                          const on = s.on(location.pathname, params);
                          return (
                            <NavLink key={s.label} to={s.to} className={() => `rail-subrow${on ? ' on' : ''}`} aria-current={on ? 'page' : undefined}>
                              {s.label}
                            </NavLink>
                          );
                        })}
                      </div>
                    )}
                  </div>
                );
              })}
            </div>
          ))}

          {(reattempt > 0 || call > 0) && (
            <div className="rail-sec">
              <p className="rail-heading">Your lists</p>
              {reattempt > 0 && (
                <NavLink to={listUrl('deliveries', { tag: 'reattempt' })} className="rail-link rail-listlink" title={`Marked for reattempt: ${reattempt}`}>
                  <span className="rail-ico">
                    <Icon name="retry" size={16} />
                  </span>
                  <span className="rail-label">Reattempt</span>
                  <span className="rail-badge">{reattempt}</span>
                </NavLink>
              )}
              {call > 0 && (
                <NavLink to={listUrl('orders', { tag: 'call' })} className="rail-link rail-listlink" title={`Call list: ${call}`}>
                  <span className="rail-ico">
                    <Icon name="phone" size={16} />
                  </span>
                  <span className="rail-label">Call list</span>
                  <span className="rail-badge">{call}</span>
                </NavLink>
              )}
            </div>
          )}
        </nav>

        <div className="rail-foot">
          <LiveBadge />
          <Controls />
        </div>
      </aside>

      <header className="mobile-top">
        <NavLink to="/" aria-label="Brik Voice home" className="mobile-brand">
          <BrikMark size={24} />
          <span className="wordmark-text">brik</span>
        </NavLink>
        <span className="mobile-demo">Demo data</span>
        <LiveBadge />
        <div className="mobile-ctrls">
          <Controls />
        </div>
      </header>
    </>
  );
}
