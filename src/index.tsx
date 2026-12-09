import { Hono } from 'hono';
import { canAccess } from './access.ts';
import type { AccessSettings } from './access.ts';
import { html } from 'hono/html';
import type { Context } from 'hono';
import { csrf } from 'hono/csrf';
import { HTTPException } from 'hono/http-exception';
import type { Child } from 'hono/jsx';
import { childrenByParent, name, nextBirthday, normalizeName, validDate, vietnamToday } from './domain.ts';
import type { Couple, Person } from './domain.ts';
import { nextLunarAnniversary } from './lunar.ts';
import { Kinship } from './kinship.ts';
import { editParents, loadCouples, loadPeople, loadPerson } from './store.ts';

type Team = { id: number; name: string };
type Env = {
  Bindings: AccessSettings & { DB: D1Database; ASSETS: Fetcher };
  Variables: { team: Team; teams: Team[] };
};

const app = new Hono<Env>();
const team = new Hono<Env>();
const prefix = (c: Context<Env>) => '/family/' + c.get('team').id;
const personPath = (c: Context<Env>, id: number) => prefix(c) + '/people/' + id;
const idPattern = /^[1-9][0-9]*$/;

app.use('*', async (c, next) => {
  c.header('Cache-Control', 'no-store');
  if (!(await canAccess(c.req.raw, c.env))) {
    return c.text('Cần quyền truy cập gia phả.', 403);
  }
  c.header('X-Content-Type-Options', 'nosniff');
  c.header('X-Frame-Options', 'DENY');
  await next();
});
app.use('*', csrf({ origin: (origin, c) => origin === new URL(c.req.url).origin }));
app.get('/app.css', c => c.env.ASSETS.fetch(c.req.raw));
app.get('/alpine.js', c => c.env.ASSETS.fetch(c.req.raw));

async function getTeams(db: D1Database) {
  return (await db.prepare('SELECT id, name FROM teams ORDER BY id').all<Team>()).results;
}

function Page({ c, title, children }: { c: Context<Env>; title: string; children: Child }) {
  const base = prefix(c);
  return <html lang="vi">
    <head>
      <meta charset="utf-8" />
      <meta name="viewport" content="width=device-width, initial-scale=1" />
      <title>{title} · Gia phả</title>
      <link rel="stylesheet" href="/app.css" />
      <script defer src="/alpine.js"></script>
    </head>
    <body>
      <header><nav aria-label="Điều hướng chính">
        <strong>{c.get('team').name}</strong>
        <a href={base}>Thành viên</a><a href={base + '/tree'}>Phả đồ</a>
        <a href={base + '/kinship'}>Xưng hô</a>
        <a href={base + '/birthdays'}>Sinh nhật</a><a href={base + '/anniversaries'}>Ngày giỗ</a>
      </nav></header>
      <main>
        {c.get('teams').length > 1 && <p class="mb-4 flex flex-wrap gap-4">
          {c.get('teams').map(t => <a aria-current={t.id === c.get('team').id ? 'page' : undefined} href={'/family/' + t.id}>{t.name}</a>)}
        </p>}
        <h1>{title}</h1>
        {children}
      </main>
    </body>
  </html>;
}

function render(c: Context<Env>, title: string, content: Child) {
  return c.html(html`<!doctype html>${<Page c={c} title={title}>{content}</Page>}`);
}

function PersonLink({ c, person }: { c: Context<Env>; person: Person }) {
  return <a href={personPath(c, person.id)}>{name(person)}</a>;
}

app.get('/', async c => {
  const selected = (await getTeams(c.env.DB)).at(-1);
  return selected ? c.redirect('/family/' + selected.id) : c.text('Chưa có dữ liệu gia phả.', 404);
});

team.use('*', async (c, next) => {
  const teams = await getTeams(c.env.DB);
  const selected = teams.find(row => String(row.id) === c.req.param('team'));
  if (!selected) return c.notFound();
  c.set('team', selected);
  c.set('teams', teams);
  await next();
});

team.get('/', async c => {
  const query = (c.req.query('q') ?? '').trim().slice(0, 200);
  const tokens = normalizeName(query).split(/\s+/).filter(Boolean);
  const members = await loadPeople(c.env.DB, c.get('team').id);
  const matches = members.filter(person => {
    const searchable = normalizeName([name(person), person.birthname, person.nickname].join(' '));
    return tokens.every(token => searchable.includes(token));
  });
  return render(c, 'Thành viên', <>
    <a href={prefix(c) + '/people/new'}>Thêm thành viên</a>
    <form method="get" class="flex items-end gap-3">
      <label class="flex-1">Tên hoặc biệt danh<input type="search" name="q" value={query} /></label>
      <button>Tìm</button>
    </form>
    <p>{matches.length} thành viên</p>
    <ul>{matches.map(person => <li><PersonLink c={c} person={person} /> {person.dob ?? person.yob}</li>)}</ul>
  </>);
});

const profileFields = [
  ['firstname', 'Tên và tên đệm'],
  ['surname', 'Họ'],
  ['birthname', 'Tên khai sinh'],
  ['nickname', 'Tên thường gọi'],
  ['dob', 'Ngày sinh'],
  ['yob', 'Năm sinh'],
  ['pob', 'Nơi sinh'],
  ['dod', 'Ngày mất'],
  ['yod', 'Năm mất'],
  ['pod', 'Nơi mất'],
] as const;

function profileForm(c: Context<Env>, person?: Person) {
  return <form method="post">
    <fieldset>
      {profileFields.map(([field, caption]) => <label>{caption}
        <input name={field} value={person?.[field] ?? ''} required={field === 'surname'}
          type={['dob', 'dod'].includes(field) ? 'date' : ['yob', 'yod'].includes(field) ? 'number' : 'text'}
          {...(['yob', 'yod'].includes(field) ? { min: 1, max: 9999 } : {})} />
      </label>)}
      <label>Giới tính<select name="sex" required>
        {!person && <option value="" selected>Chọn giới tính</option>}
        <option value="m" selected={person?.sex === 'm'}>Nam</option>
        <option value="f" selected={person?.sex === 'f'}>Nữ</option>
      </select></label>
      <label>Tiểu sử<textarea name="summary" rows={5}>{person?.summary}</textarea></label>
    </fieldset>
    <button class="mt-4">Lưu hồ sơ</button>
  </form>;
}

function field(body: Record<string, unknown>, key: string) {
  const value = body[key];
  return typeof value === 'string' && value.trim() ? value.trim() : null;
}

async function saveProfile(c: Context<Env>, person?: Person) {
  const body = await c.req.parseBody();
  const input = Object.fromEntries(profileFields.map(([key]) => [key, field(body, key)]));
  const sex = field(body, 'sex');
  const yob = Number(input.yob);
  const yod = Number(input.yod);
  const today = vietnamToday();
  const year = Number(today.slice(0, 4));
  if (!input.surname || !sex || !['m', 'f'].includes(sex)
    || Object.entries(input).some(([key, value]) => !['dob', 'dod'].includes(key) && value && value.length > 255)
    || (input.dob && (!validDate(input.dob) || input.dob > today)) || (input.dod && (!validDate(input.dod) || input.dod > today))
    || [yob, yod].some(value => !Number.isInteger(value) || value < 0 || value > year)
    || (input.dob && input.dod && input.dob > input.dod)
    || (input.dob && yob && Number(input.dob.slice(0, 4)) !== yob)
    || (input.dod && yod && Number(input.dod.slice(0, 4)) !== yod)
    || (yob && yod && yob > yod)) {
    return c.text('Kiểm tra họ, giới tính, ngày và năm sinh/mất.', 400);
  }
  const columns = profileFields.map(([key]) => key);
  const values = columns.map(key => key === 'yob' ? yob || null : key === 'yod' ? yod || null : input[key]);
  const db = c.env.DB;
  const family = c.get('team').id;
  const saved = person
    ? await db.prepare(`UPDATE people SET ${columns.map(column => column + ' = ?').join(', ')}, sex = ?, updated_at = CURRENT_TIMESTAMP
      WHERE team_id = ? AND id = ? AND deleted_at IS NULL RETURNING id`).bind(...values, sex, family, person.id).first<{id: number}>()
    : await db.prepare(`INSERT INTO people (${columns.join(', ')}, sex, team_id, created_at, updated_at)
      VALUES (${columns.map(() => '?').join(', ')}, ?, ?, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP) RETURNING id`)
      .bind(...values, sex, family).first<{id: number}>();
  return saved ? c.redirect(personPath(c, saved.id), 303) : c.notFound();
}

team.get('/people/new', c => render(c, 'Thêm thành viên', profileForm(c)));
team.post('/people/new', c => saveProfile(c));

async function getPerson(c: Context<Env>) {
  const id = c.req.param('id') ?? '';
  return idPattern.test(id) ? loadPerson(c.env.DB, c.get('team').id, Number(id)) : null;
}

team.get('/people/:id/edit', async c => {
  const person = await getPerson(c);
  return person ? render(c, 'Sửa hồ sơ', profileForm(c, person)) : c.notFound();
});

team.post('/people/:id/edit', async c => {
  const person = await getPerson(c);
  return person ? saveProfile(c, person) : c.notFound();
});

function partnerId(couple: Couple, person: number) {
  return couple.person1_id === person ? couple.person2_id : couple.person1_id;
}

async function familyData(c: Context<Env>) {
  const family = c.get('team').id;
  const [people, couples] = await Promise.all([loadPeople(c.env.DB, family), loadCouples(c.env.DB, family)]);
  return { people, couples, byId: new Map(people.map(person => [person.id, person])) };
}

team.get('/people/:id', async c => {
  const person = await getPerson(c);
  if (!person) return c.notFound();
  const { people, couples, byId } = await familyData(c);
  const parents = couples.find(pair => pair.id === person.parents_id);
  const link = (id: number | null) => id && byId.has(id) ? <PersonLink c={c} person={byId.get(id)!} /> : '—';
  const base = personPath(c, person.id);
  return render(c, name(person), <>
    <div class="flex flex-wrap gap-4"><a href={base + '/edit'}>Sửa hồ sơ</a>
      <a href={base + '/relationships'}>Sửa quan hệ</a>
      <a href={prefix(c) + '/tree?root=' + person.id}>Xem hậu duệ</a>
      <a href={prefix(c) + '/tree?direction=up&root=' + person.id}>Xem tổ tiên</a></div>
    <section><dl>
      <dt>Sinh</dt><dd>{person.dob ?? person.yob ?? '—'} {person.pob}</dd>
      {(person.dod || person.yod || person.pod) && <><dt>Mất</dt><dd>{person.dod ?? person.yod} {person.pod}</dd></>}
      <dt>Cha</dt><dd>{link(person.father_id)}</dd><dt>Mẹ</dt><dd>{link(person.mother_id)}</dd>
      {parents && <><dt>Cặp cha mẹ ghi nhận</dt><dd>{link(parents.person1_id)} · {link(parents.person2_id)}</dd></>}
    </dl>
    {person.summary && <p class="mt-4 whitespace-pre-wrap">{person.summary}</p>}</section>
    <h2>Bạn đời</h2>
    <ul>{couples.filter(pair => [pair.person1_id, pair.person2_id].includes(person.id)).map(pair =>
      <li>{link(partnerId(pair, person.id))} {pair.date_start} {pair.has_ended ? ' · Đã kết thúc' : ''}</li>)}</ul>
    <h2>Con</h2>
    <ul>{people.filter(child => child.father_id === person.id || child.mother_id === person.id ||
      couples.some(pair => child.parents_id === pair.id && [pair.person1_id, pair.person2_id].includes(person.id))).map(child =>
      <li><PersonLink c={c} person={child} /></li>)}</ul>
  </>);
});

function PersonOptions({ people }: { people: Person[] }) {
  return <>{people.map(person => <option value={person.id}>{name(person)} {person.yob ?? person.dob?.slice(0, 4)} (#{person.id})</option>)}</>;
}

team.get('/people/:id/relationships', async c => {
  const person = await getPerson(c);
  if (!person) return c.notFound();
  const { people, couples, byId } = await familyData(c);
  const others = people.filter(member => member.id !== person.id);
  const coupleLabel = (pair: Couple) => [pair.person1_id, pair.person2_id].map(id => {
    const spouse = byId.get(id);
    return spouse ? name(spouse) : '#' + id;
  }).join(' · ');
  const base = personPath(c, person.id);
  return render(c, 'Quan hệ của ' + name(person), <>
    <form method="post"><fieldset>
      {(['father_id', 'mother_id'] as const).map(key => <label>{key === 'father_id' ? 'Cha ruột' : 'Mẹ ruột'}
        <select name={key}><option value="">Chưa rõ</option>{others.map(member =>
          <option value={member.id} selected={member.id === person[key]}>{name(member)} (#{member.id})</option>)}</select>
      </label>)}
      <label>Cặp cha mẹ ghi nhận<select name="parents_id"><option value="">Chưa rõ</option>
        {couples.map(pair => <option value={pair.id} selected={pair.id === person.parents_id}>{coupleLabel(pair)} (#{pair.id})</option>)}
      </select></label>
    </fieldset><button class="mt-4">Lưu cha mẹ</button></form>
    <h2>Bạn đời</h2>
    {couples.filter(pair => [pair.person1_id, pair.person2_id].includes(person.id)).map(pair =>
      <form method="post" action={base + '/partners/' + pair.id}>
        <h3>{coupleLabel(pair)}</h3><PartnerFields couple={pair} />
      </form>)}
    <form method="post" action={base + '/partners'}>
      <label>Thêm bạn đời<select name="partner" required><option value="">Chọn thành viên</option><PersonOptions people={others} /></select></label>
      <PartnerFields />
    </form>
  </>);
});

function PartnerFields({ couple }: { couple?: Couple }) {
  return <><fieldset class="my-4">
    <label>Bắt đầu<input type="date" name="date_start" value={couple?.date_start ?? ''} /></label>
    <label>Kết thúc<input type="date" name="date_end" value={couple?.date_end ?? ''} /></label>
    <label><input type="checkbox" name="is_married" checked={Boolean(couple?.is_married)} /> Đã kết hôn</label>
    <label><input type="checkbox" name="has_ended" checked={Boolean(couple?.has_ended)} /> Đã kết thúc</label>
  </fieldset><button>Lưu bạn đời</button></>;
}

team.post('/people/:id/relationships', async c => {
  const person = await getPerson(c);
  if (!person) return c.notFound();
  const body = await c.req.parseBody();
  const [father, mother, couple] = ['father_id', 'mother_id', 'parents_id'].map(key => field(body, key));
  if ([father, mother, couple].some(value => value !== null && !idPattern.test(value)) || (father && father === mother)) {
    return c.text('Quan hệ cha mẹ không hợp lệ.', 400);
  }
  const result = await editParents(c.env.DB, c.get('team').id, person.id,
    father ? Number(father) : null, mother ? Number(mother) : null, couple ? Number(couple) : null);
  return result.meta.changes ? c.redirect(personPath(c, person.id), 303)
    : c.text('Cha mẹ phải cùng gia phả và quan hệ không được tạo vòng lặp.', 400);
});

async function savePartner(c: Context<Env>) {
  const person = await getPerson(c);
  if (!person) return c.notFound();
  const family = c.get('team').id;
  const body = await c.req.parseBody();
  const start = field(body, 'date_start');
  const end = field(body, 'date_end');
  const married = Number(body.is_married === 'on');
  const ended = Number(Boolean(end) || body.has_ended === 'on');
  const pair = c.req.param('couple');
  const partner = field(body, 'partner');
  if ((start && !validDate(start)) || (end && !validDate(end)) || (start && end && start > end)) {
    return c.text('Kiểm tra ngày bắt đầu và kết thúc.', 400);
  }
  if (pair ? !idPattern.test(pair) : !partner || !idPattern.test(partner) || Number(partner) === person.id) {
    return c.text('Bạn đời không hợp lệ.', 400);
  }
  try {
    const result = pair
      ? await c.env.DB.prepare(`UPDATE couples SET date_start = ?, date_end = ?, is_married = ?, has_ended = ?,
        updated_at = CURRENT_TIMESTAMP WHERE id = ? AND team_id = ? AND (person1_id = ? OR person2_id = ?)`)
        .bind(start, end, married, ended, Number(pair), family, person.id, person.id).run()
      : await c.env.DB.prepare(`INSERT INTO couples (person1_id, person2_id, date_start, date_end, is_married, has_ended, team_id, created_at, updated_at)
        SELECT min(?1,id), max(?1,id), ?2, ?3, ?4, ?5, ?6, CURRENT_TIMESTAMP, CURRENT_TIMESTAMP
        FROM people WHERE id = ?7 AND team_id = ?6 AND deleted_at IS NULL`)
        .bind(person.id, start, end, married, ended, family, Number(partner)).run();
    return result.meta.changes ? c.redirect(personPath(c, person.id) + '/relationships', 303) : c.notFound();
  } catch (error) {
    if (String(error).includes('UNIQUE constraint failed')) return c.text('Cặp này đã có quan hệ với cùng ngày bắt đầu.', 409);
    throw error;
  }
}
team.post('/people/:id/partners', savePartner);
team.post('/people/:id/partners/:couple', savePartner);

team.get('/tree', async c => {
  const { people, couples, byId } = await familyData(c);
  const children = childrenByParent(people);
  const root = Number(c.req.query('root'));
  const up = c.req.query('direction') === 'up';
  const subject = byId.get(root);
  const partners = new Map<number, Couple[]>();
  for (const pair of couples) {
    for (const id of [pair.person1_id, pair.person2_id]) {
      const list = partners.get(id) ?? [];
      list.push(pair);
      partners.set(id, list);
    }
  }
  const roots = people.filter(p => !p.father_id && !p.mother_id && !p.parents_id);
  const href = (id: number) => prefix(c) + '/tree?' + new URLSearchParams({ root: String(id), direction: up ? 'up' : 'down' });
  if (!subject) return render(c, 'Phả đồ', <>
    <h2>Gốc các nhánh</h2>
    <ul>{roots.filter(p => children.has(p.id) || partners.has(p.id)).map(p => <li><a href={href(p.id)}>{name(p)}</a></li>)}</ul>
    <h2>Chưa liên kết</h2>
    <ul>{roots.filter(p => !children.has(p.id) && !partners.has(p.id)).map(p => <li><PersonLink c={c} person={p} /></li>)}</ul>
  </>);
  let budget = 250;
  function branch(person: Person, path: number[]): Child {
    if (path.includes(person.id)) return <li>Quan hệ lặp</li>;
    const next = up ? [byId.get(person.father_id ?? 0), byId.get(person.mother_id ?? 0)].filter(p => p !== undefined)
      : children.get(person.id) ?? [];
    const label = <PersonLink c={c} person={person} />;
    const spouses = (partners.get(person.id) ?? []).flatMap(pair => {
      const spouse = byId.get(partnerId(pair, person.id));
      return spouse ? [<span> · <PersonLink c={c} person={spouse} /></span>] : [];
    });
    if (!next.length) return <li>{label}{spouses}</li>;
    if (path.length >= 8 || budget-- <= 0) return <li><a href={href(person.id)}>{name(person)} (mở nhánh)</a></li>;
    return <li><details open={path.length < 2}><summary>{label}{spouses}</summary>
      <ul>{next.map(p => branch(p, [...path, person.id]))}</ul>
    </details></li>;
  }
  return render(c, (up ? 'Tổ tiên của ' : 'Hậu duệ của ') + name(subject), <>
    <a href={prefix(c) + '/tree'}>Các nhánh gia phả</a>
    <section x-data="{ zoom: 100 }">
      <div class="flex gap-2">
        <button type="button" aria-label="Thu nhỏ" x-on:click="zoom = Math.max(60, zoom - 10)">−</button>
        <button type="button" aria-label="Phóng to" x-on:click="zoom = Math.min(200, zoom + 10)">+</button>
      </div>
      <div class="mt-4 max-h-[65vh] overflow-auto" data-tree-scroll><ul x-bind:style="'zoom:' + zoom + '%'">{branch(subject, [])}</ul></div>
    </section>
    <script src="/tree.js" defer></script>
  </>);
});
app.get('/tree.js', c => c.env.ASSETS.fetch(c.req.raw));

for (const kind of ['birthdays', 'anniversaries'] as const) {
  team.get('/' + kind, async c => {
    const lunar = kind === 'anniversaries';
    const months = Number(c.req.query('months') ?? (lunar ? 12 : 1));
    if (!Number.isInteger(months) || months < 1 || months > 12) return c.text('Chọn từ 1 đến 12 tháng.', 400);
    const today = vietnamToday();
    const end = new Date(today);
    end.setUTCMonth(end.getUTCMonth() + months);
    const through = end.toISOString().slice(0, 10);
    const events = (await loadPeople(c.env.DB, c.get('team').id)).flatMap(person => {
      const date = lunar ? nextLunarAnniversary(person.dod, today)
        : person.dob && !person.dod && !person.yod && !person.pod ? nextBirthday(person.dob, today) : null;
      return date && date <= through ? [{ date, person }] : [];
    }).sort((a, b) => a.date.localeCompare(b.date));
    return render(c, lunar ? 'Ngày giỗ âm lịch' : 'Sinh nhật', <>
      <form method="get" class="flex items-end gap-3">
        <label>Số tháng sắp tới<input name="months" type="number" min="1" max="12" value={months} /></label>
        <button>Xem</button>
      </form>
      {!events.length && <p>Không có ngày nào trong khoảng đã chọn.</p>}
      <ul>{events.map(({ date, person }) => <li>
        {lunar ? '☾ ' : ''}<time datetime={date}>{date}</time> · <PersonLink c={c} person={person} />
        {' · '}{(Date.parse(date) - Date.parse(today)) / 86400_000} ngày
      </li>)}</ul>
    </>);
  });
}

team.get('/kinship', async c => {
  const { people, couples, byId } = await familyData(c);
  const me = Number(c.req.query('me'));
  const other = Number(c.req.query('other'));
  const region = c.req.query('region') === 'nam' ? 'nam' : 'bac';
  const result = me && other ? new Kinship(people, couples, region).describe(me, other) : null;
  return render(c, 'Xưng hô', <>
    <form method="get">
      <fieldset>{[['me', 'Người gọi', me], ['other', 'Người được gọi', other]].map(([key, label, selected]) =>
        <label>{label}<select name={String(key)} required><option value="">Chọn thành viên</option>
          {people.map(person => <option value={person.id} selected={person.id === selected}>{name(person)} (#{person.id})</option>)}
        </select></label>)}
        <label>Vùng<select name="region"><option value="bac" selected={region === 'bac'}>Miền Bắc</option>
          <option value="nam" selected={region === 'nam'}>Miền Nam</option></select></label>
      </fieldset>
      <button class="mt-4">Tra cách gọi</button>
    </form>
    {result ? <section><h2>{result.term}</h2><p>{result.relation}</p>
      <ol class="mt-2 flex flex-wrap gap-4">{result.path.map(id =>
        <li><PersonLink c={c} person={byId.get(id)!} /></li>)}</ol>
      {result.missing.length > 0 && <p>Cần bổ sung ngày sinh của {result.missing.map(id => name(byId.get(id)!)).join(', ')}.</p>}
    </section> : Boolean(me && other) && <p>Không tìm thấy quan hệ giữa hai thành viên đã chọn.</p>}
  </>);
});

app.route('/family/:team', team);
app.onError((error, c) => error instanceof HTTPException ? error.getResponse() : c.text('Không xử lý được yêu cầu. Vui lòng thử lại.', 500));
export default app;
