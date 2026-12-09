import vocabulary from './kinship-vi.json' with { type: 'json' };
import type { Couple, Person } from './domain.ts';

type Link = { up: number[]; down: number[] };
type Term = { term: string; relation: string };
type Result = Term & { path: number[]; missing: number[] };
type Words = { [key: string]: Words | string };
type Replace = Record<string, string>;

const lower = (s: string) => s.charAt(0).toLocaleLowerCase('vi') + s.slice(1);
const upper = (s: string) => s.charAt(0).toLocaleUpperCase('vi') + s.slice(1);
const same = (term: string) => ({ term, relation: term });
const pathOf = ({ up, down }: Link) => [...up, ...down.slice(1)];

function add(edges: Map<number, Set<number>>, from: number, to: number) {
  const targets = edges.get(from) ?? new Set();
  targets.add(to);
  edges.set(from, targets);
}

export class Kinship {
  private people: Map<number, Person>;
  private parents = new Map<number, number[]>();
  private children = new Map<number, Set<number>>();
  private partners = new Map<number, Set<number>>();
  private ancestors = new Map<number, Map<number, number[]>>();
  private missing = new Set<number>();
  private region: 'bac' | 'nam';

  constructor(people: Person[], couples: Couple[], region: 'bac' | 'nam') {
    this.region = region;
    this.people = new Map(people.map(p => [p.id, p]));
    const pairs = new Map(couples.map(p => [p.id, [p.person1_id, p.person2_id]]));
    for (const [a, b] of pairs.values()) {
      if (!this.people.has(a) || !this.people.has(b) || a === b) continue;
      this.connect(a, b);
    }
    for (const person of people) {
      let father = person.father_id;
      let mother = person.mother_id;
      for (const parent of pairs.get(person.parents_id ?? 0) ?? []) {
        if (!this.people.has(parent)) continue;
        if (this.male(parent)) father ??= parent;
        else mother ??= parent;
      }
      const parents = [father, mother].filter((p): p is number => p !== null && this.people.has(p));
      this.parents.set(person.id, parents);
      for (const parent of parents) add(this.children, parent, person.id);
      if (parents.length === 2) this.connect(parents[0], parents[1]);
    }
  }

  private connect(a: number, b: number) {
    add(this.partners, a, b);
    add(this.partners, b, a);
  }

  describe(me: number, other: number): Result | null {
    if (me === other || !this.people.has(me) || !this.people.has(other)) return null;
    const result = this.find(me, other);
    return result && { ...result, term: upper(result.term), relation: upper(result.relation) };
  }

  private describePath(path: number[], getTerm: () => Term): Result {
    this.missing.clear();
    return { ...getTerm(), path, missing: [...this.missing] };
  }

  private find(me: number, other: number): Result | null {
    const blood = this.bloodLink(me, other);
    if (blood) return this.describePath(pathOf(blood), () => this.bloodTerm(blood));
    const mine = this.partners.get(me) ?? [];
    const theirs = this.partners.get(other) ?? [];
    if (this.partners.get(me)?.has(other)) {
      return this.describePath([me, other], () => same(this.word('spouse', this.male(other))));
    }
    let best: Result | null = null;
    const consider = (path: number[], term: () => Term) => {
      if (!best || path.length < best.path.length) best = this.describePath(path, term);
    };
    for (const relative of theirs) {
      const link = this.bloodLink(me, relative);
      if (link) consider([...pathOf(link), other], () => this.spouseOfRelative(link, other));
    }
    for (const partner of mine) {
      const link = this.bloodLink(partner, other);
      if (link) consider([me, ...pathOf(link)], () => this.relativeOfSpouse(link, partner));
    }
    for (const partner of mine) {
      for (const relative of theirs) {
        const link = this.bloodLink(partner, relative);
        if (link) consider([me, ...pathOf(link), other], () => this.spouseOfSpouseRelative(me, link, partner, other));
      }
    }
    if (best) return best;
    const distant = this.shortestPath(me, other);
    return distant && this.describePath(distant.path, () => this.distantTerm(me, other, distant.path, distant.steps));
  }

  private ancestorsOf(start: number) {
    const cached = this.ancestors.get(start);
    if (cached) return cached;
    const paths = new Map<number, number[]>([[start, [start]]]);
    for (const [id, path] of paths) {
      if (path.length > 128) continue;
      for (const parent of this.parents.get(id) ?? []) {
        if (!paths.has(parent)) paths.set(parent, [...path, parent]);
      }
    }
    this.ancestors.set(start, paths);
    return paths;
  }

  private bloodLink(a: number, b: number): Link | null {
    if (a === b) return null;
    const otherAncestors = this.ancestorsOf(b);
    let best: Link | null = null;
    for (const [ancestor, up] of this.ancestorsOf(a)) {
      const down = otherAncestors.get(ancestor);
      if (down && (!best || up.length + down.length < best.up.length + best.down.length)) {
        best = { up, down: down.slice().reverse() };
      }
    }
    return best;
  }

  private shortestPath(from: number, to: number) {
    const paths = new Map([[from, { path: [from], steps: '' }]]);
    for (const [id, current] of paths) {
      if (id === to) return current;
      const directions = [
        ['P', this.parents.get(id) ?? []],
        ['C', this.children.get(id) ?? []],
        ['S', this.partners.get(id) ?? []],
      ] as const;
      for (const [step, neighbors] of directions) {
        for (const neighbor of neighbors) {
          if (!paths.has(neighbor)) paths.set(neighbor, { path: [...current.path, neighbor], steps: current.steps + step });
        }
      }
    }
    return null;
  }

  private bloodTerm(link: Link): Term {
    const { up, down } = link;
    const a = up.length - 1;
    const b = down.length - 1;
    const male = this.male(down[b]);
    if (b === 0) return same(this.generation('ancestor', a, male, { side: this.side(up[1]) }));
    if (a === 0) return same(this.generation('descendant', b, male, { side: this.side(down[1]) }));
    const branches = [down[1], up[a - 1]];
    const distant = Math.min(a, b) >= 2;
    const gap = a - b;
    let term: string;
    switch (gap) {
      case 0: term = this.ranked(distant ? 'cousin' : 'sibling', branches, male); break;
      case 1: term = this.uncle(link, 'uncle'); break;
      case 2: term = this.uncle(link, 'grand_uncle'); break;
      case -1: term = this.word('nephew', male); break;
      case -2: term = this.word('grand_nephew', male); break;
      default: term = this.generation(gap > 0 ? 'elder_relative' : 'younger_relative', Math.abs(gap), male);
    }
    if (distant && gap !== 0) term = this.word('distant', undefined, { term });
    if (a === 2 && b === 1) return { term, relation: this.word('relation.sibling_of_parent', undefined, {
      sibling: lower(this.ranked('sibling', branches, male)),
      parent: lower(this.generation('ancestor', 1, this.male(up[1]))),
    }) };
    if (a === 1 && b === 2) return { term, relation: this.word('relation.child_of_sibling', male, {
      sibling: lower(this.ranked('sibling', [down[1], up[0]], this.male(down[1]))),
    }) };
    return { term, relation: a >= 2 ? this.word('relation.side', undefined, { term, side: this.side(up[1]) }) : term };
  }

  private spouseOfRelative(link: Link, other: number): Term {
    const a = link.up.length - 1;
    const b = link.down.length - 1;
    const male = this.male(other);
    const relative = this.bloodTerm(link);
    const distant = Math.min(a, b) >= 2;
    let term: string;
    if (b === 0) {
      term = a === 1 ? this.word('step_parent', male) : this.generation('ancestor', a, male, { side: this.side(link.up[1]) });
    } else if (a === 0) {
      term = this.generation('child_in_law', b, male);
    } else if (a === b) {
      term = this.ranked(distant ? 'cousin_in_law' : 'sibling_in_law', [link.down[1], link.up[a - 1]], male);
    } else if (a - b === 1) {
      term = this.uncle(link, 'uncle_spouse', male);
      if (distant) term = this.word('distant', undefined, { term });
    } else if (a > b) {
      term = this.generation('elder_relative', a - b, male);
    } else {
      term = b - a === 1 ? this.word('nephew_in_law', male) : this.generation('child_in_law', b - a, male);
    }
    return { term, relation: this.word('relation.spouse_of', male, { relative: lower(relative.term) }) };
  }

  private relativeOfSpouse(link: Link, partner: number): Term {
    const a = link.up.length - 1;
    const b = link.down.length - 1;
    const male = this.male(link.down[b]);
    const spouse = lower(this.word('spouse', this.male(partner)));
    const relative = this.bloodTerm(link);
    let term = relative.term;
    if (a === 1 && b === 0) term = this.word('in_law', undefined, { term: this.generation('ancestor', 1, male), spouse });
    if (a === 1 && b === 1) term = this.word('in_law', undefined, {
      term: this.ranked('sibling_short', [link.down[1], link.up[0]], male), spouse,
    });
    if (a === 0 && b === 1) term = this.word('step_child', male, { spouse });
    return { term, relation: this.word('relation.of_spouse', undefined, { relative: lower(relative.term), spouse }) };
  }

  private spouseOfSpouseRelative(me: number, link: Link, partner: number, other: number): Term {
    const male = this.male(other);
    const spouse = lower(this.word('spouse', this.male(partner)));
    const relative = this.spouseOfRelative(link, other);
    const term = link.up.length === 2 && link.down.length === 2 && this.male(me) === male
      ? this.ranked('co_sibling_in_law', [link.down[1], link.up[0]], male) : relative.term;
    return { term, relation: this.word('relation.of_spouse', undefined, { relative: lower(relative.relation), spouse }) };
  }

  private distantTerm(me: number, other: number, path: number[], steps: string): Term {
    const words: string[] = [];
    let anchor = me;
    const addBlood = (to: number) => {
      if (anchor === to) return;
      const link = this.bloodLink(anchor, to);
      words.push(link ? this.bloodTerm(link).term : 'Người thân');
    };
    for (const [i, step] of [...steps].entries()) {
      if (step !== 'S') continue;
      addBlood(path[i]);
      anchor = path[i + 1];
      words.push(this.word('spouse', this.male(anchor)));
    }
    addBlood(other);
    const relation = words.map(lower).reduce((of, relative) => this.word('relation.of', undefined, { relative, of }));
    const gap = [...steps].reduce((n, step) => n + (step === 'P' ? 1 : step === 'C' ? -1 : 0), 0);
    const male = this.male(other);
    const match = /^(C+)S(P+)$/.exec(steps);
    const parent = this.parents.get(me)?.[0];
    let term: string;
    if (match && match[1].length === match[2].length) term = this.word('co_parent_in_law', male);
    else if (gap >= 2) term = this.generation('elder_relative', gap, male);
    else if (gap === 1) term = this.ranked('elder_generation', parent ? [other, parent] : [other], male);
    else if (gap === 0) term = this.ranked('sibling_short', [other, me], male);
    else if (gap === -1) term = this.word('nephew', male);
    else if (gap === -2) term = this.word('grand_nephew', male);
    else term = this.generation('younger_relative', -gap, male);
    return { term, relation };
  }

  private uncle({ up, down }: Link, group: string, male = this.male(down.at(-1)!)) {
    const side = this.male(up[up.length - down.length]) ? '.paternal' : '.maternal';
    return this.ranked(group, [down[1], up[up.length - 2]], male, side);
  }

  private line(key: string, male?: boolean, replace: Replace = {}) {
    for (const base of ['regions.' + this.region + '.' + key, key]) {
      const entry = base.split('.').reduce<Words | string | undefined>((node, part) =>
        typeof node === 'object' && Object.hasOwn(node, part) ? node[part] : undefined, vocabulary);
      const value = typeof entry === 'object' && male !== undefined ? entry[male ? 'm' : 'f'] : entry;
      if (typeof value === 'string') return value.replace(/:([a-z_]+)/g, (original, token) => replace[token] ?? original);
    }
    return undefined;
  }

  private word(key: string, male?: boolean, replace?: Replace) {
    return this.line(key, male, replace) ?? key;
  }

  private generation(group: string, generation: number, male: boolean, replace: Replace = {}) {
    return this.line(group + '.' + generation, male, replace) ??
      this.word(group + '.other', male, { ...replace, n: String(generation) });
  }

  private ranked(group: string, pair: number[], male: boolean, suffix = '') {
    const births = pair.map(id => {
      const p = this.people.get(id);
      return p?.dob || (p?.yob ? String(p.yob).padStart(4, '0') : '');
    });
    let [a, b] = births;
    if (a && b) {
      if (a.length !== 10 || b.length !== 10) [a, b] = [a.slice(0, 4), b.slice(0, 4)];
      if (a !== b) return this.word(group + (a < b ? '.elder' : '.younger') + suffix, male);
    }
    const older = this.word(group + '.elder' + suffix, male);
    const younger = this.word(group + '.younger' + suffix, male);
    if (older !== younger) {
      const missing = pair.filter((_, i) => !births[i]);
      for (const id of missing.length || pair.length < 2 ? missing : pair.filter((_, i) => births[i].length !== 10)) {
        this.missing.add(id);
      }
    }
    return this.line(group + '.unknown' + suffix, male) ?? (older === younger ? older : older + '/' + lower(younger));
  }

  private side(parent: number) {
    return this.word(this.male(parent) ? 'side.paternal' : 'side.maternal');
  }

  private male(person: number) {
    return this.people.get(person)?.sex === 'm';
  }
}
