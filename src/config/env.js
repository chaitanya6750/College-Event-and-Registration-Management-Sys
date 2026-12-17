const crypto = require('crypto');
const path = require('path');
require('dotenv').config({ path: path.resolve(process.cwd(), '.env') });

const NODE_ENV = process.env.NODE_ENV || 'development';
const fallbackSecret = crypto.randomBytes(32).toString('hex');
const JWT_SECRET =
  process.env.JWT_SECRET ||
  (NODE_ENV === 'test' ? 'test-jwt-secret-key-32-chars-minimum!' : NODE_ENV === 'production' ? '' : fallbackSecret);

if (NODE_ENV === 'production' && JWT_SECRET.length < 32) {
  throw new Error('JWT_SECRET must be set to at least 32 characters in production.');
}

module.exports = {
  PORT: Number(process.env.PORT) || 4000,
  NODE_ENV,
  JWT_SECRET,
  JWT_EXPIRES_IN: process.env.JWT_EXPIRES_IN || '2h',
  COOKIE_SECURE: process.env.COOKIE_SECURE === undefined ? NODE_ENV === 'production' : process.env.COOKIE_SECURE === 'true',
  DB_PATH: process.env.DB_PATH || path.resolve(process.cwd(), 'data', 'events.db'),
  BOOTSTRAP_ADMIN_NAME: process.env.BOOTSTRAP_ADMIN_NAME,
  BOOTSTRAP_ADMIN_EMAIL: process.env.BOOTSTRAP_ADMIN_EMAIL,
  BOOTSTRAP_ADMIN_PASSWORD: process.env.BOOTSTRAP_ADMIN_PASSWORD,
  BCRYPT_ROUNDS: NODE_ENV === 'test' ? 10 : 12,
  MAX_FAILED_LOGINS: 5,
  LOCKOUT_MINUTES: 15
};
