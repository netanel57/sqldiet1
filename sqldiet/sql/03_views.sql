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
