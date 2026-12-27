# CLAUDE.md

Guidance for Claude Code when working in this repository.

## What this project is

SQLdiet is a university course project (Bar-Ilan, databases course) built by Netanel and Eilon.
It is a personal nutrition web app on top of a MySQL database filled with real data from
USDA FoodData Central (Branded Foods). A user answers a short questionnaire, gets a daily
calorie and protein target, and (in later stages) searches real products, logs meals and gets
suggestions that respect their allergies, diet style and dislikes.

The course grades the **database work** first: schema design, complex queries, indexing,
transactions and performance analysis. The web app exists to use the database in a meaningful way.

## Course requirements that drive every decision

Keep these in mind when adding features. They come from the official project spec.

- **MySQL 8** on the course server (the final project must be installed on the course VM, no external hosting).
  `EXPLAIN ANALYZE` needs MySQL 8.0.18+. CTEs and window functions need MySQL 8.
- **At least 100,000 rows of real data, and all of it must actually be used by the app.**
  `food` (~450K rows) and `food_nutrient` (~4M rows) cover this. Every nutrient row must be
  reachable from some feature (e.g. a product page that shows all 9 nutrients).
- **At least 6 meaningful tables** with proper PKs, FKs and UNIQUE constraints. We have 13.
- **Meaningful table and field names, correct types and lengths, no redundancy.**
- **At least 5 complex queries that combine 3+ tables** (nesting, UNION, GROUP BY). The complexity
  must be justified by a real feature, not artificial.
- **Updates must be correct and use transactions where needed.**
- **Performance analysis of at least 2 complex queries** (`EXPLAIN ANALYZE`, with and without indexes,
  alternative formulations).
- **Use the DB where possible instead of application code.** Derived values belong in SQL (views, queries),
  not in JavaScript.
- **Code must be modular:** DB access, business logic and UI are separate layers.
- Documentation (user manual + software docs incl. query analysis) is required at the end.

## Stack

- Node.js 18+, Express, `mysql2/promise`, `express-session`, `bcryptjs`, `dotenv`.
- Frontend: plain HTML, CSS and vanilla JavaScript served from `public/`. **No React, no build step.**
  This is a deliberate choice so installation on the course VM is just `npm install && npm start`.
- UI language is **Hebrew, RTL**. Product data from USDA is in English.

## Running locally

```bash
docker compose up -d --build             # MySQL 8.4 + app; first start loads the food data by itself
```
Without Docker:
```bash
mysql -u root -p < sql/01_schema.sql     # drops and recreates all tables
mysql -u root -p < sql/02_lookups.sql    # goal, tag, nutrient reference rows
mysql -u root -p < sql/03_views.sql      # user_current_weight, user_daily_target
cp .env.example .env                     # then set DB credentials
npm install
npm run load-data                        # food + survey tables from data/*.sql.gz (downloads DATA_URL / SURVEY_DATA_URL if missing)
npm start                                # http://localhost:3000
```

Food data has two paths. `npm run load-data` loads the ready dump (47 MB gz, ~30 s, one transaction).
`npm run import` rebuilds from the USDA CSVs (~4 min); after changing import rules run it, then
`npm run export-data` and upload the new dump to a GitHub Release (and update `DATA_URL`). The CSVs and `data/`
are never committed. The local Docker DB has real accounts: **never run `docker compose down -v` or
`01_schema.sql` against it without asking**; change data in place instead.

`01_schema.sql` drops existing tables. Never run it against a database with data you want to keep.
A database from before the survey tables is upgraded in place with `sql/08_upgrade_survey.sql`, then `npm run load-data`.
Its definitions repeat `01_schema.sql` and `03_views.sql`: change both together.

## Layout

```
server.js                     Express app: JSON body, session, routes, static files, error handler
src/config.js                 Reads .env
src/db.js                     Connection pool, query(), withTransaction(work)
src/repositories/             ALL SQL lives here. One file per area (user, lookup, food, meal)
src/services/                 Business logic and input validation. Throws AppError(status, message, field)
src/routes/                   Thin HTTP handlers: call a service, return JSON, pass errors to next()
src/middleware/               requireAuth (session check), errorHandler (AppError -> JSON)
public/                       HTML pages, css/style.css, js/ (api.js helper + one script per page)
sql/                          Schema, lookup data, views, USDA import (04, 05). Future: query analysis
scripts/import-usda.js        Loads the USDA CSVs into staging and runs the SQL transform
scripts/check-nhanes.js       Compares person_daily_intake with the CDC's own daily totals (DR1TOT_L). Read-only
scripts/load-data.js          Loads the ready food and survey dumps into empty tables (Docker runs it with --if-empty on start)
scripts/export-data.sh        Writes the food and survey tables to data/sqldiet-food-data.sql.gz and data/sqldiet-survey-data.sql.gz
```

### Layering rules

- Routes never contain SQL. Services never build HTTP responses. Repositories never validate user input.
- Writes that touch more than one table go through `db.withTransaction(async (conn) => ...)`,
  and repository write functions receive `conn` as their first argument.
- Always use parameterized queries (`?` placeholders). Never interpolate user input into SQL.
- User-facing error messages are in Hebrew. Throw `AppError` with a `field` when the error belongs
  to a specific form field, so the frontend can highlight it.

## Database schema (13 tables)

Food data, imported from USDA:

| Table | Purpose | Notes |
|---|---|---|
| `food` | One product, ~420K rows | `food_id` = USDA `fdc_id`. `barcode` UNIQUE (nullable for future generic foods). FULLTEXT on `name`. `serving_g` + `household_serving` from the label |
| `brand` | Manufacturer | From `brand_owner`, stored once |
| `category` | Product category | `suitable_meal` ENUM: breakfast / main / snack / other. Only ready-to-eat categories get a meal; `other` = never suggested |
| `nutrient` | The 9 nutrients we keep | `nutrient_id` = USDA id. `daily_limit` + `limit_type` (max / min / none) |
| `food_nutrient` | Amount per 100 g, ~4M rows | PK (food_id, nutrient_id). Index (nutrient_id, amount_per_100g) |
| `tag` | milk, gluten, egg, nuts, soy, fish, meat | |
| `food_tag` | Which tags a product has | Derived from `ingredients` at import time |

Users, created by the app:

| Table | Purpose | Notes |
|---|---|---|
| `app_user` | Account and fixed body data | `password_hash` (bcrypt). Weight is NOT stored here |
| `goal` | cut / bulk / maintain | `daily_kcal_adjustment`, `protein_g_per_kg` |
| `user_avoided_tag` | Tags the user does not eat | Covers both allergies and diet style |
| `user_disliked_keyword` | Free-text dislikes, stored UPPERCASE | Matched against product name/ingredients |
| `weight_log` | Weight history | PK (user_id, log_date). Current weight = latest row |
| `meal_log` | What was eaten, grams, date, meal_type | Surrogate PK `log_id` (same food can repeat in a day). Index (user_id, log_date) |

USDA nutrient ids used: 1008 Energy (kcal), 1003 Protein, 1004 Total fat, 1005 Carbohydrate,
2000 Sugars, 1093 Sodium (mg), 1079 Fiber, 1258 Saturated fat, 1253 Cholesterol (mg).

### Design decisions (be ready to defend these, keep them consistent)

- **Derived values are never stored.** Age, BMR, TDEE, daily target and meal calories are computed in SQL.
  That is why we store `birth_date` (not age) and `grams` (not calories).
- **Views:** `user_current_weight` (latest weigh-in per user) and `user_daily_target`
  (Mifflin-St Jeor BMR x activity_factor + goal adjustment, floor of 1,200 kcal, protein = weight x g/kg).
- **One tag mechanism for allergies and diet style.** Diet styles map to tags in `userService.DIET_TAGS`:
  pescatarian = meat, vegetarian = meat + fish, vegan = meat + fish + milk + egg.
- **Naming:** singular table names, snake_case fields, units in field names (`height_cm`, `amount_per_100g`).
  `app_user` instead of `user` to avoid the reserved word. `category.suitable_meal` vs `meal_log.meal_type`
  are intentionally different names because they mean different things.
- `ON DELETE CASCADE` on everything that belongs to a user, so deleting a user cleans up after them.
- CHECK constraints on height, activity factor, weight and grams.

## Data import (tested on the real CSVs, December 2026)

Run: `npm run import -- /path/to/FoodData_Central_csv_2026-10-29` (needs `SET GLOBAL local_infile = 1;`
and an empty `food` table). `scripts/import-usda.js` only reads CSV headers and runs `LOAD DATA`;
all cleaning lives in `sql/04_import_staging.sql` (staging tables + tag keyword rules in `stg_tag_rule`)
and `sql/05_import_transform.sql` (dedupe by barcode, macro consistency filter, categories with
`suitable_meal`, brands, foods, nutrients, tags). `nutrient.csv` is not loaded: our 9 ids are in `02_lookups.sql`.
First real run (about 4 minutes in Docker): 21,136 brands, 347 categories, 422,791 foods,
~3.6M food_nutrient rows. The macro consistency filter drops about 30K of the 453K products with all four macros.

Source: FoodData Central "Full Download" CSV (October 2026), folder `FoodData_Central_csv_2026-10-29`.
Only 4 files are used: `food.csv`, `branded_food.csv`, `food_nutrient.csv` (1.8 GB), `nutrient.csv`.

Known facts from exploring the data:
- 2,010,212 branded rows in `food.csv` (`data_type = "branded_food"`), because products appear in
  several historical versions. Keeping only the highest `fdc_id` per `gtin_upc` leaves **466,727** products,
  of which **453,249** have all four macros.
- `food_nutrient.csv` is long format (one row per product per nutrient). Filter to the 9 nutrient ids and
  to the kept products while importing.
- Some USDA rows are inconsistent (e.g. a mustard with 100 g protein per 100 g). Drop rows where
  `protein*4 + carbs*4 + fat*9` differs from the label kcal by more than 20%.
- Exclude categories that do not belong in a meal plan (sauces, spices, oils, baking) from suggestions,
  not from the table.

Plan: load into staging tables with `LOAD DATA LOCAL INFILE` (needs `local_infile` enabled), then
`INSERT ... SELECT` into the real tables, then drop staging. Prefer doing transformation in SQL over
Python/Node, since the course rewards using the DB. Provide a single script that rebuilds the DB from
the CSVs, because the final project must be installed on the course VM.

Tag derivation: keyword table per tag (e.g. milk: MILK, CREAM, CHEESE, BUTTER, WHEY, CASEIN, YOGURT;
meat: BEEF, CHICKEN, PORK, TURKEY, HAM, BACON, LAMB, SAUSAGE, GELATIN, LARD), matched on whole words
with `REGEXP` against the product **name + ingredients** (single-ingredient products like CHICKEN BREASTS
often have no ingredient list), plus an exceptions list removed first as whole words (`\b(...)\b`, otherwise
OAT MILK would eat the MILK in GOAT MILK). A second step adds fish / meat / milk tags from the **category name**
(Frozen Fish & Seafood, Other Meats, Cheese...), skipping substitute and plant-based categories, because no keyword
list catches every SWORDFISH STEAKS or BISON PATTIES. When in doubt we over-tag: hiding a vegan product is better
than showing chicken to a vegan (COCONUT MILK, ALMOND MILK, OAT MILK, BUTTERNUT, BEEFSTEAK TOMATO).
Ambiguous ingredients (plain STOCK, NATURAL FLAVORS) are not tagged. The app should show a note that
people with allergies must always check the product label.

## Roadmap

Done (stage 3 starting point):
- Schema, lookups, views
- Registration questionnaire (4 steps, single transaction), login/logout with sessions
- Dashboard with daily target and how it was computed
- USDA import, run and verified on the real data
- Product search (FULLTEXT on `food.name`, filtered by avoided tags and disliked keywords), inside the meal dialog
- Meal log: dialog per meal (add/remove), dashboard ring and meters from `mealRepository.getIntakeVsTarget`
  (planned complex query 1). The browser sends its local date, so "today" follows the user's clock

- "What should I eat now?" (planned complex query 2, `suggestionRepository`): one card at a time in the meal dialog.
  Meal budget = `MEAL_SHARE` of the target minus what is logged (`getMealBudget`). Candidates: category fits the meal,
  label serving fills 25-100% of the budget, `NOT EXISTS` on avoided tags / disliked keywords / eaten today,
  score = protein share of kcal + fit - sugar/sodium penalties, `ROW_NUMBER() OVER (PARTITION BY category_id)` for variety.
  The browser walks the batch and sends `skipFoods` / `skipCategories` for the next one
- Dashboard: meal log is the big card next to Today; avoided tags and dislikes are editable in place

Next:
1. Product page showing all 9 nutrients vs daily limits
2. Healthier swap, weekly report (days over a nutrient limit), weight progress vs intake, brand comparison

### Planned complex queries (map each one to a screen)

1. Home: today's intake vs target (`app_user`, `goal`, `weight_log`, `meal_log`, `food_nutrient`). **Done**
2. **Done:** "What to eat now": nested `NOT IN` / `NOT EXISTS` on avoided tags, disliked keywords and foods already eaten
   today, plus a subquery for the remaining budget
3. Healthier swap: correlated subquery, same category, lower sugar/sodium than the current product
4. Weekly report: `GROUP BY log_date, nutrient` + `HAVING SUM(...) > daily_limit`
5. Progress: weekly weight change joined with weekly average kcal (two derived tables)
6. Brand comparison: brands above their category's average protein density (derived table of averages)

Performance analysis candidates: query 2 (the suggestion query scans every product of a meal type; compare with
and without the category / serving filters, `NOT EXISTS` vs `LEFT JOIN ... IS NULL`), query 3 (correlated subquery vs JOIN, index on
`food_nutrient(nutrient_id, amount_per_100g)`) and query 4 (index on `meal_log(user_id, log_date)`).
Product search is also a good demo: `LIKE '%x%'` vs FULLTEXT `MATCH ... AGAINST`.

### Possible later addition

NHANES 2021-2023 (CDC): real people with body measures (`BMX_L`, `DEMO_L`) and one-day food recalls
(`DR1IFF_L`, ~100K rows) whose food codes are FNDDS foods, which are part of the same FoodData Central
download. Would add `person` and `person_intake` tables for "you vs people like you" comparisons.
Kept separate from `app_user` on purpose. Not started.

### Bonus idea

An automatic one-day menu builder in SQL (window functions: rank candidates per meal slot by closeness to
the protein ratio target, then pick one). Fits the "interesting algorithms" bonus. Only after core features work.

## Conventions for the UI

- Dark theme, colors defined as CSS variables in `public/css/style.css` (navy background, emerald accent).
  Reuse existing classes (`card`, `choice`, `chip`, `btn`, `pill`, `stat`) before adding new ones.
- Every page is RTL (`<html lang="he" dir="rtl">`). Wrap English product names and SQL-ish text in an
  element with `class="ltr"` or `direction: ltr` so bidi does not scramble it.
- Fetch data through `public/js/api.js` (`api(path, { method, body })`). Labels for goals, tags and activity
  levels are in `LABELS` in the same file.
- Keep user-facing text short and natural Hebrew.

## Testing

There is no automated test suite yet. Before committing a feature, run the full flow in a browser:
register (all 4 steps), dashboard, logout, login with a wrong and a right password. When queries change,
check them directly in MySQL first, and keep the SQL used for performance analysis in `sql/`.
