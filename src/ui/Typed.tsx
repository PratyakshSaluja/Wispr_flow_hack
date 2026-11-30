import { useEffect, useState } from 'react';
import { reducedMotion } from './theme';

/** Types the text in. The visible copy is aria-hidden; pair it with a live region holding the full text. */
export function Typed({ text, onDone }: { text: string; onDone?: () => void }) {
  const [n, setN] = useState(() => (reducedMotion() ? text.length : 0));
  useEffect(() => {
    if (reducedMotion()) {
      setN(text.length);
      onDone?.();
      return;
    }
    let i = 0;
    const step = Math.max(1, Math.round(text.length / 45));
    const id = window.setInterval(() => {
      i += step;
      setN(Math.min(i, text.length));
      if (i >= text.length) {
        window.clearInterval(id);
        onDone?.();
      }
    }, 18);
    return () => window.clearInterval(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [text]);
  return (
    <span aria-hidden="true">
      {text.slice(0, n)}
      {n < text.length && <span className="caret" />}
    </span>
  );
}
