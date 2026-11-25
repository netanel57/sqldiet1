const db = require('../db');

async function getGoals() {
  return db.query(
    'SELECT goal_id, name, daily_kcal_adjustment, protein_g_per_kg FROM goal ORDER BY goal_id'
  );
}

async function getTags() {
  return db.query('SELECT tag_id, name FROM tag ORDER BY tag_id');
}

async function getTagIdsByNames(names, conn = null) {
  if (names.length === 0) return [];
  const placeholders = names.map(() => '?').join(', ');
  const sql = `SELECT tag_id FROM tag WHERE name IN (${placeholders})`;
  const [rows] = conn ? await conn.execute(sql, names) : [await db.query(sql, names)];
  return rows.map((r) => r.tag_id);
}

module.exports = { getGoals, getTags, getTagIdsByNames };
