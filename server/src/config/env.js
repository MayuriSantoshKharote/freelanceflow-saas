const path = require('node:path');
const dotenv = require('dotenv');

dotenv.config({ path: path.resolve(__dirname, '../../.env') });

const PORT = Number(process.env.PORT || 4000);
const DATABASE_URL = process.env.DATABASE_URL || 'file:./dev.db';
const JWT_SECRET = process.env.JWT_SECRET;
const CLIENT_ORIGIN = process.env.CLIENT_ORIGIN || 'http://localhost:5173';
const NODE_ENV = process.env.NODE_ENV || 'development';
const IS_PROD = NODE_ENV === 'production';
const COOKIE_NAME = 'ff_token';

if (!JWT_SECRET || JWT_SECRET.length < 16) {
  throw new Error('JWT_SECRET must be set and at least 16 characters long.');
}

module.exports = {
  PORT,
  DATABASE_URL,
  JWT_SECRET,
  CLIENT_ORIGIN,
  NODE_ENV,
  IS_PROD,
  COOKIE_NAME,
};
