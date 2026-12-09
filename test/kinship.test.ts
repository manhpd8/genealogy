import { strict as assert } from 'node:assert';
import { test } from 'node:test';
import type { Couple, Person } from '../src/domain.ts';
import { Kinship } from '../src/kinship.ts';

function person(id: number, overrides: Partial<Person> = {}): Person {
  return {
    id, surname: 'Test', firstname: null, birthname: null, nickname: null, sex: 'm',
    dob: null, yob: null, pob: null, dod: null, yod: null, pod: null,
    father_id: null, mother_id: null, parents_id: null, summary: null, ...overrides,
  };
}

test('uses branch seniority for cousins even when the cousin is younger', () => {
  const graph = new Kinship([
    person(1), person(2, { father_id: 1, yob: 1970 }), person(3, { father_id: 1, yob: 1965 }),
    person(4, { father_id: 2, yob: 1990 }), person(5, { father_id: 3, yob: 1996 }),
  ], [], 'bac');
  assert.deepEqual(graph.describe(4, 5), {
    term: 'Anh họ', relation: 'Anh họ bên nội', path: [4, 2, 1, 3, 5], missing: [],
  });
});

test('completes missing parents from a couple and uses regional vocabulary', () => {
  const couple: Couple = {
    id: 7, person1_id: 1, person2_id: 2, date_start: null, date_end: null, is_married: 1, has_ended: 0,
  };
  const family = [person(1), person(2, { sex: 'f' }), person(3, { parents_id: 7 })];
  const north = new Kinship(family, [couple], 'bac');
  const south = new Kinship(family, [couple], 'nam');
  assert.equal(north.describe(3, 1)?.term, 'Bố');
  assert.equal(south.describe(3, 1)?.term, 'Ba');
  assert.deepEqual(north.describe(3, 2)?.path, [3, 2]);
  assert.equal(north.describe(1, 2)?.term, 'Vợ');
});
