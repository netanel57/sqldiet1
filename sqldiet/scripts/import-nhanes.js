// Loads the NHANES survey people into person, person_intake, survey_food and survey_food_nutrient.
//
// Usage:  npm run import-nhanes -- /path/to/nhanes_csv_folder
//
// The CSV folder is made by scripts/nhanes_to_csv.py (it reads the CDC .xpt files).
// Needs: the tables from 01_schema.sql, the nutrient rows from 02_lookups.sql,
// and local_infile on the MySQL server (the Docker setup has it).
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('../src/config');

// Parents before children, so every foreign key already has its parent row
const FILES = [
  { file: 'survey_food.csv',          table: 'survey_food',          columns: 'food_code, description' },
  { file: 'survey_food_nutrient.csv', table: 'survey_food_nutrient', columns: 'food_code, nutrient_id, amount_per_100g' },
  { file: 'person.csv',               table: 'person',               columns: 'person_id, gender, age, weight_kg, height_cm, bmi' },
  { file: 'person_intake.csv',        table: 'person_intake',        columns: 'person_id, line_no, food_code, grams' },
];

async function main() {
  const csvDir = process.argv[2];
  if (!csvDir) {
    console.error('Usage: npm run import-nhanes -- /path/to/nhanes_csv_folder');
    process.exit(1);
  }

  const conn = await mysql.createConnection({
    ...config.db,
    infileStreamFactory: (filePath) => fs.createReadStream(filePath),
  });

  try {
    const [[{ people }]] = await conn.query('SELECT COUNT(*) AS people FROM person');
    if (people > 0) throw new Error('The person table already has data.');

    // One transaction: if a file fails, nothing stays half loaded
    await conn.beginTransaction();
    for (const { file, table, columns } of FILES) {
      const [res] = await conn.query(
        `LOAD DATA LOCAL INFILE ? INTO TABLE ${table}
         FIELDS TERMINATED BY ',' OPTIONALLY ENCLOSED BY '"'
         LINES TERMINATED BY '\\n'
         IGNORE 1 LINES
         (${columns})`,
        [path.resolve(csvDir, file)]
      );
      console.log(`${table.padEnd(22)} ${res.affectedRows.toLocaleString()} rows, ${res.warningStatus} warnings`);
    }
    await conn.commit();
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(`\nImport failed: ${err.message}`);
  process.exit(1);
});
