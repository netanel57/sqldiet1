// SQL for "what should I eat now?" suggestions.
const db = require('../db');

const KCAL = 1008;
const PROTEIN = 1003;
const SUGARS = 2000;
const SODIUM = 1093;

// How many calories are left for one meal: the meal's share of the daily target minus what was
// already logged in that meal, but never more than what is left for the whole day.
// Reads the user_daily_target view (app_user, goal, weight_log), meal_log and food_nutrient.
async function getMealBudget(userId, logDate, mealType, mealShare) {
  const rows = await db.query(
    `SELECT d.target_kcal, d.target_protein_g, d.meal_eaten_kcal, d.day_eaten_kcal, d.day_eaten_protein_g,
            GREATEST(LEAST(d.target_kcal * ? - d.meal_eaten_kcal,
                           d.target_kcal - d.day_eaten_kcal), 0) AS kcal_budget
     FROM (
       SELECT t.target_kcal, t.target_protein_g,
              COALESCE(SUM(CASE WHEN fn.nutrient_id = ${KCAL} AND ml.meal_type = ?
                                THEN fn.amount_per_100g * ml.grams / 100 END), 0) AS meal_eaten_kcal,
              COALESCE(SUM(CASE WHEN fn.nutrient_id = ${KCAL}
                                THEN fn.amount_per_100g * ml.grams / 100 END), 0) AS day_eaten_kcal,
              COALESCE(SUM(CASE WHEN fn.nutrient_id = ${PROTEIN}
                                THEN fn.amount_per_100g * ml.grams / 100 END), 0) AS day_eaten_protein_g
       FROM user_daily_target t
       LEFT JOIN meal_log ml      ON ml.user_id = t.user_id AND ml.log_date = ?
       LEFT JOIN food_nutrient fn ON fn.food_id = ml.food_id AND fn.nutrient_id IN (${KCAL}, ${PROTEIN})
       WHERE t.user_id = ?
       GROUP BY t.user_id, t.target_kcal, t.target_protein_g
     ) AS d`,
    [mealShare, mealType, logDate, userId]
  );
  return rows[0] || null;
}

// Candidates for one meal, best first, alternating between categories.
//  - the category fits the meal (category.suitable_meal) and the product has a label serving size
//  - one serving fills 25% to 100% of the meal's calorie budget
//  - nothing with a tag the user avoids, nothing with a disliked keyword, nothing already eaten today
//  - score: protein share of the calories (capped) x 2  +  how much of the budget it fills
//           - 1 if the serving has more sugar than the meal's share of the 50 g daily limit
//           - 1 if it has more sodium than the meal's share of the 2,300 mg daily limit
//  - ROW_NUMBER per category, then order by that rank: the best of every category comes first,
//    so the user does not go through ten yogurts in a row
async function findCandidates({ userId, logDate, suitableMeal, kcalBudget, mealShare, skipCategories, skipFoods, limit }) {
  const skipCat = skipCategories.length ? `AND f.category_id NOT IN (${skipCategories.map(() => '?').join(', ')})` : '';
  const skipFood = skipFoods.length ? `AND f.food_id NOT IN (${skipFoods.map(() => '?').join(', ')})` : '';

  return db.query(
    `WITH candidate AS (
       SELECT f.food_id, f.category_id, f.brand_id, f.serving_g,
              kcal.amount_per_100g * f.serving_g / 100                AS kcal,
              COALESCE(prot.amount_per_100g, 0) * f.serving_g / 100   AS protein_g,
              COALESCE(sug.amount_per_100g, 0) * f.serving_g / 100    AS sugars_g,
              COALESCE(sod.amount_per_100g, 0) * f.serving_g / 100    AS sodium_mg
       FROM category c
       JOIN food f                  ON f.category_id = c.category_id
       JOIN food_nutrient kcal      ON kcal.food_id = f.food_id AND kcal.nutrient_id = ${KCAL}
       LEFT JOIN food_nutrient prot ON prot.food_id = f.food_id AND prot.nutrient_id = ${PROTEIN}
       LEFT JOIN food_nutrient sug  ON sug.food_id  = f.food_id AND sug.nutrient_id  = ${SUGARS}
       LEFT JOIN food_nutrient sod  ON sod.food_id  = f.food_id AND sod.nutrient_id  = ${SODIUM}
       WHERE c.suitable_meal = ?
         AND f.serving_g IS NOT NULL
         AND kcal.amount_per_100g * f.serving_g / 100 BETWEEN GREATEST(? * 0.25, 50) AND ?
         ${skipCat}
         ${skipFood}
         AND NOT EXISTS (SELECT 1
                         FROM food_tag ft
                         JOIN user_avoided_tag ua ON ua.tag_id = ft.tag_id
                         WHERE ft.food_id = f.food_id AND ua.user_id = ?)
         AND NOT EXISTS (SELECT 1
                         FROM user_disliked_keyword dk
                         WHERE dk.user_id = ?
                           AND (f.name LIKE CONCAT('%', dk.keyword, '%')
                                OR f.ingredients LIKE CONCAT('%', dk.keyword, '%')))
         AND NOT EXISTS (SELECT 1
                         FROM meal_log ml
                         WHERE ml.user_id = ? AND ml.log_date = ? AND ml.food_id = f.food_id)
     ),
     scored AS (
       SELECT candidate.*,
              sugars_g  > ? * 50   AS high_sugar,
              sodium_mg > ? * 2300 AS high_sodium,
              2 * LEAST(protein_g * 4 / kcal, 0.6)
                + kcal / ?
                - (sugars_g  > ? * 50)
                - (sodium_mg > ? * 2300) AS score
       FROM candidate
     ),
     ranked AS (
       SELECT scored.*,
              ROW_NUMBER() OVER (PARTITION BY category_id ORDER BY score DESC, food_id) AS rank_in_category
       FROM scored
     )
     -- names are only needed for the rows we return, so they are joined last
     SELECT r.food_id, f.name, b.name AS brand, r.category_id, c.name AS category,
            r.serving_g, f.household_serving,
            ROUND(r.kcal) AS kcal, ROUND(r.protein_g, 1) AS protein_g,
            ROUND(r.sugars_g, 1) AS sugars_g, ROUND(r.sodium_mg) AS sodium_mg,
            r.high_sugar, r.high_sodium, ROUND(r.score, 3) AS score
     FROM (SELECT * FROM ranked ORDER BY rank_in_category, score DESC, food_id LIMIT ${Number(limit)}) AS r
     JOIN food f       ON f.food_id = r.food_id
     JOIN category c   ON c.category_id = r.category_id
     LEFT JOIN brand b ON b.brand_id = r.brand_id
     ORDER BY r.rank_in_category, r.score DESC, r.food_id`,
    [
      suitableMeal, kcalBudget, kcalBudget,
      ...skipCategories, ...skipFoods,
      userId, userId, userId, logDate,
      mealShare, mealShare, kcalBudget, mealShare, mealShare,
    ]
  );
}

module.exports = { getMealBudget, findCandidates };
