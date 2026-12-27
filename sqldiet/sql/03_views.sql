-- Derived values are computed here instead of being stored
USE sqldiet;

-- The latest weigh-in of every user
CREATE OR REPLACE VIEW user_current_weight AS
SELECT w.user_id, w.weight_kg, w.log_date
FROM weight_log w
WHERE w.log_date = (SELECT MAX(w2.log_date)
                    FROM weight_log w2
                    WHERE w2.user_id = w.user_id);

-- Daily energy and protein target of every user
-- BMR: Mifflin-St Jeor. TDEE: BMR x activity factor. Target: TDEE + goal adjustment, never below 1,200 kcal.
CREATE OR REPLACE VIEW user_daily_target AS
SELECT b.user_id,
       b.goal_name,
       b.age,
       b.weight_kg,
       ROUND(b.bmr)                                                        AS bmr,
       ROUND(b.bmr * b.activity_factor)                                    AS tdee,
       GREATEST(ROUND(b.bmr * b.activity_factor) + b.daily_kcal_adjustment, 1200) AS target_kcal,
       ROUND(b.weight_kg * b.protein_g_per_kg)                             AS target_protein_g
FROM (
  SELECT u.user_id,
         g.name AS goal_name,
         g.daily_kcal_adjustment,
         g.protein_g_per_kg,
         u.activity_factor,
         cw.weight_kg,
         TIMESTAMPDIFF(YEAR, u.birth_date, CURDATE()) AS age,
         10 * cw.weight_kg
           + 6.25 * u.height_cm
           - 5 * TIMESTAMPDIFF(YEAR, u.birth_date, CURDATE())
           + CASE u.gender WHEN 'male' THEN 5 ELSE -161 END AS bmr
  FROM app_user u
  JOIN goal g                 ON g.goal_id  = u.goal_id
  JOIN user_current_weight cw ON cw.user_id = u.user_id
) AS b;

-- What every survey person ate in their day, one row per person and nutrient.
-- Same calculation as the user's intake: grams x amount per 100 g / 100, summed.
CREATE OR REPLACE VIEW person_daily_intake AS
SELECT pi.person_id,
       sfn.nutrient_id,
       ROUND(SUM(pi.grams * sfn.amount_per_100g / 100), 1) AS amount
FROM person_intake pi
JOIN survey_food_nutrient sfn ON sfn.food_code = pi.food_code
GROUP BY pi.person_id, sfn.nutrient_id;

-- The user's body data in one place: gender, age, weight and BMI
CREATE OR REPLACE VIEW user_body AS
SELECT u.user_id,
       u.gender,
       TIMESTAMPDIFF(YEAR, u.birth_date, CURDATE()) AS age,
       cw.weight_kg,
       cw.weight_kg / POW(u.height_cm / 100, 2)     AS bmi
FROM app_user u
JOIN user_current_weight cw ON cw.user_id = u.user_id;

-- For every user, the survey people like them: same gender, age within 5 years, BMI within 3
CREATE OR REPLACE VIEW similar_person AS
SELECT me.user_id, p.person_id
FROM user_body me
JOIN person p ON p.gender = me.gender
WHERE p.age BETWEEN me.age - 5 AND me.age + 5
  AND p.bmi BETWEEN me.bmi - 3 AND me.bmi + 3;
