// SQL for "you vs people like you": the user next to real people from the CDC NHANES survey.
// Uses two views from sql/03_views.sql:
//   user_body      -> the user's gender, age, weight and BMI
//   similar_person -> for every user, the survey people with the same gender, age and BMI
const db = require('../db');

// Body: my BMI and weight next to people of the same gender and age.
// BMI is not a filter here, because it is what we compare.
// A condition is 1 or 0, so 100 * AVG(condition) is the % of people for whom it is true.
async function getBodyComparison(userId) {
  const rows = await db.query(
    `SELECT COUNT(*)                                     AS peers,
            ROUND(me.bmi, 1)                             AS your_bmi,
            ROUND(AVG(p.bmi), 1)                         AS peers_avg_bmi,
            ROUND(100 * AVG(p.bmi < me.bmi))             AS pct_bmi_below_you,
            me.weight_kg                                 AS your_weight,
            ROUND(AVG(p.weight_kg), 1)                   AS peers_avg_weight,
            ROUND(100 * AVG(p.weight_kg < me.weight_kg)) AS pct_weight_below_you
     FROM user_body me
     JOIN person p ON p.gender = me.gender
     WHERE me.user_id = ?
       AND p.age BETWEEN me.age - 5 AND me.age + 5
       AND p.bmi IS NOT NULL
     GROUP BY me.bmi, me.weight_kg`,
    [userId]
  );
  return rows[0] || null;
}

// How much people like me eat in a day: everything they ate / number of people
async function getPeersAverage(userId) {
  return db.query(
    `SELECT sfn.nutrient_id,
            COUNT(DISTINCT pi.person_id) AS peers,
            ROUND(SUM(pi.grams * sfn.amount_per_100g / 100) / COUNT(DISTINCT pi.person_id), 1) AS peers_avg
     FROM similar_person s
     JOIN person_intake pi         ON pi.person_id = s.person_id
     JOIN survey_food_nutrient sfn ON sfn.food_code = pi.food_code
     WHERE s.user_id = ?
     GROUP BY sfn.nutrient_id`,
    [userId]
  );
}

// How many of them (%) meet the target.
// Inner query: what each person ate in the day. Outer query: the % who meet the target.
// Calories: at most my target. Protein: at least my target. The rest: the FDA limit.
async function getPeersOnTarget(userId) {
  return db.query(
    `SELECT n.nutrient_id, n.limit_type,
            ROUND(100 * AVG(CASE
              WHEN n.nutrient_id = 1008 THEN ate.amount <= t.target_kcal
              WHEN n.nutrient_id = 1003 THEN ate.amount >= t.target_protein_g
              WHEN n.limit_type = 'max' THEN ate.amount <= n.daily_limit
              WHEN n.limit_type = 'min' THEN ate.amount >= n.daily_limit
            END)) AS pct_on_target
     FROM (SELECT pi.person_id, sfn.nutrient_id,
                  SUM(pi.grams * sfn.amount_per_100g / 100) AS amount
           FROM similar_person s
           JOIN person_intake pi         ON pi.person_id = s.person_id
           JOIN survey_food_nutrient sfn ON sfn.food_code = pi.food_code
           WHERE s.user_id = ?
           GROUP BY pi.person_id, sfn.nutrient_id) AS ate
     JOIN nutrient n          ON n.nutrient_id = ate.nutrient_id
     JOIN user_daily_target t ON t.user_id = ?
     GROUP BY n.nutrient_id, n.limit_type
     ORDER BY n.nutrient_id`,
    [userId, userId]
  );
}

module.exports = { getBodyComparison, getPeersAverage, getPeersOnTarget };
