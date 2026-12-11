const express = require('express');
const cookieParser = require('cookie-parser');
const cors = require('cors');
const path = require('path');
const fs = require('fs');

jest.setTimeout(10000);

// Production hashes at bcrypt cost 12 (~300 ms each in pure JS); the suite
// logs in hundreds of times, so it hashes at the minimum instead.
process.env.BCRYPT_ROUNDS = '10';

// Most suites post straight to the submit endpoint with throwaway answers
// (a@b.de, no start token) to test something else; the spam filter would hold
// all of those. tests/spamProtection.test.js turns it back on.
process.env.OPENFLOW_SPAM_FILTER = 'off';

function setupTestDb() {
  const testDbPath = path.join(__dirname, '../data/test.db');
  if (fs.existsSync(testDbPath)) {
    fs.unlinkSync(testDbPath);
  }
  
  process.env.DB_PATH = testDbPath;
  
  const { resetDb, initDb } = require('../src/models/db');
  resetDb();
  initDb();
  
  return require('../src/models/db').getDb();
}

beforeAll(() => {
  setupTestDb();
});

beforeEach(() => {
  require('../src/models/rateLimit').resetRateLimits();
  const { getDb } = require('../src/models/db');
  const db = getDb();
  db.pragma('foreign_keys = OFF');
  db.exec('DELETE FROM integration_deliveries');
  db.exec('DELETE FROM integration_delivery_log');
  db.exec('DELETE FROM slug_history');
  db.exec('DELETE FROM analytics_events');
  db.exec('DELETE FROM submissions');
  db.exec('DELETE FROM integrations');
  db.exec('DELETE FROM api_tokens');
  db.exec('DELETE FROM audit_log');
  db.exec('DELETE FROM sessions');
  db.exec('DELETE FROM trusted_devices');
  db.exec('DELETE FROM auth_challenges');
  db.exec('DELETE FROM login_failures');
  db.exec('DELETE FROM forms');
  db.exec('DELETE FROM users');
  db.pragma('foreign_keys = ON');
});

function createTestApp() {
  const app = express();
  app.use(cors({ origin: true, credentials: true }));
  app.use(express.json({ limit: '50mb' }));
  app.use(cookieParser());

  const authRoutes = require('../src/routes/auth');
  const formRoutes = require('../src/routes/forms');
  const submissionRoutes = require('../src/routes/submissions');
  const publicRoutes = require('../src/routes/public');
  const integrationRoutes = require('../src/routes/integrations');
  const analyticsRoutes = require('../src/routes/analytics');
  const settingsRoutes = require('../src/routes/settings');
  const adminRoutes = require('../src/routes/admin');

  app.use('/api/auth', authRoutes);
  app.use('/api/forms', formRoutes);
  app.use('/api/submissions', submissionRoutes);
  app.use('/api/public', publicRoutes);
  app.use('/api/integrations', integrationRoutes);
  app.use('/api/analytics', analyticsRoutes);
  app.use('/api/settings', settingsRoutes);
  app.use('/api/admin', adminRoutes);

  app.all('/api/*', (req, res) => {
    res.status(404).json({ error: 'API endpoint not found' });
  });
  app.use(require('../src/middleware/errorHandler').errorHandler);

  return app;
}

function getCookies(res) {
  const setCookie = res.headers['set-cookie'];
  if (!setCookie) return {};
  const cookies = {};
  setCookie.forEach(c => {
    const [name] = c.split('=');
    cookies[name] = c;
  });
  return cookies;
}

// "Sudo mode": backup/restore, user management and minting API tokens need
// the password re-entered on the session first (POST
// /api/auth/confirm-password, see reauth.test.js). Suites that exercise those
// actions for their own sake confirm right after logging in. `who` is a
// cookie (header value or set-cookie array) or a supertest agent.
async function confirmPassword(app, who, password) {
  const request = require('supertest');
  const req = who && typeof who.post === 'function'
    ? who.post('/api/auth/confirm-password')
    : request(app).post('/api/auth/confirm-password').set('Cookie', who);
  const res = await req.send({ password });
  if (res.status !== 200) throw new Error(`confirm-password failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res;
}

module.exports = { createTestApp, getCookies, confirmPassword };
