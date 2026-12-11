// The spam filter's form start token: handed out with every public form load
// (GET /api/public/form/:slug) and sent back on submit, so the server knows the
// submission came through a form page and when that page was loaded — a bot
// posting straight to the submit endpoint has no token, one that loads and
// posts at once is too fast (utils/spamCheck.js). Stateless: `v1.<issued at,
// base36 ms>.<HMAC-SHA256(formId.issuedAt), base64url>`, signed with a subkey of
// ENCRYPTION_KEY, so it can't be forged or moved to another form, and needs no
// table. It is not a secret and not single-use; its age is what counts.

const crypto = require('crypto');
const { deriveKey } = require('./encryption');

let key = null;
function signingKey() {
  if (!key) key = deriveKey('form-start-token');
  return key;
}

function sign(formId, issuedAt) {
  return crypto.createHmac('sha256', signingKey()).update(`${formId}.${issuedAt}`).digest('base64url');
}

function issueStartToken(formId, now = Date.now()) {
  return `v1.${now.toString(36)}.${sign(formId, now)}`;
}

// → { ok: true, issuedAt } | { ok: false, reason: 'missing' | 'invalid' }
function verifyStartToken(formId, token, now = Date.now()) {
  if (typeof token !== 'string' || token === '') return { ok: false, reason: 'missing' };
  const parts = token.split('.');
  if (parts.length !== 3 || parts[0] !== 'v1' || !/^[0-9a-z]{1,12}$/.test(parts[1])) {
    return { ok: false, reason: 'invalid' };
  }
  const issuedAt = parseInt(parts[1], 36);
  // A little clock slack, nothing more: a token "from the future" is forged.
  if (!Number.isSafeInteger(issuedAt) || issuedAt > now + 60 * 1000) return { ok: false, reason: 'invalid' };
  const expected = Buffer.from(sign(formId, issuedAt));
  const given = Buffer.from(parts[2]);
  if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) {
    return { ok: false, reason: 'invalid' };
  }
  return { ok: true, issuedAt };
}

module.exports = { issueStartToken, verifyStartToken };
