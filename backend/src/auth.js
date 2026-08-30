'use strict';

/**
 * Minimal password hashing for the demo's new account/login feature.
 *
 * Still a DISPOSABLE DEMO backend (see the README security notice), but now
 * that real people type a real password into it, storing it as plaintext in
 * the database would be careless even for a throwaway prototype - so this
 * uses Node's built-in `crypto.scrypt` (zero npm dependency, same spirit as
 * the rest of this backend) with a random salt per account and a
 * constant-time comparison on verify.
 *
 * This is NOT a production-grade auth system: there is no password reset,
 * no rate limiting on login attempts, and no session/cookie management -
 * just enough real hashing that a copy of the demo database file (or a
 * screenshot of it) doesn't hand out anyone's actual password.
 */

const crypto = require('node:crypto');

const KEY_LENGTH = 64;

function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, KEY_LENGTH).toString('hex');
  return { hash, salt };
}

function verifyPassword(password, hash, salt) {
  const candidate = crypto.scryptSync(password, salt, KEY_LENGTH);
  const stored = Buffer.from(hash, 'hex');
  if (candidate.length !== stored.length) {
    return false;
  }
  return crypto.timingSafeEqual(candidate, stored);
}

module.exports = { hashPassword, verifyPassword };
