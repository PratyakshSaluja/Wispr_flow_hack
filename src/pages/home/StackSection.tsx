import { useEffect, useRef, useState } from 'react';
import shopifyLogo from '../../assets/integrations/shopify.svg';
import delhiveryLogo from '../../assets/integrations/delhivery.png';
import shiprocketLogo from '../../assets/integrations/shiprocket.png';
import whatsappLogo from '../../assets/integrations/whatsapp.svg';

interface Integration {
  name: string;
  sub: string;
  /** Real logo file, when the Brik repo has one. */
  logo?: string;
  logoSize?: number;
  chipBg?: 'tint' | 'white';
  /** Clean text tile used when there is no logo file. */
  mono?: string;
}

const INTEGRATIONS: Integration[] = [
  { name: 'Delhivery', sub: 'Courier · shipments and failed attempts', logo: delhiveryLogo, logoSize: 28, chipBg: 'white' },
  { name: 'Shiprocket', sub: 'Courier · COD, NDR and RTO', logo: shiprocketLogo, logoSize: 28, chipBg: 'white' },
  { name: 'Shadowfax', sub: 'Courier · deliveries and returns', mono: 'S' },
  { name: 'ElasticRun', sub: 'Courier · deliveries and returns', mono: 'E' },
  { name: 'Shopify', sub: 'Website · orders and stock', logo: shopifyLogo },
  { name: 'Amazon', sub: 'Channel · marketplace orders', mono: 'a' },
  { name: 'Meta ads', sub: 'Channel · ad spend and results', mono: 'M' },
  { name: 'WhatsApp', sub: 'Channel · campaign messages', logo: whatsappLogo },
];

const TOTAL = INTEGRATIONS.length;

export function StackSection() {
  const sectionRef = useRef<HTMLElement>(null);
  const [count, setCount] = useState(0);

  useEffect(() => {
    const section = sectionRef.current;
    if (!section) return;

    if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
      setCount(TOTAL);
      return;
    }

    // The section is pinned (sticky) over a tall track; reveal one card per slice
    // of scroll progress through that track, driven by the scroll.
    let raf = 0;
    const render = () => {
      raf = 0;
      const rect = section.getBoundingClientRect();
      const vh = window.innerHeight;
      const scrollable = Math.max(1, rect.height - vh);
      const p = Math.min(1, Math.max(0, -rect.top / scrollable));
      setCount(Math.min(TOTAL, Math.max(1, Math.floor(p * TOTAL) + 1)));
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
  }, []);

  return (
    <section className="lp-stack" id="how" ref={sectionRef}>
      <div className="lp-stack__frame">
        <div className="lp-stack__inner">
          <div className="lp-stack__copy">
            <p className="lp-eyebrow">
              <span className="lp-eyebrow__dot" aria-hidden="true" />
              What the demo models
            </p>
            <h2>Eight couriers and channels. Sample data, not&nbsp;connected.</h2>
            <p className="lp-stack__lead">
              The demo&rsquo;s orders, parcels and campaigns are modelled on how these eight work. Nothing here is
              connected to a real account: every figure is demo data, and nothing is ever sent.
            </p>
            <div className="lp-stack__progress" role="presentation">
              <div className="lp-stack__track">
                <div className="lp-stack__fill" style={{ width: `${(count / TOTAL) * 100}%` }} />
              </div>
              <span className="lp-stack__count">
                {count} / {TOTAL}
              </span>
            </div>
          </div>

          <ul className="lp-stack__cards">
            {INTEGRATIONS.map((it, i) => {
              const state = i < count ? (i === count - 1 ? 'connecting' : 'connected') : 'idle';
              return (
                <li key={it.name} className={`lp-icard lp-icard--${state}`}>
                  <span className={`lp-icard__chip${it.chipBg === 'white' ? ' lp-icard__chip--white' : ''}${it.mono ? ' lp-icard__chip--mono' : ''}`}>
                    {it.logo ? (
                      <img
                        className="lp-icard__logo"
                        src={it.logo}
                        alt=""
                        width={it.logoSize ?? 22}
                        height={it.logoSize ?? 22}
                        loading="lazy"
                      />
                    ) : (
                      <span aria-hidden="true">{it.mono}</span>
                    )}
                  </span>
                  <span className="lp-icard__text">
                    <span className="lp-icard__name">{it.name}</span>
                    <span className="lp-icard__sub">{it.sub}</span>
                  </span>
                  <span className="lp-icard__status" aria-hidden="true">
                    <svg width="12" height="12" viewBox="0 0 24 24" fill="none">
                      <path d="m5 12.5 4.2 4.2L19 7" stroke="#fff" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                    </svg>
                  </span>
                </li>
              );
            })}
          </ul>
        </div>
      </div>
    </section>
  );
}
