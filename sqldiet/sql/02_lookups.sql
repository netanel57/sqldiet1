-- Fixed reference data
USE sqldiet;

INSERT INTO goal (goal_id, name, daily_kcal_adjustment, protein_g_per_kg) VALUES
  (1, 'cut',      -400, 2.0),
  (2, 'bulk',      300, 1.8),
  (3, 'maintain',    0, 1.6);

INSERT INTO tag (tag_id, name) VALUES
  (1, 'milk'), (2, 'gluten'), (3, 'egg'), (4, 'nuts'),
  (5, 'soy'),  (6, 'fish'),   (7, 'meat');

-- Daily limits follow the FDA Daily Values for a 2,000 kcal diet.
-- For sugars the 50 g limit is the guideline for added sugars, applied here to total sugars.
INSERT INTO nutrient (nutrient_id, name, unit, daily_limit, limit_type) VALUES
  (1008, 'Energy',        'kcal', NULL,    'none'),
  (1003, 'Protein',       'g',    NULL,    'none'),
  (1004, 'Total fat',     'g',    78.00,   'max'),
  (1005, 'Carbohydrate',  'g',    NULL,    'none'),
  (2000, 'Sugars',        'g',    50.00,   'max'),
  (1093, 'Sodium',        'mg',   2300.00, 'max'),
  (1079, 'Fiber',         'g',    28.00,   'min'),
  (1258, 'Saturated fat', 'g',    20.00,   'max'),
  (1253, 'Cholesterol',   'mg',   300.00,  'max');
