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
