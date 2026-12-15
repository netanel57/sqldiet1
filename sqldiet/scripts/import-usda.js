// Rebuilds the food tables from the USDA FoodData Central CSV download.
//
// Usage:  npm run import -- /path/to/FoodData_Central_csv_2026-10-29
//
// Needs: a fresh schema (01_schema.sql + 02_lookups.sql), and local_infile enabled on the MySQL server
// (SET GLOBAL local_infile = 1; as root). All cleaning and transformation happens in SQL
// (sql/04_import_staging.sql and sql/05_import_transform.sql). This script only loads the raw CSVs.
const fs = require('fs');
const path = require('path');
const mysql = require('mysql2/promise');
const config = require('../src/config');

const SQL_DIR = path.join(__dirname, '..', 'sql');

// Which CSV columns go into which staging table. Other columns in the file are skipped.
// The column order is read from each file's header, so a changed USDA column order still works.
const FILES = [
  { file: 'food.csv', table: 'stg_food', columns: ['fdc_id', 'data_type', 'description'] },
  {
    file: 'branded_food.csv',
    table: 'stg_branded_food',
    columns: [
      'fdc_id', 'brand_owner', 'gtin_upc', 'ingredients', 'branded_food_category',
      'serving_size', 'serving_size_unit', 'household_serving_fulltext',
    ],
  },
  { file: 'food_nutrient.csv', table: 'stg_food_nutrient', columns: ['fdc_id', 'nutrient_id', 'amount'] },
];

// Reads only the first line of the file (the CSV files are up to 1.8 GB).
function readHeader(filePath) {
  const fd = fs.openSync(filePath, 'r');
  const buf = Buffer.alloc(64 * 1024);
  const bytes = fs.readSync(fd, buf, 0, buf.length, 0);
  fs.closeSync(fd);

  const head = buf.toString('utf8', 0, bytes);
  const end = head.indexOf('\n');
  if (end < 0) throw new Error(`${filePath}: no header line found`);
  const crlf = head[end - 1] === '\r';
  const raw = head.slice(0, crlf ? end - 1 : end);

  const names = raw
    .replace(/^﻿/, '')
    .split(',')
    .map((n) => n.trim().replace(/^"|"$/g, ''));
  return { names, crlf };
}

// Builds a LOAD DATA statement that maps the wanted columns by name and skips the rest.
function buildLoadStatement({ table, columns }, header) {
  const missing = columns.filter((c) => !header.names.includes(c));
  if (missing.length) throw new Error(`${table}: CSV is missing columns ${missing.join(', ')}`);

  const list = header.names.map((n) => (columns.includes(n) ? `@${n}` : '@skip')).join(', ');
  const set = columns.map((c) => `${c} = NULLIF(TRIM(TRAILING '\\r' FROM @${c}), '')`).join(', ');
  const lineEnd = header.crlf ? '\\r\\n' : '\\n';

  return `LOAD DATA LOCAL INFILE ? INTO TABLE ${table}
    CHARACTER SET utf8mb4
    FIELDS TERMINATED BY ',' OPTIONALLY ENCLOSED BY '"' ESCAPED BY ''
    LINES TERMINATED BY '${lineEnd}'
    IGNORE 1 LINES
    (${list})
    SET ${set}`;
}

// Splits a SQL file into steps at "-- @step <label>" markers.
function readSteps(fileName) {
  const text = fs.readFileSync(path.join(SQL_DIR, fileName), 'utf8');
  return text
    .split(/^-- @step /m)
    .slice(1)
    .map((chunk) => {
      const newline = chunk.indexOf('\n');
      return { label: chunk.slice(0, newline).trim(), sql: chunk.slice(newline + 1) };
    });
}

async function timed(label, work) {
  const start = Date.now();
  process.stdout.write(`- ${label} ... `);
  const result = await work();
  console.log(`${((Date.now() - start) / 1000).toFixed(1)}s`);
  return result;
}

async function main() {
  const csvDir = process.argv[2];
  if (!csvDir) {
    console.error('Usage: npm run import -- /path/to/FoodData_Central_csv_folder');
    process.exit(1);
  }
  for (const { file } of FILES) {
    if (!fs.existsSync(path.join(csvDir, file))) throw new Error(`Missing ${file} in ${csvDir}`);
  }

  const conn = await mysql.createConnection({
    ...config.db,
    multipleStatements: true,
    infileStreamFactory: (filePath) => fs.createReadStream(filePath),
  });

  try {
    const [[{ localInfile }]] = await conn.query('SELECT @@GLOBAL.local_infile AS localInfile');
    if (!localInfile) {
      throw new Error('local_infile is off on the MySQL server. Run as root: SET GLOBAL local_infile = 1;');
    }

    const [[{ foods }]] = await conn.query('SELECT COUNT(*) AS foods FROM food');
    if (foods > 0) {
      throw new Error('The food table already has data. Rebuild with 01_schema.sql and 02_lookups.sql first.');
    }

    console.log('Creating staging tables');
    await conn.query(fs.readFileSync(path.join(SQL_DIR, '04_import_staging.sql'), 'utf8'));

    console.log('Loading CSV files');
    for (const spec of FILES) {
      const filePath = path.resolve(csvDir, spec.file);
      const header = readHeader(filePath);
      const [res] = await timed(spec.file, () => conn.query(buildLoadStatement(spec, header), [filePath]));
      console.log(`  ${res.affectedRows.toLocaleString()} rows, ${res.warningStatus} warnings`);
    }

    console.log('Transforming');
    // Foreign keys are satisfied by construction (every insert joins on the parent table).
    await conn.query('SET SESSION foreign_key_checks = 0');
    for (const step of readSteps('05_import_transform.sql')) {
      await timed(step.label, () => conn.query(step.sql));
    }
    await conn.query('SET SESSION foreign_key_checks = 1');

    const [counts] = await conn.query(`
      SELECT 'brand' AS tbl, COUNT(*) AS n FROM brand
      UNION ALL SELECT 'category', COUNT(*) FROM category
      UNION ALL SELECT 'food', COUNT(*) FROM food
      UNION ALL SELECT 'food_nutrient', COUNT(*) FROM food_nutrient
      UNION ALL SELECT 'food_tag', COUNT(*) FROM food_tag`);
    console.log('Done:');
    for (const { tbl, n } of counts) console.log(`  ${tbl.padEnd(14)} ${Number(n).toLocaleString()}`);
  } finally {
    await conn.end();
  }
}

main().catch((err) => {
  console.error(`\nImport failed: ${err.message}`);
  process.exit(1);
});
