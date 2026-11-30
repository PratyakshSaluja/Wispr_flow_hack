import { useLocation, useNavigate } from 'react-router-dom';
import { inventoryRows, money, productBySku } from '../query';
import { Empty, PageHead } from '../ui/bits';
import { num } from '../ui/format';
import { Icon } from '../ui/icons';
import { withParam } from '../ui/url';
import { VoiceBar } from '../ui/VoiceBar';

const SCALE = 30; // days of cover that fill the bar

export function Inventory() {
  const location = useLocation();
  const navigate = useNavigate();
  const params = new URLSearchParams(location.search);
  const lowOnly = params.get('low') === '1';
  const sku = params.get('product');
  const product = sku ? productBySku(sku) : undefined;
  const all = inventoryRows();
  const rows = all.filter((r) => (!lowOnly || r.low) && (!product || r.product.sku === product.sku));
  const lowCount = all.filter((r) => r.low).length;
  const drop = (k: string) => navigate(withParam(location.pathname, location.search, k, null));

  return (
    <>
      <VoiceBar variant="dock" />
      <PageHead title="Inventory" />

      <div className="filterbar">
        <div className="fsels">
          <div className="seg" role="group" aria-label="Show">
            <button className={`seg-btn${!lowOnly ? ' on' : ''}`} onClick={() => drop('low')} aria-pressed={!lowOnly}>
              All products
            </button>
            <button className={`seg-btn${lowOnly ? ' on' : ''}`} onClick={() => navigate(withParam(location.pathname, location.search, 'low', '1'))} aria-pressed={lowOnly}>
              Running low <span className="inv-count">{lowCount}</span>
            </button>
          </div>
        </div>
        {product && (
          <div className="fchips">
            <span className="fchip">
              {product.name}
              <button aria-label={`Remove ${product.name}`} onClick={() => drop('product')}>
                <Icon name="x" size={13} />
              </button>
            </span>
          </div>
        )}
      </div>

      <section className="card table-card">
        {rows.length === 0 ? (
          <Empty title="Nothing is running low right now." says={['show all stock', 'what is running low']} />
        ) : (
          <div className="table-wrap">
            <table className="table">
              <thead>
                <tr>
                  <th>Product</th>
                  <th className="num">Price</th>
                  <th className="num">In stock</th>
                  <th className="num">Sold, last 7 days</th>
                  <th className="num">Per day</th>
                  <th className="cover-col" title="Units in stock divided by what sold per day over the last 7 days">
                    Days of cover
                  </th>
                </tr>
              </thead>
              <tbody key={location.search}>
                {rows.map((r, i) => {
                  const d = r.daysCover;
                  const tone = d === null ? 'none' : r.low ? 'low' : 'ok';
                  return (
                    <tr key={r.product.sku} style={{ ['--i' as string]: i }}>
                      <td>
                        <span className="strong">{r.product.name}</span>
                        <span className="sub mono">{r.product.sku}</span>
                      </td>
                      <td className="num">{money(r.product.price)}</td>
                      <td className="num strong">{num(r.product.stock)}</td>
                      <td className="num">{num(r.sold7)}</td>
                      <td className="num">{r.perDay.toFixed(1)}</td>
                      <td className="cover-col">
                        <span className={`cover cover-${tone}`}>
                          <span className="cover-track">
                            <span className="cover-fill" style={{ ['--w' as string]: d === null ? 1 : Math.min(1, d / SCALE) }} />
                          </span>
                          <span className="cover-n">{d === null ? 'No recent sales' : `${d} ${d === 1 ? 'day' : 'days'}`}</span>
                        </span>
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </>
  );
}
