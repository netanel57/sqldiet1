-- Performance analysis: how much do people like me eat? (on the ~12,000 survey people)
-- Not part of the install. Run by hand after import-nhanes:
--   mysql -u root -p sqldiet < sql/07_analysis_peers.sql
-- Measured in Docker (MySQL 8.4) for one user with about 150 similar people:
--   A: ~670 ms   B (used by the app): ~12 ms   C: ~16 ms
USE sqldiet;
SET @user_id = (SELECT MIN(user_id) FROM app_user);

-- A. Through the view person_daily_intake.
--    MySQL first sums the food of ALL the people, and only then keeps the similar ones.
EXPLAIN ANALYZE
SELECT pdi.nutrient_id, AVG(pdi.amount) AS peers_avg
FROM similar_person s
JOIN person_daily_intake pdi ON pdi.person_id = s.person_id
WHERE s.user_id = @user_id
GROUP BY pdi.nutrient_id;

-- B. Straight from the tables: only the food of the similar people is read. Same result.
EXPLAIN ANALYZE
SELECT sfn.nutrient_id,
       SUM(pi.grams * sfn.amount_per_100g / 100) / COUNT(DISTINCT pi.person_id) AS peers_avg
FROM similar_person s
JOIN person_intake pi         ON pi.person_id = s.person_id
JOIN survey_food_nutrient sfn ON sfn.food_code = pi.food_code
WHERE s.user_id = @user_id
GROUP BY sfn.nutrient_id;

-- C. Same as B, with the index on (gender, age) turned off: MySQL scans all 11,933 people.
ALTER TABLE person ALTER INDEX idx_person_gender_age INVISIBLE;
EXPLAIN ANALYZE
SELECT sfn.nutrient_id,
       SUM(pi.grams * sfn.amount_per_100g / 100) / COUNT(DISTINCT pi.person_id) AS peers_avg
FROM similar_person s
JOIN person_intake pi         ON pi.person_id = s.person_id
JOIN survey_food_nutrient sfn ON sfn.food_code = pi.food_code
WHERE s.user_id = @user_id
GROUP BY sfn.nutrient_id;
ALTER TABLE person ALTER INDEX idx_person_gender_age VISIBLE;
