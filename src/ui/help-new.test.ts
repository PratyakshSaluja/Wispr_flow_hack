import { describe, expect, it } from 'vitest';
import { parse } from '../voice/parse';
import { HELP_GROUPS } from './suggestions';

describe('help sheet: returns and cart sentences', () => {
  const groups = HELP_GROUPS.filter((g) => g.title === 'Returns and exchanges' || g.title === 'Cart analytics');
  it.each(groups.flatMap((g) => [...g.en, ...g.hi]))('%s is understood from the overview', (said) => {
    expect(parse(said, { page: 'overview', filters: {}, drawerOpen: false }).kind).toBe('mod');
  });
});
