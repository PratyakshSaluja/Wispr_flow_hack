import { Fragment } from 'react';

/** WhatsApp text with {{placeholders}} shown as small chips. */
export function Bubble({ text, who, meta }: { text: string; who?: string; meta?: string }) {
  const parts = text.split(/(\{\{\w+\}\})/g);
  return (
    <div className="bubble">
      {who && (
        <p className="bubble-who">
          {who}
          {meta && <span>{meta}</span>}
        </p>
      )}
      <p className="bubble-text">
        {parts.map((p, i) =>
          /^\{\{\w+\}\}$/.test(p) ? (
            <span key={i} className="ph">
              {p.slice(2, -2)}
            </span>
          ) : (
            <Fragment key={i}>{p}</Fragment>
          ),
        )}
      </p>
      <span className="bubble-tick" aria-hidden="true">
        ✓✓
      </span>
    </div>
  );
}

