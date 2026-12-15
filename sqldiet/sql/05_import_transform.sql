-- USDA import, part 2: move the cleaned data from staging into the real tables
-- Run by scripts/import-usda.js after the CSV files are loaded into the staging tables.
-- Each "-- @step" marker starts a step that the script runs and times separately.
-- The food tables must be empty (fresh 01_schema.sql + 02_lookups.sql); the script checks this first.

-- @step Keep one product per barcode (the newest version = highest fdc_id)
CREATE TABLE stg_kept_food (
  fdc_id  INT UNSIGNED NOT NULL,
  PRIMARY KEY (fdc_id)
) ENGINE = InnoDB
SELECT MAX(b.fdc_id) AS fdc_id
FROM stg_branded_food b
JOIN stg_food f ON f.fdc_id = b.fdc_id
WHERE f.data_type = 'branded_food'
  AND TRIM(b.gtin_upc) REGEXP '^[0-9]{6,14}$'
  AND TRIM(f.description) <> ''
GROUP BY TRIM(b.gtin_upc);

-- @step Keep only our 9 nutrients for the kept products
CREATE TABLE stg_food_nutrient_kept (
  fdc_id       INT UNSIGNED NOT NULL,
  nutrient_id  INT UNSIGNED NOT NULL,
  amount       DOUBLE NOT NULL,
  PRIMARY KEY (fdc_id, nutrient_id)
) ENGINE = InnoDB
SELECT fn.fdc_id, fn.nutrient_id, MAX(fn.amount) AS amount
FROM stg_food_nutrient fn
JOIN stg_kept_food k ON k.fdc_id = fn.fdc_id
JOIN nutrient n      ON n.nutrient_id = fn.nutrient_id
WHERE fn.amount >= 0 AND fn.amount < 1000000
GROUP BY fn.fdc_id, fn.nutrient_id;

-- @step Keep products that have all four macros and a consistent label
-- Consistent: protein*4 + carbs*4 + fat*9 is within 20% of the label kcal.
CREATE TABLE stg_valid_food (
  fdc_id  INT UNSIGNED NOT NULL,
  PRIMARY KEY (fdc_id)
) ENGINE = InnoDB
SELECT m.fdc_id
FROM (
  SELECT fdc_id,
         MAX(CASE nutrient_id WHEN 1008 THEN amount END) AS kcal,
         MAX(CASE nutrient_id WHEN 1003 THEN amount END) AS protein,
         MAX(CASE nutrient_id WHEN 1004 THEN amount END) AS fat,
         MAX(CASE nutrient_id WHEN 1005 THEN amount END) AS carbs
  FROM stg_food_nutrient_kept
  WHERE nutrient_id IN (1008, 1003, 1004, 1005)
  GROUP BY fdc_id
) AS m
WHERE m.kcal IS NOT NULL AND m.protein IS NOT NULL AND m.fat IS NOT NULL AND m.carbs IS NOT NULL
  AND m.protein + m.fat + m.carbs <= 101
  AND ABS(m.protein * 4 + m.carbs * 4 + m.fat * 9 - m.kcal) <= 0.2 * m.kcal;

-- @step Categories (suitable_meal decides where a category can appear in suggestions)
-- Only categories you can eat as they are get a meal. 'other' is still searchable and loggable, just never suggested.
-- The order of the WHEN branches matters:
--   1. ingredients and things you cook from (dry pasta, rice, bread, mixes, plain vegetables) -> 'other'
--   2. sauces, spices, oils, baking, drinks -> 'other'
--   3. ice cream and frozen yogurt -> 'snack' (before the YOGURT rule sends them to breakfast)
--   4. breakfast, 5. snack, 6. main
INSERT INTO category (name, suitable_meal)
SELECT c.name,
       CASE
         WHEN c.name IN ('Pasta by Shape & Type', 'Rice', 'Breads & Buns', 'Bread', 'Frozen Bread & Dough',
                         'Frozen Vegetables', 'Canned Vegetables', 'Canned & Bottled Beans',
                         'Vegetables - Prepared/Processed', 'Canned Condensed Soup', 'Other Grains & Seeds')
           OR UPPER(c.name) REGEXP '\\b(MIX|MIXES|DOUGH|SHELLS?|SPREADS?|BUTTERS?|JAMS?|JELLY|JELLIES|GELATIN|PECTINS?)\\b'
           THEN 'other'
         WHEN UPPER(c.name) REGEXP '\\b(SAUCES?|SPICES?|HERBS?|SEASONINGS?|OILS?|BAKING|EXTRACTS?|DRESSINGS?|CONDIMENTS?|SYRUPS?|SWEETENERS?|SUGARS?|FLOURS?|SALTS?|MARINADES?|GRAVY|GRAVIES|BROTHS?|STOCKS?|PICKLES?|RELISH|RELISHES|ICING|FROSTING|DECORATIONS?|TOPPINGS?|ALCOHOL|WINES?|BEERS?|LIQUORS?|COFFEE|TEAS?|WATER|SODAS?|JUICES?|DRINKS?|BEVERAGES?|BABY|INFANT|SUPPLEMENTS?|VITAMINS?)\\b'
           THEN 'other'
         WHEN UPPER(c.name) REGEXP '\\b(ICE CREAM|FROZEN YOGURT)\\b'
           THEN 'snack'
         WHEN UPPER(c.name) REGEXP '\\b(BREAKFAST|CEREALS?|GRANOLA|OATMEAL|OATS|PANCAKES?|WAFFLES?|YOGURTS?|YOGHURTS?|EGGS?)\\b'
           THEN 'breakfast'
         WHEN UPPER(c.name) REGEXP '\\b(SNACKS?|CHIPS?|CANDY|CANDIES|CHOCOLATES?|COOKIES?|CRACKERS?|BARS?|POPCORN|NUTS?|SEEDS?|DESSERTS?|PUDDINGS?|CAKES?|PASTRY|PASTRIES|DIPS?|FRUITS?|CHEESES?)\\b'
           THEN 'snack'
         WHEN UPPER(c.name) REGEXP '\\b(ENTREES?|DINNERS?|MEALS?|PIZZAS?|PASTA|RICE|SOUPS?|SANDWICH|SANDWICHES|BURGERS?|PATTIES|MEATS?|POULTRY|CHICKEN|TURKEY|BEEF|PORK|FISH|SEAFOOD|TOFU|BEANS?|VEGETABLES?|SALADS?|BREADS?|BUNS?|TORTILLAS?|GRAINS?|WRAPS?)\\b'
           THEN 'main'
         ELSE 'other'
       END
FROM (
  SELECT DISTINCT LEFT(TRIM(b.branded_food_category), 100) AS name
  FROM stg_valid_food v
  JOIN stg_branded_food b ON b.fdc_id = v.fdc_id
  WHERE TRIM(b.branded_food_category) <> ''
) AS c
ON DUPLICATE KEY UPDATE category_id = category_id;

-- @step Brands
-- brand.name uses a case-insensitive collation, so 'Kraft' and 'KRAFT' become one brand.
INSERT IGNORE INTO brand (name)
SELECT DISTINCT LEFT(TRIM(b.brand_owner), 255)
FROM stg_valid_food v
JOIN stg_branded_food b ON b.fdc_id = v.fdc_id
WHERE TRIM(b.brand_owner) <> '';

-- @step Foods
-- serving_g: only weight or volume units, 1 to 2,000 (ml is counted as grams, close enough for a portion)
INSERT INTO food (food_id, name, barcode, brand_id, category_id, ingredients, serving_g, household_serving)
SELECT v.fdc_id,
       LEFT(TRIM(f.description), 255),
       TRIM(b.gtin_upc),
       br.brand_id,
       c.category_id,
       NULLIF(TRIM(b.ingredients), ''),
       CASE WHEN UPPER(TRIM(b.serving_size_unit)) IN ('G', 'GRM', 'GM', 'ML', 'MLT')
             AND TRIM(b.serving_size) REGEXP '^[0-9]+(\\.[0-9]+)?$'
             AND CAST(TRIM(b.serving_size) AS DECIMAL(10,2)) BETWEEN 1 AND 2000
            THEN ROUND(CAST(TRIM(b.serving_size) AS DECIMAL(10,2)), 1)
       END,
       NULLIF(LEFT(TRIM(b.household_serving_fulltext), 100), '')
FROM stg_valid_food v
JOIN stg_food f         ON f.fdc_id = v.fdc_id
JOIN stg_branded_food b ON b.fdc_id = v.fdc_id
LEFT JOIN brand br      ON br.name = LEFT(TRIM(b.brand_owner), 255)
LEFT JOIN category c    ON c.name  = LEFT(TRIM(b.branded_food_category), 100);

-- @step Nutrients per 100 g
INSERT INTO food_nutrient (food_id, nutrient_id, amount_per_100g)
SELECT k.fdc_id, k.nutrient_id, ROUND(k.amount, 3)
FROM stg_food_nutrient_kept k
JOIN food f ON f.food_id = k.fdc_id;

-- @step Tags derived from the name and the ingredients
-- The name counts too: single-ingredient products (e.g. CHICKEN BREASTS) often have no ingredient list.
-- Exception phrases are removed first, as whole words (e.g. ALMOND MILK is not milk, but it still counts
-- for nuts; GOAT MILK keeps its MILK because OAT MILK only matches at a word boundary).
INSERT INTO food_tag (food_id, tag_id)
SELECT x.food_id, r.tag_id
FROM (
  SELECT food_id, UPPER(CONCAT_WS(' ', name, ingredients)) AS text
  FROM food
) AS x
JOIN stg_tag_rule r
  ON REGEXP_LIKE(
       IF(r.exceptions IS NULL,
          x.text,
          REGEXP_REPLACE(x.text, CONCAT('\\b(', r.exceptions, ')\\b'), ' ')),
       r.pattern);

-- @step Tags derived from the category
-- Many single-ingredient products have no ingredient list and a name the keyword rules miss
-- (SWORDFISH STEAKS, BISON PATTIES), but their USDA category is clear. INSERT IGNORE keeps tags already found above.
-- A category can give more than one tag ('Canned Fish and Meat'). Substitutes and plant-based categories give none.
INSERT IGNORE INTO food_tag (food_id, tag_id)
SELECT f.food_id, t.tag_id
FROM food f
JOIN category c ON c.category_id = f.category_id
JOIN tag t ON
     (t.name = 'fish'
      AND UPPER(c.name) REGEXP '\\b(FISH|SHELLFISH|SEAFOOD)\\b'
      AND UPPER(c.name) NOT REGEXP '\\b(SUBSTITUTES?|VEGETARIAN|VEGAN|PLANT)\\b')
  OR (t.name = 'meat'
      AND UPPER(c.name) REGEXP '\\b(MEATS?|POULTRY|CHICKEN|TURKEY|BEEF|PORK|SAUSAGES?|HOT ?DOGS?|BACON|JERKY|FRANKFURTERS?)\\b'
      AND UPPER(c.name) NOT REGEXP '\\b(SUBSTITUTES?|VEGETARIAN|VEGAN|PLANT|MEATLESS)\\b')
  OR (t.name = 'milk'
      AND UPPER(c.name) REGEXP '\\b(CHEESES?|YOGURTS?|YOGHURTS?|ICE CREAM|MILK|DAIRY|BUTTER|CREAMS?)\\b'
      AND UPPER(c.name) NOT REGEXP '\\b(SUBSTITUTES?|ALTERNATIVES?|PLANT|NON-?DAIRY|NUTS?|SEEDS?|PEANUT|KETCHUP)\\b');

-- @step Drop staging tables
DROP TABLE stg_food, stg_branded_food, stg_food_nutrient,
           stg_kept_food, stg_food_nutrient_kept, stg_valid_food, stg_tag_rule;

-- @step Update index statistics
ANALYZE TABLE brand, category, food, food_nutrient, food_tag;
