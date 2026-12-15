-- USDA import, part 1: staging tables
-- Run by scripts/import-usda.js before loading the CSV files. The script then runs 05_import_transform.sql.
-- Staging tables hold the raw CSV rows. They are dropped at the end of the transform.

DROP TABLE IF EXISTS stg_food, stg_branded_food, stg_food_nutrient,
                     stg_kept_food, stg_food_nutrient_kept, stg_valid_food, stg_tag_rule;

-- food.csv: every food in FoodData Central. Only data_type = 'branded_food' is used.
CREATE TABLE stg_food (
  fdc_id       INT UNSIGNED NOT NULL,
  data_type    VARCHAR(40)  NULL,
  description  TEXT NULL,
  PRIMARY KEY (fdc_id)
) ENGINE = InnoDB;

-- branded_food.csv: barcode, brand, ingredients, category and serving size of each branded food.
CREATE TABLE stg_branded_food (
  fdc_id                 INT UNSIGNED NOT NULL,
  brand_owner            VARCHAR(500) NULL,
  gtin_upc               VARCHAR(100) NULL,
  ingredients            TEXT NULL,
  branded_food_category  VARCHAR(500) NULL,
  serving_size           VARCHAR(50)  NULL,
  serving_size_unit      VARCHAR(20)  NULL,
  household_serving_fulltext VARCHAR(500) NULL,
  PRIMARY KEY (fdc_id)
) ENGINE = InnoDB;

-- food_nutrient.csv: long format, one row per food per nutrient (tens of millions of rows).
-- No keys on purpose, so the bulk load is fast. It is read once, filtered by a join.
CREATE TABLE stg_food_nutrient (
  fdc_id       INT UNSIGNED NULL,
  nutrient_id  INT UNSIGNED NULL,
  amount       DOUBLE NULL
) ENGINE = InnoDB;

-- Keyword rules for deriving food_tag from the ingredients text.
-- pattern:    words that put the tag on a product (matched on whole words, optional plural S)
-- exceptions: phrases removed from the text before matching, so they do not cause a false tag
--             (the transform wraps them in word boundaries)
CREATE TABLE stg_tag_rule (
  tag_id      TINYINT UNSIGNED NOT NULL,
  pattern     VARCHAR(1000) NOT NULL,
  exceptions  VARCHAR(1000) NULL,
  PRIMARY KEY (tag_id)
) ENGINE = InnoDB;

-- '\\b' in a MySQL string literal is the regex word boundary \b.
INSERT INTO stg_tag_rule (tag_id, pattern, exceptions)
SELECT t.tag_id, r.pattern, r.exceptions
FROM tag t
JOIN (
  SELECT 'milk' AS tag_name,
         '\\b(MILK|MILKFAT|BUTTERMILK|CREAM|CHEESE|BUTTER|WHEY|CASEIN|CASEINATE|YOGURT|YOGHURT|LACTOSE|GHEE|CURD)S?\\b' AS pattern,
         'COCONUT MILK|ALMOND MILK|OAT MILK|SOY MILK|RICE MILK|CASHEW MILK|COCONUT CREAM|PEANUT BUTTER|ALMOND BUTTER|CASHEW BUTTER|NUT BUTTER|SEED BUTTER|COCOA BUTTER|SHEA BUTTER|APPLE BUTTER|CREAM OF TARTAR|BEAN CURD|MILK[ -]FREE|DAIRY[ -]FREE' AS exceptions
  UNION ALL
  SELECT 'gluten',
         '\\b(WHEAT|BARLEY|RYE|MALT|SPELT|SEMOLINA|DURUM|FARRO|TRITICALE|GLUTEN|COUSCOUS|BULGUR|SEITAN)S?\\b',
         'GLUTEN[ -]FREE|WHEAT[ -]FREE'
  UNION ALL
  SELECT 'egg',
         '\\b(EGG|ALBUMIN|ALBUMEN|MAYONNAISE)S?\\b',
         'EGG[ -]FREE'
  UNION ALL
  SELECT 'nuts',
         '\\b(NUT|PEANUT|ALMOND|CASHEW|PECAN|WALNUT|HAZELNUT|PISTACHIO|MACADAMIA|BRAZIL NUT|FILBERT|PRALINE)S?\\b',
         'BUTTERNUT|NUT[ -]FREE|PEANUT[ -]FREE'
  UNION ALL
  SELECT 'soy',
         '\\b(SOY|SOYA|SOYBEAN|TOFU|EDAMAME|TEMPEH|MISO|SHOYU|TAMARI)S?\\b',
         'SOY[ -]FREE'
  UNION ALL
  SELECT 'fish',
         '\\b([A-Z]*FISH|SALMON|TUNA|COD|ANCHOVY|ANCHOVIES|SARDINE|TILAPIA|POLLOCK|HADDOCK|TROUT|MACKEREL|HERRING|HALIBUT|BONITO|SNAPPER|GROUPER|BASS|FLOUNDER|SOLE|PERCH|CARP|MAHI|SURIMI|ROE|CAVIAR|EEL|OCTOPUS|SHRIMP|PRAWN|CRAB|LOBSTER|CLAM|OYSTER|MUSSEL|SCALLOP|SQUID|CALAMARI)(S|ES)?\\b',
         NULL
  UNION ALL
  SELECT 'meat',
         '\\b(MEAT|MEATBALL|MEATLOAF|BEEF|ANGUS|BISON|STEAK|SIRLOIN|RIBEYE|BRISKET|CHUCK|CHICKEN|POULTRY|PORK|TURKEY|HAM|BACON|LAMB|MUTTON|VEAL|VENISON|ELK|DUCK|GOOSE|QUAIL|RABBIT|LIVER|SAUSAGE|FRANKFURTER|HOT DOG|BOLOGNA|PASTRAMI|JERKY|PEPPERONI|SALAMI|PROSCIUTTO|CHORIZO|GELATIN|COLLAGEN|LARD)S?\\b',
         'BEEFSTEAK TOMATO|COCONUT MEAT|MEAT[ -]FREE|PLANT[ -]BASED (MEAT|CHICKEN|BURGER|STEAK)|CAULIFLOWER STEAK|([A-Z]*FISH|SALMON|TUNA|HALIBUT|COD|MAHI) STEAKS?'
) AS r ON r.tag_name = t.name;
