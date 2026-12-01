const path = require('path');

const ROOT = path.join(__dirname, '..');

module.exports = {
  ROOT,
  PORT: Number(process.env.PORT) || 3000,
  DB_PATH: process.env.DB_PATH
    ? path.resolve(ROOT, process.env.DB_PATH)
    : path.join(ROOT, 'data', 'creditos.db'),
  SCHEMA_PATH: path.join(ROOT, 'db', 'schema.sql'),
};
