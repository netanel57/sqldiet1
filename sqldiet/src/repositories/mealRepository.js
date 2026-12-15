// All SQL that touches meal_log lives here.
const db = require('../db');

const KCAL = 1008;
const PROTEIN = 1003;

async function insertItem(userId, { foodId, logDate, mealType, grams }) {
  const rows = await db.query(
    'INSERT INTO meal_log (user_id, food_id, log_date, meal_type, grams) VALUES (?, ?, ?, ?, ?)',
    [userId, foodId, logDate, mealType, grams]
  );
  return rows.insertId;
}

// Deletes only if the row belongs to the user. Returns false when nothing was deleted.
async function deleteItem(userId, logId) {
  const result = await db.query('DELETE FROM meal_log WHERE log_id = ? AND user_id = ?', [logId, userId]);
  return result.affectedRows > 0;
}

// Every item logged on one day, with its calories and protein for the eaten amount
async function getItems(userId, logDate) {
  return db.query(
    `SELECT ml.log_id, ml.meal_type, ml.grams, f.food_id, f.name, b.name AS brand,
            ROUND(kcal.amount_per_100g * ml.grams / 100)    AS kcal,
            ROUND(prot.amount_per_100g * ml.grams / 100, 1) AS protein_g
     FROM meal_log ml
     JOIN food f                  ON f.food_id = ml.food_id
     LEFT JOIN brand b            ON b.brand_id = f.brand_id
     LEFT JOIN food_nutrient kcal ON kcal.food_id = ml.food_id AND kcal.nutrient_id = ${KCAL}
     LEFT JOIN food_nutrient prot ON prot.food_id = ml.food_id AND prot.nutrient_id = ${PROTEIN}
     WHERE ml.user_id = ? AND ml.log_date = ?
     ORDER BY ml.log_id`,
    [userId, logDate]
  );
}

// Calories and item count per meal of the day
async function getMealTotals(userId, logDate) {
  return db.query(
    `SELECT ml.meal_type,
            COUNT(*) AS items,
            COALESCE(ROUND(SUM(fn.amount_per_100g * ml.grams / 100)), 0) AS kcal
     FROM meal_log ml
     LEFT JOIN food_nutrient fn ON fn.food_id = ml.food_id AND fn.nutrient_id = ${KCAL}
     WHERE ml.user_id = ? AND ml.log_date = ?
     GROUP BY ml.meal_type`,
    [userId, logDate]
  );
}

// Today's intake vs target, one row per nutrient.
// The target is the user's own for energy and protein (from the user_daily_target view,
// which reads app_user, goal and weight_log) and the FDA daily limit for the rest.
async function getIntakeVsTarget(userId, logDate) {
  return db.query(
    `SELECT n.nutrient_id, n.name, n.unit, n.limit_type,
            CASE n.nutrient_id
              WHEN ${KCAL}    THEN t.target_kcal
              WHEN ${PROTEIN} THEN t.target_protein_g
              ELSE n.daily_limit
            END AS target,
            COALESCE(e.eaten, 0) AS eaten
     FROM nutrient n
     JOIN user_daily_target t ON t.user_id = ?
     LEFT JOIN (
       SELECT fn.nutrient_id, ROUND(SUM(fn.amount_per_100g * ml.grams / 100), 1) AS eaten
       FROM meal_log ml
       JOIN food_nutrient fn ON fn.food_id = ml.food_id
       WHERE ml.user_id = ? AND ml.log_date = ?
       GROUP BY fn.nutrient_id
     ) AS e ON e.nutrient_id = n.nutrient_id
     ORDER BY n.nutrient_id`,
    [userId, userId, logDate]
  );
}

module.exports = { insertItem, deleteItem, getItems, getMealTotals, getIntakeVsTarget };
