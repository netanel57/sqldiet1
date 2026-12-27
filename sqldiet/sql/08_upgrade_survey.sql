-- Upgrade for a database that was created before the survey tables were added.
-- Adds the 4 survey tables and their 3 views. Changes nothing that exists: users, meals, weights and products stay.
-- Safe to run more than once. A fresh install does not need it (01_schema.sql and 03_views.sql already have all of this).
--
--   mysql -u root -p < sql/08_upgrade_survey.sql
--   npm run load-data                                 # fills the new tables, skips the food tables
--
-- Keep the definitions below the same as in 01_schema.sql and 03_views.sql.
USE sqldiet;

-- The generic foods that NHANES people ate (USDA FNDDS, part of the same FoodData Central download)
CREATE TABLE IF NOT EXISTS survey_food (
  food_code    INT UNSIGNED NOT NULL,          -- FNDDS food code, the code NHANES uses
  description  VARCHAR(255) NOT NULL,
  PRIMARY KEY (food_code)
) ENGINE = InnoDB;

-- Our 9 nutrients per 100 g of every survey food (same idea as food_nutrient)
CREATE TABLE IF NOT EXISTS survey_food_nutrient (
  food_code        INT UNSIGNED NOT NULL,
  nutrient_id      INT UNSIGNED NOT NULL,
  amount_per_100g  DECIMAL(10,3) NOT NULL,
  PRIMARY KEY (food_code, nutrient_id),
  CONSTRAINT fk_sfn_food     FOREIGN KEY (food_code)   REFERENCES survey_food (food_code),
  CONSTRAINT fk_sfn_nutrient FOREIGN KEY (nutrient_id) REFERENCES nutrient (nutrient_id)
) ENGINE = InnoDB;

-- One row per survey participant. Body measures are NULL where they were not taken.
CREATE TABLE IF NOT EXISTS person (
  person_id  INT UNSIGNED NOT NULL,            -- NHANES SEQN
  gender     ENUM('male', 'female') NOT NULL,
  age        TINYINT UNSIGNED NOT NULL,        -- 80 means 80 or older
  weight_kg  DECIMAL(5,1) NULL,
  height_cm  DECIMAL(5,1) NULL,
  bmi        DECIMAL(4,1) NULL,
  PRIMARY KEY (person_id),
  KEY idx_person_gender_age (gender, age)      -- "people like you" filters on these
) ENGINE = InnoDB;

-- Everything a person ate on the survey day, one row per food (like meal_log for app users)
CREATE TABLE IF NOT EXISTS person_intake (
  person_id  INT UNSIGNED NOT NULL,
  line_no    SMALLINT UNSIGNED NOT NULL,       -- the item's number in that person's day
  food_code  INT UNSIGNED NOT NULL,
  grams      DECIMAL(7,1) NOT NULL,
  PRIMARY KEY (person_id, line_no),
  KEY idx_pi_food (food_code),
  CONSTRAINT fk_pi_person FOREIGN KEY (person_id) REFERENCES person (person_id) ON DELETE CASCADE,
  CONSTRAINT fk_pi_food   FOREIGN KEY (food_code) REFERENCES survey_food (food_code),
  CONSTRAINT chk_pi_grams CHECK (grams > 0)
) ENGINE = InnoDB;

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
