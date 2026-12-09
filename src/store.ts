import type { Couple, Person } from './domain.ts';

const columns = 'id, firstname, surname, birthname, nickname, sex, dob, yob, pob, dod, yod, pod, father_id, mother_id, parents_id, summary';

export async function loadPeople(db: D1Database, team: number) {
  return (await db.prepare(`SELECT ${columns} FROM people
    WHERE team_id = ? AND deleted_at IS NULL
    ORDER BY surname, firstname, id`).bind(team).all<Person>()).results;
}

export async function loadCouples(db: D1Database, team: number) {
  return (await db.prepare(`SELECT id, person1_id, person2_id, date_start, date_end, is_married, has_ended
    FROM couples WHERE team_id = ? ORDER BY date_start, id`).bind(team).all<Couple>()).results;
}

export async function loadPerson(db: D1Database, team: number, id: number) {
  return db.prepare(`SELECT ${columns} FROM people WHERE team_id = ? AND id = ? AND deleted_at IS NULL`)
    .bind(team, id).first<Person>();
}

export async function editParents(db: D1Database, team: number, id: number, father: number | null, mother: number | null, couple: number | null) {
  // Checking and changing the graph in the same SQL statement prevents concurrent edits creating a cycle.
  return db.prepare(`WITH RECURSIVE
    selected(id) AS (
      SELECT ?1 WHERE ?1 IS NOT NULL
      UNION SELECT ?2 WHERE ?2 IS NOT NULL
      UNION SELECT person1_id FROM couples WHERE id = ?3 AND team_id = ?4
      UNION SELECT person2_id FROM couples WHERE id = ?3 AND team_id = ?4
    ),
    edges(child, parent) AS (
      SELECT id, father_id FROM people WHERE team_id = ?4 AND deleted_at IS NULL AND father_id IS NOT NULL
      UNION ALL SELECT id, mother_id FROM people WHERE team_id = ?4 AND deleted_at IS NULL AND mother_id IS NOT NULL
      UNION ALL SELECT p.id, c.person1_id FROM people p JOIN couples c ON c.id = p.parents_id
        WHERE p.team_id = ?4 AND c.team_id = ?4 AND p.deleted_at IS NULL
      UNION ALL SELECT p.id, c.person2_id FROM people p JOIN couples c ON c.id = p.parents_id
        WHERE p.team_id = ?4 AND c.team_id = ?4 AND p.deleted_at IS NULL
    ),
    ancestors(id) AS (
      SELECT id FROM selected
      UNION SELECT edges.parent FROM edges JOIN ancestors ON edges.child = ancestors.id
    )
    UPDATE people SET father_id = ?1, mother_id = ?2, parents_id = ?3, updated_at = CURRENT_TIMESTAMP
    WHERE team_id = ?4 AND id = ?5 AND deleted_at IS NULL
    AND (?3 IS NULL OR EXISTS(SELECT 1 FROM couples WHERE id = ?3 AND team_id = ?4))
    AND NOT EXISTS(SELECT id FROM selected EXCEPT SELECT id FROM people WHERE team_id = ?4 AND deleted_at IS NULL)
    AND NOT EXISTS(SELECT 1 FROM ancestors WHERE id = ?5)`).bind(father, mother, couple, team, id).run();
}
