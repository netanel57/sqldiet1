// Loads the ready-made data into an empty database. There are two files, each one checked and loaded on its own:
//   food    brand, category, food, food_nutrient, food_tag
//   survey  survey_food, survey_food_nutrient, person, person_intake (CDC NHANES, "you vs people like you")
// This is the fast path: seconds instead of downloading 460 MB from USDA and running the 4-minute import.
// The full rebuild from the raw files is still `npm run import` and `npm run import-nhanes`.
//
// Usage:
//   npm run load-data                      load both files from data/, download the ones that are missing
//   npm run load-data -- path/to/file.gz   load only this file (e.g. copied to the course VM with scp)
//   node scripts/load-data.js --if-empty   Docker start-up: load only what is empty, never fail the start
//
// Each file is loaded in one transaction, so if it stops halfway its tables stay empty
// and the next run simply starts again. Tables that already have data are never changed.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const readline = require('readline');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');
const mysql = require('mysql2/promise');
const config = require('../src/config');

const DATA_DIR = path.join(__dirname, '..', 'data');
const DATASETS = [
  {
    name: 'Food data',
    file: 'sqldiet-food-data.sql.gz',
    url: config.dataUrl,
    checkTable: 'food',      // a row here means that the dataset is already loaded
    tables: ['brand', 'category', 'food', 'food_nutrient', 'food_tag'],
  },
  {
    name: 'Survey data',
    file: 'sqldiet-survey-data.sql.gz',
    url: config.surveyDataUrl,
    checkTable: 'person',
    tables: ['survey_food', 'survey_food_nutrient', 'person', 'person_intake'],
  },
];
const ifEmpty = process.argv.includes('--if-empty');
const fileArg = process.argv.slice(2).find((a) => !a.startsWith('--'));

async function download(url, target) {
  console.log(`Downloading ${url}`);
  const res = await fetch(url);
  if (!res.ok) throw new Error(`Download failed: HTTP ${res.status} (is the release public?)`);
  fs.mkdirSync(path.dirname(target), { recursive: true });
  const tmp = `${target}.download`;
  await pipeline(Readable.fromWeb(res.body), fs.createWriteStream(tmp));
  fs.renameSync(tmp, target);
  console.log(`Saved ${(fs.statSync(target).size / 1024 / 1024).toFixed(0)} MB to ${path.relative(process.cwd(), target)}`);
}

// mysqldump writes one statement per line (strings have their newlines escaped),
// so the file is read line by line and every complete statement is run on its own.
async function loadFile(conn, file) {
  const total = fs.statSync(file).size;
  const raw = fs.createReadStream(file);
  const lines = readline.createInterface({ input: raw.pipe(zlib.createGunzip()), crlfDelay: Infinity });

  let statement = '';
  let count = 0;
  let lastReport = 0;
  for await (const line of lines) {
    if (!statement && (line === '' || line.startsWith('--'))) continue;
    statement += statement ? `\n${line}` : line;
    if (!line.endsWith(';')) continue;
    await conn.query(statement);
    statement = '';
    count++;
    const pct = Math.floor((raw.bytesRead / total) * 100);
    if (pct >= lastReport + 10) {
      lastReport = pct - (pct % 10);
      console.log(`  ${lastReport}%`);
    }
  }
  if (statement.trim()) throw new Error('The file ends in the middle of a statement, it may be cut off');
  return count;
}

// Loads one dataset. Returns false if its tables already have data.
async function loadDataset(conn, dataset, givenFile) {
  const { name, checkTable, tables } = dataset;
  const [filled] = await conn.query(`SELECT 1 FROM ${checkTable} LIMIT 1`);
  if (filled.length) return false;

  const file = givenFile || path.join(DATA_DIR, dataset.file);
  if (!fs.existsSync(file)) {
    if (givenFile) throw new Error(`File not found: ${file}`);
    await download(dataset.url, file);
  }

  console.log(`${name}: loading ${path.basename(file)} (one transaction)`);
  const start = Date.now();
  await conn.query('SET SESSION foreign_key_checks = 0, unique_checks = 0');
  await conn.beginTransaction();
  try {
    const statements = await loadFile(conn, file);
    await conn.commit();
    console.log(`  ${statements.toLocaleString()} statements in ${((Date.now() - start) / 1000).toFixed(0)}s`);
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    await conn.query('SET SESSION foreign_key_checks = 1, unique_checks = 1');
  }
  await conn.query(`ANALYZE TABLE ${tables.join(', ')}`);

  for (const table of tables) {
    const [[{ n }]] = await conn.query(`SELECT COUNT(*) AS n FROM ${table}`);
    console.log(`  ${table.padEnd(20)} ${Number(n).toLocaleString()}`);
  }
  return true;
}

function explain(err) {
  return err.code === 'ER_NO_SUCH_TABLE'
    ? `${err.message}. On a database from before the survey tables, run sql/08_upgrade_survey.sql first (see README)`
    : err.message;
}

async function main() {
  // A given file is recognized by its name; any other name is taken as a food data file
  const given = fileArg && path.resolve(fileArg);
  const chosen = given
    ? [DATASETS.find((d) => d.file === path.basename(given)) || DATASETS[0]]
    : DATASETS;

  const conn = await mysql.createConnection(config.db);
  const failed = [];
  try {
    for (const dataset of chosen) {
      // One dataset that cannot be loaded does not stop the other one
      try {
        const loaded = await loadDataset(conn, dataset, given);
        if (!loaded && !ifEmpty) console.log(`${dataset.name}: already in the database, skipped`);
      } catch (err) {
        console.error(`${dataset.name} was not loaded: ${explain(err)}`);
        failed.push(dataset.name);
      }
    }
  } finally {
    await conn.end();
  }
  if (failed.length) throw new Error(`not loaded: ${failed.join(', ')}`);
}

main().catch((err) => {
  if (ifEmpty) {
    // On Docker start-up a missing download should not stop the app: it starts with those tables empty
    console.warn(`Data loading is not complete: ${err.message}`);
    console.warn('The app starts without this data. Load it with: npm run load-data (see README)');
    process.exit(0);
  }
  console.error(`\nLoad failed: ${err.message}`);
  process.exit(1);
});
