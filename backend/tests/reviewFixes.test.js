// Regression tests for the fixes from the 0.53 review (lead handling, code
// quality, security).
jest.mock('../src/models/integrations', () => ({
  ...jest.requireActual('../src/models/integrations'),
  runIntegration: jest.fn(),
}));

const request = require('supertest');
const bcrypt = require('bcryptjs');
const { randomUUID: uuid } = require('crypto');
const { createTestApp } = require('./setup');
const { runIntegration } = require('../src/models/integrations');
const { processDueDeliveries, retryDelivery } = require('../src/models/deliveryQueue');
const { visibleSteps } = require('../src/utils/conditions');
const { sanitizeCss } = require('../src/utils/sanitizeCss');

function getDb() {
  return require('../src/models/db').getDb();
}

function seedUser(email = 'owner@test.com', role = 'admin') {
  const userId = uuid();
  getDb().prepare('INSERT INTO users (id, email, password_hash, role) VALUES (?, ?, ?, ?)')
    .run(userId, email, bcrypt.hashSync('ownerpass1234', 4), role);
  return userId;
}

function seedForm(userId, steps, slug = 'review-form') {
  const formId = uuid();
  getDb().prepare('INSERT INTO forms (id, user_id, title, slug, steps, published) VALUES (?, ?, ?, ?, ?, 1)')
    .run(formId, userId, 'Review form', slug, JSON.stringify(steps));
  return formId;
}

async function login(app, email = 'owner@test.com') {
  const res = await request(app).post('/api/auth/login').send({ email, password: 'ownerpass1234' });
  return res.headers['set-cookie'];
}

describe('chained conditions', () => {
  // B shows if A = yes; C (required) shows if B = x.
  const steps = [
    { id: 'a', key: 'a', type: 'yesno', label: 'A' },
    { id: 'b', key: 'b', type: 'text', label: 'B', condition: { field: 'a', op: 'equals', value: 'yes' } },
    { id: 'c', key: 'c', type: 'text', label: 'C', required: true, condition: { field: 'b', op: 'equals', value: 'x' } },
  ];

  it('ignores the stale answer of a step hidden by an earlier one', () => {
    // A = no hides B; B's old answer "y" must not decide C.
    const ids = visibleSteps(steps, { a: 'no', b: 'y' }).map(s => s.id);
    expect(ids).toEqual(['a', 'c']);
  });

  it('compares a numeric condition value as text', () => {
    const rated = [
      { id: 'r', key: 'r', type: 'rating' },
      { id: 'q', key: 'q', type: 'text', condition: { field: 'r', op: 'equals', value: 5 } },
    ];
    expect(visibleSteps(rated, { r: 5 }).map(s => s.id)).toEqual(['r', 'q']);
    expect(visibleSteps(rated, { r: 3 }).map(s => s.id)).toEqual(['r']);
  });
});

describe('delivery queue claims', () => {
  function seedDelivery(status, extra = {}) {
    const db = getDb();
    const userId = seedUser();
    const formId = seedForm(userId, [{ id: 'f1', type: 'text', label: 'Name' }]);
    db.prepare("INSERT INTO integrations (id, form_id, type, enabled, config) VALUES ('int-1', ?, 'webhook', 1, '{}')").run(formId);
    db.prepare("INSERT INTO submissions (id, form_id, data, metadata) VALUES ('sub-1', ?, ?, '{}')").run(formId, extra.data || '{"f1":"x"}');
    db.prepare(
      `INSERT INTO integration_deliveries (id, form_id, integration_id, submission_id, type, status, next_attempt_at, updated_at)
       VALUES ('d1', ?, 'int-1', 'sub-1', 'webhook', ?, datetime('now', '-1 minute'), ${extra.updatedAt || "datetime('now')"})`
    ).run(formId, status);
    return formId;
  }

  beforeEach(() => runIntegration.mockReset());

  it('never re-sends a delivered lead on a manual retry', async () => {
    seedDelivery('success');
    await expect(retryDelivery(getDb(), 'd1')).rejects.toMatchObject({ code: 'not_retryable' });
    expect(runIntegration).not.toHaveBeenCalled();
  });

  it('retries a dead delivery once', async () => {
    seedDelivery('dead');
    runIntegration.mockResolvedValueOnce(undefined);
    const row = await retryDelivery(getDb(), 'd1');
    expect(row.status).toBe('success');
    expect(runIntegration).toHaveBeenCalledTimes(1);
  });

  it('picks up a delivery left pending by a crash', async () => {
    seedDelivery('pending', { updatedAt: "datetime('now', '-15 minutes')" });
    runIntegration.mockResolvedValueOnce(undefined);
    await processDueDeliveries(getDb());
    expect(getDb().prepare("SELECT status FROM integration_deliveries WHERE id = 'd1'").get().status).toBe('success');
  });

  it('leaves a fresh pending delivery to the attempt in flight', async () => {
    seedDelivery('pending');
    await processDueDeliveries(getDb());
    expect(runIntegration).not.toHaveBeenCalled();
  });

  it('marks an unreadable submission dead instead of stalling the sweep', async () => {
    seedDelivery('retrying', { data: '{not json' });
    await processDueDeliveries(getDb());
    const row = getDb().prepare("SELECT status, last_error FROM integration_deliveries WHERE id = 'd1'").get();
    expect(row).toMatchObject({ status: 'dead', last_error: 'Stored submission is unreadable' });
  });
});

describe('routes', () => {
  let app;
  beforeAll(() => { app = createTestApp(); });

  it('does not let a user delete another form\'s integration history', async () => {
    const db = getDb();
    const ownerId = seedUser();
    const otherId = seedUser('other@test.com', 'user');
    const ownersForm = seedForm(ownerId, [{ id: 'f1', type: 'text' }], 'owner-form');
    const othersForm = seedForm(otherId, [{ id: 'f1', type: 'text' }], 'other-form');
    db.prepare("INSERT INTO integrations (id, form_id, type, enabled, config) VALUES ('int-a', ?, 'webhook', 1, '{}')").run(ownersForm);
    db.prepare("INSERT INTO submissions (id, form_id, data, metadata) VALUES ('sub-a', ?, '{}', '{}')").run(ownersForm);
    db.prepare("INSERT INTO integration_deliveries (id, form_id, integration_id, submission_id, type, status) VALUES ('d-a', ?, 'int-a', 'sub-a', 'webhook', 'retrying')").run(ownersForm);

    const cookie = await login(app, 'other@test.com');
    const res = await request(app).delete(`/api/integrations/${othersForm}/int-a`).set('Cookie', cookie);
    expect(res.status).toBe(404);
    expect(db.prepare('SELECT COUNT(*) AS n FROM integration_deliveries').get().n).toBe(1);
  });

  it('refuses a cross-site state change on a session, but not a same-origin one', async () => {
    seedUser();
    const cookie = await login(app);
    const crossSite = await request(app).post('/api/forms').set('Cookie', cookie).set('Sec-Fetch-Site', 'same-site').send({ title: 'x' });
    expect(crossSite.status).toBe(403);
    expect(crossSite.body.code).toBe('cross_site');
    const sameOrigin = await request(app).post('/api/forms').set('Cookie', cookie).set('Sec-Fetch-Site', 'same-origin').send({ title: 'x' });
    expect(sameOrigin.status).toBe(201);
    const read = await request(app).get('/api/forms').set('Cookie', cookie).set('Sec-Fetch-Site', 'cross-site');
    expect(read.status).toBe(200);
  });

  it('refuses a Sheets integration with a non-service-account key', async () => {
    const userId = seedUser();
    const formId = seedForm(userId, [{ id: 'f1', type: 'text' }]);
    const cookie = await login(app);
    const res = await request(app).post(`/api/integrations/${formId}`).set('Cookie', cookie).send({
      type: 'google_sheets',
      config: { mode: 'service_account', spreadsheet_id: 'x', credentials_json: { type: 'external_account', credential_source: { file: '/etc/passwd' } } },
    });
    expect(res.status).toBe(400);
    expect(res.body.error).toMatch(/service-account/);
  });

  it('caps the size of an answer and of an upload', async () => {
    const userId = seedUser();
    seedForm(userId, [
      { id: 'name', type: 'text', label: 'Name' },
      { id: 'cv', type: 'file-upload', label: 'CV', maxSizeMB: 1 },
    ], 'size-form');
    const huge = await request(app).post('/api/public/form/size-form/submit').send({ data: { name: 'x'.repeat(200000) } });
    expect(huge.status).toBe(413);

    const bigFile = Buffer.alloc(2 * 1024 * 1024).toString('base64');
    const upload = await request(app).post('/api/public/form/size-form/submit')
      .send({ data: { name: 'Ada', cv: { name: 'cv.pdf', type: 'application/pdf', size: 1, data: `data:application/pdf;base64,${bigFile}` } } });
    expect(upload.status).toBe(413);

    const notAFile = await request(app).post('/api/public/form/size-form/submit').send({ data: { name: 'Ada', cv: 'x'.repeat(50) } });
    expect(notAFile.status).toBe(400);

    const ok = await request(app).post('/api/public/form/size-form/submit')
      .send({ data: { name: 'Ada', cv: { name: 'cv.pdf', type: 'application/pdf', size: 3, data: 'data:application/pdf;base64,AAAA' } } });
    expect(ok.status).toBe(201);
  });

  it('exports a UTF-8 CSV with a byte-order mark and a UTC time column', async () => {
    const userId = seedUser();
    const formId = seedForm(userId, [{ id: 'name', type: 'text', label: 'Name' }]);
    getDb().prepare("INSERT INTO submissions (id, form_id, data, metadata) VALUES ('s1', ?, ?, '{}')").run(formId, JSON.stringify({ name: 'Müller' }));
    const cookie = await login(app);
    const res = await request(app).get(`/api/submissions/${formId}/export`).set('Cookie', cookie).buffer(true).parse((r, cb) => {
      const chunks = [];
      r.on('data', c => chunks.push(c));
      r.on('end', () => cb(null, Buffer.concat(chunks)));
    });
    expect(res.headers['content-type']).toMatch(/charset=utf-8/);
    expect([...res.body.subarray(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const text = res.body.toString('utf8');
    expect(text).toContain('"Submitted At (UTC)"');
    expect(text).toContain('Müller');
  });

  it('offers only the UTM values of the tab being looked at', async () => {
    const userId = seedUser();
    const formId = seedForm(userId, [{ id: 'name', type: 'text' }]);
    const db = getDb();
    db.prepare("INSERT INTO submissions (id, form_id, data, metadata, status) VALUES ('ok1', ?, '{}', ?, 'ok')").run(formId, JSON.stringify({ utm_source: 'google' }));
    db.prepare("INSERT INTO submissions (id, form_id, data, metadata, status) VALUES ('sp1', ?, '{}', ?, 'spam')").run(formId, JSON.stringify({ utm_source: 'bot' }));
    const cookie = await login(app);
    const ok = await request(app).get(`/api/submissions/${formId}/filters`).set('Cookie', cookie);
    expect(ok.body.values.utm_source).toEqual(['google']);
    const spam = await request(app).get(`/api/submissions/${formId}/filters?status=spam`).set('Cookie', cookie);
    expect(spam.body.values.utm_source).toEqual(['bot']);
  });
});

describe('custom CSS sanitizer', () => {
  it('strips escaped url(), image-set() and @font-face, and keeps ordinary CSS', () => {
    expect(sanitizeCss('.a{background:\\75 rl(https://t.example/x)}')).not.toMatch(/\\/);
    expect(sanitizeCss('.a{background:image-set("https://t.example/x" 1x)}')).not.toMatch(/t\.example/);
    expect(sanitizeCss('.a{background:-webkit-image-set("https://t.example/x" 1x)}')).not.toMatch(/t\.example/);
    expect(sanitizeCss('@font-face{font-family:x;src:url(https://t.example/f.woff)}')).not.toMatch(/t\.example/);
    expect(sanitizeCss('uurl(x)rl(https://t.example/x)')).not.toMatch(/url\(/);
    expect(sanitizeCss('.btn { color: #fff; border-radius: 8px; }')).toBe('.btn { color: #fff; border-radius: 8px; }');
  });
});
