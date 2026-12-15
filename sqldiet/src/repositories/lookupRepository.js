const db = require('../db');

async function getGoals() {
  return db.query(
    'SELECT goal_id, name, daily_kcal_adjustment, protein_g_per_kg FROM goal ORDER BY goal_id'
  );
}

async function goalExists(goalId) {
  const rows = await db.query('SELECT 1 FROM goal WHERE goal_id = ?', [goalId]);
  return rows.length > 0;
}

async function getTags() {
  return db.query('SELECT tag_id, name FROM tag ORDER BY tag_id');
}

// The 9 nutrients we keep, with their daily limit (FDA Daily Values)
async function getNutrients() {
  return db.query(
    'SELECT nutrient_id, name, unit, daily_limit, limit_type FROM nutrient ORDER BY nutrient_id'
  );
}

// Numbers for the landing page, straight from the tables
async function getStats() {
  const rows = await db.query(
    `SELECT (SELECT COUNT(*) FROM food)     AS foods,
            (SELECT COUNT(*) FROM nutrient) AS nutrients,
            (SELECT COUNT(*) FROM goal)     AS goals`
  );
  return rows[0];
}

async function getTagIdsByNames(names, conn = null) {
  if (names.length === 0) return [];
  const placeholders = names.map(() => '?').join(', ');
  const sql = `SELECT tag_id FROM tag WHERE name IN (${placeholders})`;
  const [rows] = conn ? await conn.execute(sql, names) : [await db.query(sql, names)];
  return rows.map((r) => r.tag_id);
}

module.exports = { getGoals, goalExists, getTags, getNutrients, getStats, getTagIdsByNames };
