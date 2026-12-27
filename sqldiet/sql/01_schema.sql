-- SQLdiet database schema (MySQL 8)
-- Run order: 01_schema.sql -> 02_lookups.sql -> 03_views.sql

CREATE DATABASE IF NOT EXISTS sqldiet
  CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE sqldiet;

SET FOREIGN_KEY_CHECKS = 0;
DROP TABLE IF EXISTS person_intake, person, survey_food_nutrient, survey_food,
                     meal_log, weight_log, user_disliked_keyword, user_avoided_tag,
                     app_user, goal, food_tag, tag, food_nutrient, nutrient,
                     food, category, brand;
SET FOREIGN_KEY_CHECKS = 1;

-- ---------------------------------------------------------------
-- Food data (imported from USDA FoodData Central)
-- ---------------------------------------------------------------

CREATE TABLE brand (
  brand_id  INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name      VARCHAR(255) NOT NULL,
  PRIMARY KEY (brand_id),
  UNIQUE KEY uq_brand_name (name)
) ENGINE = InnoDB;

CREATE TABLE category (
  category_id    INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name           VARCHAR(100) NOT NULL,
  suitable_meal  ENUM('breakfast', 'main', 'snack', 'other') NOT NULL DEFAULT 'other',
  PRIMARY KEY (category_id),
  UNIQUE KEY uq_category_name (name)
) ENGINE = InnoDB;

CREATE TABLE food (
  food_id      INT UNSIGNED NOT NULL,          -- original USDA fdc_id
  name         VARCHAR(255) NOT NULL,
  barcode      VARCHAR(14)  NULL,
  brand_id     INT UNSIGNED NULL,
  category_id  INT UNSIGNED NULL,
  ingredients  TEXT NULL,
  serving_g          DECIMAL(6,1) NULL,           -- one label serving in grams (ml counted as g)
  household_serving  VARCHAR(100) NULL,           -- the label's own wording, e.g. '1 cup (240 g)'
  PRIMARY KEY (food_id),
  UNIQUE KEY uq_food_barcode (barcode),
  KEY idx_food_brand (brand_id),
  KEY idx_food_category (category_id),
  FULLTEXT KEY ft_food_name (name),
  CONSTRAINT fk_food_brand    FOREIGN KEY (brand_id)    REFERENCES brand (brand_id),
  CONSTRAINT fk_food_category FOREIGN KEY (category_id) REFERENCES category (category_id),
  CONSTRAINT chk_food_serving CHECK (serving_g > 0)
) ENGINE = InnoDB;

CREATE TABLE nutrient (
  nutrient_id  INT UNSIGNED NOT NULL,          -- original USDA nutrient id
  name         VARCHAR(50)  NOT NULL,
  unit         VARCHAR(10)  NOT NULL,
  daily_limit  DECIMAL(8,2) NULL,
  limit_type   ENUM('max', 'min', 'none') NOT NULL DEFAULT 'none',
  PRIMARY KEY (nutrient_id),
  UNIQUE KEY uq_nutrient_name (name)
) ENGINE = InnoDB;

CREATE TABLE food_nutrient (
  food_id          INT UNSIGNED NOT NULL,
  nutrient_id      INT UNSIGNED NOT NULL,
  amount_per_100g  DECIMAL(10,3) NOT NULL,
  PRIMARY KEY (food_id, nutrient_id),
  KEY idx_fn_nutrient_amount (nutrient_id, amount_per_100g),
  CONSTRAINT fk_fn_food     FOREIGN KEY (food_id)     REFERENCES food (food_id) ON DELETE CASCADE,
  CONSTRAINT fk_fn_nutrient FOREIGN KEY (nutrient_id) REFERENCES nutrient (nutrient_id)
) ENGINE = InnoDB;

CREATE TABLE tag (
  tag_id  TINYINT UNSIGNED NOT NULL AUTO_INCREMENT,
  name    VARCHAR(30) NOT NULL,
  PRIMARY KEY (tag_id),
  UNIQUE KEY uq_tag_name (name)
) ENGINE = InnoDB;

CREATE TABLE food_tag (
  food_id  INT UNSIGNED NOT NULL,
  tag_id   TINYINT UNSIGNED NOT NULL,
  PRIMARY KEY (food_id, tag_id),
  KEY idx_food_tag_tag (tag_id),
  CONSTRAINT fk_ft_food FOREIGN KEY (food_id) REFERENCES food (food_id) ON DELETE CASCADE,
  CONSTRAINT fk_ft_tag  FOREIGN KEY (tag_id)  REFERENCES tag (tag_id)
) ENGINE = InnoDB;

-- ---------------------------------------------------------------
-- Users (created by the application)
-- ---------------------------------------------------------------

CREATE TABLE goal (
  goal_id                TINYINT UNSIGNED NOT NULL,
  name                   VARCHAR(20) NOT NULL,
  daily_kcal_adjustment  SMALLINT NOT NULL,
  protein_g_per_kg       DECIMAL(3,1) NOT NULL,
  PRIMARY KEY (goal_id),
  UNIQUE KEY uq_goal_name (name)
) ENGINE = InnoDB;

CREATE TABLE app_user (
  user_id          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  name             VARCHAR(50)  NOT NULL,
  email            VARCHAR(100) NOT NULL,
  password_hash    VARCHAR(255) NOT NULL,
  gender           ENUM('male', 'female') NOT NULL,
  birth_date       DATE NOT NULL,
  height_cm        DECIMAL(4,1) NOT NULL,
  activity_factor  DECIMAL(4,3) NOT NULL,
  goal_id          TINYINT UNSIGNED NOT NULL,
  PRIMARY KEY (user_id),
  UNIQUE KEY uq_user_email (email),
  KEY idx_user_goal (goal_id),
  CONSTRAINT fk_user_goal FOREIGN KEY (goal_id) REFERENCES goal (goal_id),
  CONSTRAINT chk_user_height   CHECK (height_cm BETWEEN 100 AND 250),
  CONSTRAINT chk_user_activity CHECK (activity_factor BETWEEN 1.2 AND 1.9)
) ENGINE = InnoDB;

CREATE TABLE user_avoided_tag (
  user_id  INT UNSIGNED NOT NULL,
  tag_id   TINYINT UNSIGNED NOT NULL,
  PRIMARY KEY (user_id, tag_id),
  KEY idx_uat_tag (tag_id),
  CONSTRAINT fk_uat_user FOREIGN KEY (user_id) REFERENCES app_user (user_id) ON DELETE CASCADE,
  CONSTRAINT fk_uat_tag  FOREIGN KEY (tag_id)  REFERENCES tag (tag_id)
) ENGINE = InnoDB;

CREATE TABLE user_disliked_keyword (
  user_id  INT UNSIGNED NOT NULL,
  keyword  VARCHAR(50) NOT NULL,
  PRIMARY KEY (user_id, keyword),
  CONSTRAINT fk_udk_user FOREIGN KEY (user_id) REFERENCES app_user (user_id) ON DELETE CASCADE
) ENGINE = InnoDB;

CREATE TABLE weight_log (
  user_id    INT UNSIGNED NOT NULL,
  log_date   DATE NOT NULL,
  weight_kg  DECIMAL(4,1) NOT NULL,
  PRIMARY KEY (user_id, log_date),
  CONSTRAINT fk_wl_user FOREIGN KEY (user_id) REFERENCES app_user (user_id) ON DELETE CASCADE,
  CONSTRAINT chk_wl_weight CHECK (weight_kg BETWEEN 30 AND 300)
) ENGINE = InnoDB;

CREATE TABLE meal_log (
  log_id     INT UNSIGNED NOT NULL AUTO_INCREMENT,
  user_id    INT UNSIGNED NOT NULL,
  food_id    INT UNSIGNED NOT NULL,
  log_date   DATE NOT NULL,
  meal_type  ENUM('breakfast', 'lunch', 'dinner', 'snack') NOT NULL,
  grams      DECIMAL(6,1) NOT NULL,
  PRIMARY KEY (log_id),
  KEY idx_meal_user_date (user_id, log_date),
  KEY idx_meal_food (food_id),
  CONSTRAINT fk_ml_user FOREIGN KEY (user_id) REFERENCES app_user (user_id) ON DELETE CASCADE,
  CONSTRAINT fk_ml_food FOREIGN KEY (food_id) REFERENCES food (food_id),
  CONSTRAINT chk_ml_grams CHECK (grams > 0)
) ENGINE = InnoDB;

-- ---------------------------------------------------------------
-- Survey people (CDC NHANES 2021-2023), for "you vs people like you"
-- Real people with age, gender, body measures and everything they ate in one day.
-- They are not app users, so they get their own tables.
-- Loaded by scripts/import-nhanes.js.
-- ---------------------------------------------------------------

-- The generic foods that NHANES people ate (USDA FNDDS, part of the same FoodData Central download)
CREATE TABLE survey_food (
  food_code    INT UNSIGNED NOT NULL,          -- FNDDS food code, the code NHANES uses
  description  VARCHAR(255) NOT NULL,
  PRIMARY KEY (food_code)
) ENGINE = InnoDB;

-- Our 9 nutrients per 100 g of every survey food (same idea as food_nutrient)
CREATE TABLE survey_food_nutrient (
  food_code        INT UNSIGNED NOT NULL,
  nutrient_id      INT UNSIGNED NOT NULL,
  amount_per_100g  DECIMAL(10,3) NOT NULL,
  PRIMARY KEY (food_code, nutrient_id),
  CONSTRAINT fk_sfn_food     FOREIGN KEY (food_code)   REFERENCES survey_food (food_code),
  CONSTRAINT fk_sfn_nutrient FOREIGN KEY (nutrient_id) REFERENCES nutrient (nutrient_id)
) ENGINE = InnoDB;

-- One row per survey participant. Body measures are NULL where they were not taken.
CREATE TABLE person (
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
CREATE TABLE person_intake (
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
