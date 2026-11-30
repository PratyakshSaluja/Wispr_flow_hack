// Optional AI fallback through the local server. Both functions never throw.
import type { ParseContext } from '../types';
import { describeFilters } from '../query';

export async function aiStatus(): Promise<boolean> {
  try {
    const res = await fetch('/api/health');
    if (!res.ok) return false;
    const body = (await res.json()) as { ai?: unknown };
    return body.ai === true;
  } catch {
    return false;
  }
}

/** One line describing the current screen, for the model. */
function describeContext(ctx: ParseContext): string {
  const chips = describeFilters(ctx.filters);
  return `Screen: ${ctx.page}. Filters: ${chips.length ? chips.join(', ') : 'none'}.${ctx.drawerOpen ? ' An order panel is open.' : ''}`;
}

export async function aiRewrite(text: string, ctx: ParseContext): Promise<string | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), 6000);
  try {
    const res = await fetch('/api/interpret', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ text, context: describeContext(ctx) }),
      signal: ctrl.signal,
    });
    if (!res.ok) return null;
    const body = (await res.json()) as { command?: unknown };
    return typeof body.command === 'string' && body.command.trim() ? body.command.trim() : null;
  } catch {
    return null;
  } finally {
    clearTimeout(timer);
  }
}
