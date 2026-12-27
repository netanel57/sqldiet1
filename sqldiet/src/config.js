require('dotenv').config();

const config = {
  port: Number(process.env.PORT) || 3000,
  db: {
    host: process.env.DB_HOST || 'localhost',
    port: Number(process.env.DB_PORT) || 3306,
    user: process.env.DB_USER || 'root',
    password: process.env.DB_PASSWORD || '',
    database: process.env.DB_NAME || 'sqldiet',
  },
  sessionSecret: process.env.SESSION_SECRET || 'dev-only-secret',
  // Ready-made food data (scripts/load-data.js). Used only when data/sqldiet-food-data.sql.gz is not there yet.
  dataUrl: process.env.DATA_URL
    || 'https://github.com/netanel57/sqldiet1/releases/download/data-2026-10-29/sqldiet-food-data.sql.gz',
  // Same for the NHANES survey people behind "you vs people like you"
  surveyDataUrl: process.env.SURVEY_DATA_URL
    || 'https://github.com/netanel57/sqldiet1/releases/download/data-nhanes-2021-2023/sqldiet-survey-data.sql.gz',
};

module.exports = config;
