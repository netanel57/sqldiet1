// Checks our nutrition calculation against the CDC's own numbers.
//
// The view person_daily_intake sums what each survey person ate (grams x amount per 100 g / 100).
// The CDC publishes the same daily totals in DR1TOT_L, so the two should agree for every person.
//
// Usage:  npm run check-nhanes -- /path/to/nhanes_csv_folder
//
// The folder is the output of scripts/nhanes_to_csv.py, made with DR1TOT_L.xpt in the xpt folder.
// Needs: the survey data in the database, and local_infile on the MySQL server.
// Changes nothing in the database: the CDC totals go into temporary tables that disappear at the end.
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('../src/config');

// "The same" allows for rounding: the CDC rounds every food, and we store grams to 0.1 and amounts per 100 g.
// A total matches if it is within 2% of the CDC's, or within a small fixed amount for very small totals.
const TOLERANCE_PCT = 2;
const TOLERANCE_MIN = { kcal: 5, g: 0.5, mg: 5 };
const SHOW = 20;

async function main() {
  const csvDir = process.argv[2];
  if (!csvDir) {
    console.error('Usage: npm run check-nhanes -- /path/to/nhanes_csv_folder');
    process.exit(1);
  }
  const file = path.resolve(csvDir, 'survey_total.csv');
  if (!fs.existsSync(file)) {
    throw new Error(`Missing ${file}. Put DR1TOT_L.xpt next to the other xpt files and run scripts/nhanes_to_csv.py again.`);
  }

  const conn = await mysql.createConnection({
    ...config.db,
    decimalNumbers: true,
    infileStreamFactory: (filePath) => fs.createReadStream(filePath),
  });

  try {
    const [[{ eaters }]] = await conn.query('SELECT COUNT(DISTINCT person_id) AS eaters FROM person_intake');
    if (!eaters) throw new Error('person_intake is empty. Load the survey data first (npm run load-data).');

    await conn.query(`
      CREATE TEMPORARY TABLE survey_total (
        person_id    INT UNSIGNED NOT NULL,
        nutrient_id  INT UNSIGNED NOT NULL,
        amount       DECIMAL(12,3) NOT NULL,
        PRIMARY KEY (person_id, nutrient_id)
      )`);
    await conn.query(
      `LOAD DATA LOCAL INFILE ? INTO TABLE survey_total
       FIELDS TERMINATED BY ',' LINES TERMINATED BY '\\n' IGNORE 1 LINES
       (person_id, nutrient_id, amount)`,
      [file]
    );

    // One row per person and nutrient: the CDC total next to ours. ours is NULL if we have no food for that person.
    await conn.query(`
      CREATE TEMPORARY TABLE total_check AS
      SELECT c.person_id, c.nutrient_id, c.cdc, c.ours,
             c.ours IS NOT NULL AND ABS(c.ours - c.cdc) <= GREATEST(
               c.cdc * ${TOLERANCE_PCT} / 100,
               CASE c.unit WHEN 'kcal' THEN ${TOLERANCE_MIN.kcal} WHEN 'mg' THEN ${TOLERANCE_MIN.mg} ELSE ${TOLERANCE_MIN.g} END
             ) AS is_match
      FROM (SELECT st.person_id, st.nutrient_id, n.unit, st.amount AS cdc, d.amount AS ours
            FROM survey_total st
            JOIN nutrient n ON n.nutrient_id = st.nutrient_id
            LEFT JOIN person_daily_intake d ON d.person_id = st.person_id AND d.nutrient_id = st.nutrient_id) AS c`);

    const [byNutrient] = await conn.query(`
      SELECT n.name, n.unit, COUNT(*) AS people, SUM(t.is_match) AS matching,
             ROUND(100 * AVG(t.is_match), 1) AS pct,
             ROUND(AVG(t.cdc), 1) AS avg_cdc, ROUND(AVG(t.ours), 1) AS avg_ours
      FROM total_check t
      JOIN nutrient n ON n.nutrient_id = t.nutrient_id
      GROUP BY n.nutrient_id, n.name, n.unit
      ORDER BY n.nutrient_id`);
    const [people] = await conn.query(`
      SELECT person_id, MIN(is_match) AS all_match, SUM(ours IS NULL) AS missing
      FROM total_check GROUP BY person_id`);
    const [[{ extra }]] = await conn.query(`
      SELECT COUNT(DISTINCT pi.person_id) AS extra
      FROM person_intake pi
      WHERE NOT EXISTS (SELECT 1 FROM survey_total st WHERE st.person_id = pi.person_id)`);
    const [bad] = await conn.query(`
      SELECT t.person_id, n.name, n.unit, t.cdc, t.ours, ROUND(t.ours - t.cdc, 1) AS diff
      FROM total_check t
      JOIN nutrient n ON n.nutrient_id = t.nutrient_id
      WHERE NOT t.is_match
      ORDER BY ABS(COALESCE(t.ours, 0) - t.cdc) / GREATEST(t.cdc, 1) DESC, t.person_id, n.nutrient_id`);

    if (!people.length) throw new Error('survey_total.csv has no rows to compare.');

    console.log(`Match = within ${TOLERANCE_PCT}% of the CDC total, or ${TOLERANCE_MIN.kcal} kcal / ${TOLERANCE_MIN.g} g / ${TOLERANCE_MIN.mg} mg\n`);
    console.table(byNutrient.map((r) => ({
      nutrient: `${r.name} (${r.unit})`, people: r.people, matching: r.matching, '%': r.pct,
      'CDC average': r.avg_cdc, 'our average': r.avg_ours,
    })));

    const allMatch = people.filter((p) => p.all_match).length;
    const noFood = people.filter((p) => p.missing > 0).length;
    console.log(`People checked: ${people.length.toLocaleString()}`);
    console.log(`  all 9 nutrients match: ${allMatch.toLocaleString()} (${((100 * allMatch) / people.length).toFixed(1)}%)`);
    console.log(`  something does not match: ${(people.length - allMatch).toLocaleString()}`);
    if (noFood) console.log(`  of those, no intake in our database: ${noFood.toLocaleString()}`);
    if (extra) console.log(`People in our database without a CDC total: ${extra.toLocaleString()}`);

    if (bad.length) {
      console.log(`\nThe biggest differences (${Math.min(SHOW, bad.length)} of ${bad.length.toLocaleString()}):`);
      console.table(bad.slice(0, SHOW));
      const out = path.resolve(csvDir, 'survey_total_mismatches.csv');
      const lines = bad.map((r) => [r.person_id, r.name, r.unit, r.cdc, r.ours === null ? '' : r.ours, r.diff === null ? '' : r.diff].join(','));
      fs.writeFileSync(out, `person_id,nutrient,unit,cdc,ours,diff\n${lines.join('\n')}\n`);
      console.log(`Full list: ${out}`);
    }
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(`\nCheck failed: ${err.message}`);
  process.exit(1);
});
