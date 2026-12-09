import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import { nextLunarAnniversary } from '../src/lunar.ts';
import { vietnamToday } from '../src/domain.ts';

test('uses the current lunar year before Tết and counts from the local date', () => {
  const today = vietnamToday(new Date('2026-01-31T17:00:00Z'));
  const anniversary = nextLunarAnniversary('2024-02-10', today);
  assert.equal(anniversary, '2026-02-17');
  assert.equal((Date.parse(anniversary!) - Date.parse(today)) / 86_400_000, 16);
  assert.equal(nextLunarAnniversary('2024-02-08', '2026-01-01'), '2026-02-16');
});

test('keeps today and advances to the new lunar occurrence the following day', () => {
  assert.equal(nextLunarAnniversary('2024-02-10', '2026-02-17'), '2026-02-17');
  const next = nextLunarAnniversary('2024-02-10', '2026-02-18');
  assert.equal(next, '2027-02-06');
  assert.equal((Date.parse(next!) - Date.parse('2026-02-18')) / 86_400_000, 353);
  assert.equal(nextLunarAnniversary(null, '2026-02-18'), null);
});

test('preserves the leap month when it recurs and uses the regular month in other years', () => {
  assert.equal(nextLunarAnniversary('2023-03-22', '2023-03-01'), '2023-03-22');
  assert.equal(nextLunarAnniversary('2023-03-22', '2024-03-01'), '2024-03-10');
});
