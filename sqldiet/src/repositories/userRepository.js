// All SQL that touches the user tables lives here.
const db = require('../db');

async function findByEmail(email) {
  const rows = await db.query(
    'SELECT user_id, name, email, password_hash FROM app_user WHERE email = ?',
    [email]
  );
  return rows[0] || null;
}

// ---- writes (always called inside a transaction, so they receive `conn`) ----

async function insertUser(conn, user) {
  const [result] = await conn.execute(
    `INSERT INTO app_user (name, email, password_hash, gender, birth_date, height_cm, activity_factor, goal_id)
     VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
    [user.name, user.email, user.passwordHash, user.gender, user.birthDate,
     user.heightCm, user.activityFactor, user.goalId]
  );
  return result.insertId;
}

// One multi-row INSERT instead of one query per row
async function insertAvoidedTags(conn, userId, tagIds) {
  if (tagIds.length === 0) return;
  const rows = tagIds.map(() => '(?, ?)').join(', ');
  await conn.execute(
    `INSERT INTO user_avoided_tag (user_id, tag_id) VALUES ${rows}`,
    tagIds.flatMap((tagId) => [userId, tagId])
  );
}

async function insertDislikedKeywords(conn, userId, keywords) {
  if (keywords.length === 0) return;
  const rows = keywords.map(() => '(?, ?)').join(', ');
  await conn.execute(
    `INSERT INTO user_disliked_keyword (user_id, keyword) VALUES ${rows}`,
    keywords.flatMap((keyword) => [userId, keyword])
  );
}

async function insertWeight(conn, userId, weightKg) {
  await conn.execute(
    'INSERT INTO weight_log (user_id, log_date, weight_kg) VALUES (?, CURDATE(), ?)',
    [userId, weightKg]
  );
}

// Today's weigh-in from the dashboard. A second weigh-in on the same day replaces the first.
async function saveWeight(userId, logDate, weightKg) {
  await db.query(
    `INSERT INTO weight_log (user_id, log_date, weight_kg) VALUES (?, ?, ?) AS new_row
     ON DUPLICATE KEY UPDATE weight_kg = new_row.weight_kg`,
    [userId, logDate, weightKg]
  );
}

// Weight progress: the last 5 weeks with a weigh-in, next to the calories eaten in those weeks.
// weights -> average weight per week. eaten -> all the calories of the week / number of days logged.
// week_start is the Sunday of the week. LAG takes the weight of the row before (the previous weigh-in week).
async function getWeightProgress(userId) {
  return db.query(
    `WITH weights AS (
       SELECT DATE_SUB(w.log_date, INTERVAL DAYOFWEEK(w.log_date) - 1 DAY) AS week_start,
              AVG(w.weight_kg) AS weight_kg
       FROM weight_log w
       WHERE w.user_id = ?
       GROUP BY week_start
     ),
     eaten AS (
       SELECT DATE_SUB(ml.log_date, INTERVAL DAYOFWEEK(ml.log_date) - 1 DAY) AS week_start,
              SUM(ml.grams * fn.amount_per_100g / 100) / COUNT(DISTINCT ml.log_date) AS avg_kcal
       FROM meal_log ml
       JOIN food_nutrient fn ON fn.food_id = ml.food_id AND fn.nutrient_id = 1008
       WHERE ml.user_id = ?
       GROUP BY week_start
     )
     SELECT w.week_start,
            ROUND(w.weight_kg, 1)                                                    AS weight_kg,
            ROUND(w.weight_kg - LAG(w.weight_kg) OVER (ORDER BY w.week_start), 1)    AS change_kg,
            ROUND(e.avg_kcal)                                                        AS avg_kcal
     FROM weights w
     LEFT JOIN eaten e ON e.week_start = w.week_start
     ORDER BY w.week_start DESC
     LIMIT 5`,
    [userId, userId]
  );
}

// ---- single-row edits from the dashboard (one table each, no transaction needed) ----

// INSERT IGNORE: turning on a tag that is already on is not an error
async function addAvoidedTag(userId, tagName) {
  const result = await db.query(
    `INSERT IGNORE INTO user_avoided_tag (user_id, tag_id)
     SELECT ?, tag_id FROM tag WHERE name = ?`,
    [userId, tagName]
  );
  return result.affectedRows;
}

async function removeAvoidedTag(userId, tagName) {
  await db.query(
    `DELETE ut FROM user_avoided_tag ut
     JOIN tag t ON t.tag_id = ut.tag_id
     WHERE ut.user_id = ? AND t.name = ?`,
    [userId, tagName]
  );
}

async function addDislikedKeyword(userId, keyword) {
  await db.query('INSERT IGNORE INTO user_disliked_keyword (user_id, keyword) VALUES (?, ?)', [userId, keyword]);
}

async function removeDislikedKeyword(userId, keyword) {
  await db.query('DELETE FROM user_disliked_keyword WHERE user_id = ? AND keyword = ?', [userId, keyword]);
}

// ---- reads for the dashboard ----

// Profile, goal, current weight and computed targets in one query
async function getProfileWithTarget(userId) {
  const rows = await db.query(
    `SELECT u.user_id, u.name, u.email, u.gender, u.birth_date, u.height_cm, u.activity_factor,
            t.goal_name, t.age, t.weight_kg, t.bmr, t.tdee, t.target_kcal, t.target_protein_g,
            g.daily_kcal_adjustment
     FROM app_user u
     JOIN goal g              ON g.goal_id = u.goal_id
     JOIN user_daily_target t ON t.user_id = u.user_id
     WHERE u.user_id = ?`,
    [userId]
  );
  return rows[0] || null;
}

async function getAvoidedTagNames(userId) {
  const rows = await db.query(
    `SELECT t.name
     FROM user_avoided_tag ut
     JOIN tag t ON t.tag_id = ut.tag_id
     WHERE ut.user_id = ?
     ORDER BY t.tag_id`,
    [userId]
  );
  return rows.map((r) => r.name);
}

async function getDislikedKeywords(userId) {
  const rows = await db.query(
    'SELECT keyword FROM user_disliked_keyword WHERE user_id = ? ORDER BY keyword',
    [userId]
  );
  return rows.map((r) => r.keyword);
}

module.exports = {
  saveWeight, getWeightProgress,
  findByEmail,
  insertUser,
  insertAvoidedTags,
  insertDislikedKeywords,
  insertWeight,
  addAvoidedTag,
  removeAvoidedTag,
  addDislikedKeyword,
  removeDislikedKeyword,
  getProfileWithTarget,
  getAvoidedTagNames,
  getDislikedKeywords,
};
