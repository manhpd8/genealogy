export interface Person {
  id: number;
  firstname: string | null;
  surname: string;
  birthname: string | null;
  nickname: string | null;
  sex: string;
  dob: string | null;
  yob: number | null;
  pob: string | null;
  dod: string | null;
  yod: number | null;
  pod: string | null;
  father_id: number | null;
  mother_id: number | null;
  parents_id: number | null;
  summary: string | null;
}

export interface Couple {
  id: number;
  person1_id: number;
  person2_id: number;
  date_start: string | null;
  date_end: string | null;
  is_married: number;
  has_ended: number;
}

export function name(person: Person) {
  return [person.firstname, person.surname].filter(Boolean).join(' ');
}

export function normalizeName(value: string) {
  return value.toLocaleLowerCase('vi').normalize('NFD').replace(/\p{M}/gu, '').replace(/đ/g, 'd');
}

export function vietnamToday(now = new Date()) {
  return new Date(now.getTime() + 7 * 3600_000).toISOString().slice(0, 10);
}

export function validDate(value: string) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(value);
  return Number.isFinite(+date) && date.toISOString().slice(0, 10) === value;
}

export function nextBirthday(birth: string, today: string) {
  const current = Number(today.slice(0, 4));
  const birthday = (year: number) => {
    const date = year + birth.slice(4, 10);
    return validDate(date) ? date : year + '-03-01';
  };
  const date = birthday(current);
  return date < today ? birthday(current + 1) : date;
}

export function childrenByParent(people: Person[]) {
  const children = new Map<number, Person[]>();
  for (const child of people) {
    for (const parent of new Set([child.father_id, child.mother_id])) {
      if (parent === null) continue;
      const branch = children.get(parent) ?? [];
      branch.push(child);
      children.set(parent, branch);
    }
  }
  return children;
}
