// Loads the ready-made food data (brand, category, food, food_nutrient, food_tag) into an empty database.
// This is the fast path: seconds instead of downloading 460 MB from USDA and running the 4-minute import.
// The full rebuild from the USDA CSVs is still `npm run import` (scripts/import-usda.js).
//
// Usage:
//   npm run load-data                      use data/sqldiet-food-data.sql.gz, download it first if it is missing
//   npm run load-data -- path/to/file.gz   use this file (e.g. copied to the course VM with scp)
//   node scripts/load-data.js --if-empty   Docker start-up: do nothing if there is data, never fail the start
//
// The whole file is loaded in one transaction, so if it stops halfway the food tables stay empty
// and the next run simply starts again.
const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const readline = require('readline');
const { pipeline } = require('stream/promises');
const { Readable } = require('stream');
const mysql = require('mysql2/promise');
const config = require('../src/config');

const DEFAULT_FILE = path.join(__dirname, '..', 'data', 'sqldiet-food-data.sql.gz');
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

async function main() {
  const conn = await mysql.createConnection(config.db);
  try {
    const [[{ foods }]] = await conn.query('SELECT COUNT(*) AS foods FROM food');
    if (foods > 0) {
      if (ifEmpty) return;
      throw new Error('The food table already has data. Rebuild with 01_schema.sql and 02_lookups.sql first.');
    }

    const file = fileArg ? path.resolve(fileArg) : DEFAULT_FILE;
    if (!fs.existsSync(file)) {
      if (fileArg) throw new Error(`File not found: ${file}`);
      await download(config.dataUrl, file);
    }

    console.log(`Loading ${path.basename(file)} (one transaction)`);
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
    }
    await conn.query('SET SESSION foreign_key_checks = 1, unique_checks = 1');
    await conn.query('ANALYZE TABLE brand, category, food, food_nutrient, food_tag');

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
  if (ifEmpty) {
    // On Docker start-up a missing download should not stop the app: it starts with empty food tables
    console.warn(`Food data was not loaded: ${err.message}`);
    console.warn('The app starts without products. Load them with: npm run load-data (see README)');
    process.exit(0);
  }
  console.error(`\nLoad failed: ${err.message}`);
  process.exit(1);
});
