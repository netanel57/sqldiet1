// Database access layer: one connection pool for the whole app.
const mysql = require('mysql2/promise');
const config = require('./config');

const pool = mysql.createPool({
  ...config.db,
  waitForConnections: true,
  connectionLimit: 10,
  dateStrings: true,      // DATE columns come back as 'YYYY-MM-DD' strings
  decimalNumbers: true,   // DECIMAL columns come back as numbers
});

// Runs a read query and returns the rows.
async function query(sql, params = []) {
  const [rows] = await pool.execute(sql, params);
  return rows;
}

// Runs `work(conn)` inside a transaction. Commits if it finishes, rolls back if it throws.
async function withTransaction(work) {
  const conn = await pool.getConnection();
  try {
    await conn.beginTransaction();
    const result = await work(conn);
    await conn.commit();
    return result;
  } catch (err) {
    await conn.rollback();
    throw err;
  } finally {
    conn.release();
  }
}

module.exports = { pool, query, withTransaction };
