jest.mock('../src/models/integrations', () => ({
  ...jest.requireActual('../src/models/integrations'),
  runIntegration: jest.fn(),
}));
jest.mock('../src/models/calon', () => ({
  ...jest.requireActual('../src/models/calon'),
  submitCalonBooking: jest.fn(),
}));

const request = require('supertest');
const bcrypt = require('bcryptjs');
const { randomUUID: uuid } = require('crypto');
const { createTestApp } = require('./setup');
const { encrypt } = require('../src/models/encryption');
const { runIntegration } = require('../src/models/integrations');
const { submitCalonBooking } = require('../src/models/calon');
const { processDueCalonBookings } = require('../src/models/calonBooking');
const { issueStartToken, verifyStartToken } = require('../src/models/formStartToken');
const {
  assessSubmission, spamFilterEnabled, emailReasons, phoneReasons, nameReasons, textReasons, choiceReasons,
} = require('../src/utils/spamCheck');

function getDb() {
  return require('../src/models/db').getDb();
}

const STEPS = [
  { id: 'f_name', key: 'name', type: 'text', label: 'Name', autocomplete: 'name', required: true },
  { id: 'f_email', key: 'email', type: 'email', label: 'Email' },
  { id: 'f_phone', key: 'phone', type: 'phone', label: 'Phone' },
  { id: 'f_size', key: 'size', type: 'select', label: 'Size', options: ['Small', 'Large'] },
  { id: 'f_msg', key: 'message', type: 'textarea', label: 'Message' },
];
const CLEAN = {
  f_name: 'Anna Müller',
  f_email: 'anna.mueller@gmx.de',
  f_phone: '+49 171 4829163',
  f_size: 'Large',
  f_msg: 'Please call me in the afternoon.',
};

function seed({ steps = STEPS, endScreen = {} } = {}) {
  const db = getDb();
  const userId = uuid();
  const formId = uuid();
  db.prepare('INSERT INTO users (id, email, password_hash, role) VALUES (?, ?, ?, ?)')
    .run(userId, 'owner@test.com', bcrypt.hashSync('ownerpass', 10), 'user');
  db.prepare('INSERT INTO forms (id, user_id, title, slug, steps, end_screen, published) VALUES (?, ?, ?, ?, ?, ?, 1)')
    .run(formId, userId, 'Lead form', 'spam-form', JSON.stringify(steps), JSON.stringify(endScreen));
  return formId;
}

function addWebhook(formId) {
  getDb().prepare('INSERT INTO integrations (id, form_id, type, enabled, config) VALUES (?, ?, ?, 1, ?)')
    .run(uuid(), formId, 'webhook', encrypt(JSON.stringify({ url: 'https://hooks.example.com/lead' })));
}

// A token from a form page loaded `secondsAgo` seconds ago.
const tokenFor = (formId, secondsAgo = 10) => issueStartToken(formId, Date.now() - secondsAgo * 1000);

function row(id) {
  const r = getDb().prepare('SELECT * FROM submissions WHERE id = ?').get(id);
  return { ...r, metadata: JSON.parse(r.metadata), data: JSON.parse(r.data) };
}
const deliveries = (id) => getDb().prepare('SELECT * FROM integration_deliveries WHERE submission_id = ?').all(id);

async function login(app) {
  const res = await request(app).post('/api/auth/login').send({ email: 'owner@test.com', password: 'ownerpass' });
  return res.headers['set-cookie'];
}

async function waitFor(fn) {
  for (let i = 0; i < 100; i++) {
    if (fn()) return;
    await new Promise(r => setTimeout(r, 10));
  }
  throw new Error('condition not met');
}

describe('spam filter', () => {
  let app;
  beforeAll(() => { app = createTestApp(); });
  beforeEach(() => {
    process.env.OPENFLOW_SPAM_FILTER = 'on';
    runIntegration.mockReset();
    runIntegration.mockResolvedValue({ message: 'HTTP 200' });
    submitCalonBooking.mockReset();
  });
  afterAll(() => { process.env.OPENFLOW_SPAM_FILTER = 'off'; });

  describe('start token', () => {
    it('round-trips and is bound to its form', () => {
      const formId = uuid();
      const token = issueStartToken(formId, 1_000_000);
      expect(verifyStartToken(formId, token, 1_005_000)).toEqual({ ok: true, issuedAt: 1_000_000 });
      expect(verifyStartToken(uuid(), token)).toEqual({ ok: false, reason: 'invalid' });
      expect(verifyStartToken(formId, undefined)).toEqual({ ok: false, reason: 'missing' });
      expect(verifyStartToken(formId, 'v1.zz.abc')).toEqual({ ok: false, reason: 'invalid' });
      // Tampering with the timestamp breaks the signature.
      const [v, , sig] = token.split('.');
      expect(verifyStartToken(formId, `${v}.${(500_000).toString(36)}.${sig}`, 1_005_000).ok).toBe(false);
      // A token issued in the future is forged.
      expect(verifyStartToken(formId, issueStartToken(formId, Date.now() + 10 * 60 * 1000)).ok).toBe(false);
    });

    it('comes with every public form load', async () => {
      const formId = seed();
      const res = await request(app).get('/api/public/form/spam-form');
      expect(verifyStartToken(formId, res.body.form.startToken).ok).toBe(true);
    });
  });

  describe('checks', () => {
    it('lets ordinary real-looking leads through', () => {
      const ok = (data, steps = STEPS) => assessSubmission({ steps, data, token: { ok: true, issuedAt: Date.now() - 30_000 } });
      expect(ok(CLEAN)).toEqual({ spam: false, reasons: [] });
      for (const email of ['max.mustermann.consulting@web.de', 'info@mueller-bau.de', 'j.smith@outlook.com', 'kontakt@test-labor.de', 'ana@proton.me']) {
        expect(emailReasons(email)).toEqual([]);
      }
      for (const phone of ['0171 4829163', '+43 664 1234 58', '030 3000000', '+1 (415) 555-0132', '0049 89 12 34 05 6']) {
        expect(phoneReasons(phone)).toEqual([]);
      }
      for (const name of ['Max Weber', 'Na Li', 'Ed', 'Jo-Anne O\'Neil', 'Max', 'Wertz', 'Uwe', 'Ertl']) {
        expect(nameReasons(name)).toEqual([]);
      }
      expect(textReasons({ type: 'textarea' }, 'See https://a.de and https://b.de')).toEqual([]);
      expect(textReasons({ type: 'text' }, 'I <3 your product')).toEqual([]);
    });

    it('flags fake contact data', () => {
      expect(emailReasons('someone@mailinator.com')).toEqual(['disposable_email']);
      expect(emailReasons('x@sub.yopmail.com')).toEqual(['disposable_email']);
      expect(emailReasons('anna@example.com')).toEqual(['placeholder_email']);
      expect(emailReasons('test@gmail.com')).toEqual(['placeholder_email']);
      expect(emailReasons('a@b.test')).toEqual(['placeholder_email']);
      expect(emailReasons('anna@gmail.con')).toEqual(['email_typo']);
      expect(emailReasons('anna@gmial.com')).toContain('email_typo');
      for (const phone of ['12345', '0000000000', '+49 171 1234567', '0151 9876543', '01010101', '12121212']) {
        expect(phoneReasons(phone)).toEqual(['fake_phone']);
      }
      for (const name of ['asdf', 'Test', 'Max Mustermann', 'aaaa', 'qwertz', 'xxx', 'sdfghj', 'yxcv']) {
        expect(nameReasons(name)).toEqual(['fake_name']);
      }
      expect(nameReasons('Cheap pills https://spam.example')).toEqual(['link_in_name']);
      expect(textReasons({ type: 'text' }, 'hi <a href="x">click</a>')).toEqual(['html_in_text']);
      expect(textReasons({ type: 'textarea' }, '[url=http://x]x[/url]')).toEqual(['html_in_text']);
      expect(textReasons({ type: 'textarea' }, 'http://a http://b www.c.de')).toEqual(['links_in_text']);
    });

    it('flags choice answers the form never offered, allowing one "Other" answer', () => {
      expect(choiceReasons({ type: 'select', options: ['A', 'B'] }, 'C')).toEqual(['invalid_choice']);
      expect(choiceReasons({ type: 'select', options: [{ value: 'a', label: 'A' }] }, 'a')).toEqual([]);
      expect(choiceReasons({ type: 'yes-no' }, 'maybe')).toEqual(['invalid_choice']);
      const multi = { type: 'multi-select', options: ['A', 'B'] };
      expect(choiceReasons(multi, ['A', 'X'])).toEqual(['invalid_choice']);
      expect(choiceReasons({ ...multi, allowOther: true }, ['A', 'My own'])).toEqual([]);
      expect(choiceReasons({ ...multi, allowOther: true }, ['X', 'Y'])).toEqual(['invalid_choice']);
    });

    it('flags bot signals', () => {
      const base = { steps: STEPS, data: CLEAN };
      expect(assessSubmission({ ...base, honeypot: 'http://x', token: { ok: true, issuedAt: 0 } }).reasons).toContain('honeypot');
      expect(assessSubmission({ ...base, token: { ok: false, reason: 'missing' } }).reasons).toEqual(['no_token']);
      expect(assessSubmission({ ...base, token: { ok: false, reason: 'invalid' } }).reasons).toEqual(['bad_token']);
      expect(assessSubmission({ ...base, token: { ok: true, issuedAt: Date.now() - 1000 } }).reasons).toEqual(['too_fast']);
      expect(assessSubmission({ ...base, token: { ok: true, issuedAt: Date.now() - 25 * 3600 * 1000 } }).reasons).toEqual(['token_expired']);
    });

    it('can be switched off per form and globally', () => {
      expect(spamFilterEnabled({})).toBe(true);
      expect(spamFilterEnabled({ spam: { enabled: false } })).toBe(false);
      process.env.OPENFLOW_SPAM_FILTER = 'off';
      expect(spamFilterEnabled({})).toBe(false);
    });
  });

  describe('POST /api/public/form/:slug/submit', () => {
    it('stores and forwards a clean submission as before', async () => {
      const formId = seed();
      addWebhook(formId);
      const res = await request(app).post('/api/public/form/spam-form/submit')
        .send({ data: CLEAN, startToken: tokenFor(formId), hp: '' });
      expect(res.status).toBe(201);
      expect(row(res.body.id).status).toBe('ok');
      expect(row(res.body.id).metadata.spam).toBeUndefined();
      await waitFor(() => deliveries(res.body.id).length === 1);
    });

    it.each([
      ['a filled honeypot', (formId) => ({ data: CLEAN, startToken: tokenFor(formId), hp: 'https://spam.example' }), 'honeypot'],
      ['no start token', () => ({ data: CLEAN }), 'no_token'],
      ['a submit right after loading', (formId) => ({ data: CLEAN, startToken: tokenFor(formId, 1) }), 'too_fast'],
      ['a disposable e-mail', (formId) => ({ data: { ...CLEAN, f_email: 'lead@10minutemail.com' }, startToken: tokenFor(formId) }), 'disposable_email'],
      ['a made-up phone', (formId) => ({ data: { ...CLEAN, f_phone: '0123456789' }, startToken: tokenFor(formId) }), 'fake_phone'],
      ['an option the form does not offer', (formId) => ({ data: { ...CLEAN, f_size: 'XXL' }, startToken: tokenFor(formId) }), 'invalid_choice'],
    ])('holds %s as spam: 201, stored, nothing forwarded', async (_label, body, reason) => {
      const formId = seed();
      addWebhook(formId);
      const res = await request(app).post('/api/public/form/spam-form/submit').send(body(formId));
      expect(res.status).toBe(201);
      expect(res.body).toEqual({ ok: true, id: expect.any(String) });
      const stored = row(res.body.id);
      expect(stored.status).toBe('spam');
      expect(stored.metadata.spam.reasons).toContain(reason);
      await new Promise(r => setTimeout(r, 30));
      expect(deliveries(res.body.id)).toHaveLength(0);
      expect(runIntegration).not.toHaveBeenCalled();
    });

    it('does not book a held submission into calon', async () => {
      const formId = seed({ steps: [
        { id: 'when', type: 'date-timeslot', calon: { enabled: true, baseUrl: 'https://calon.example.com', resourceSlug: 'x' } },
        ...STEPS,
      ] });
      const res = await request(app).post('/api/public/form/spam-form/submit')
        .send({ data: { ...CLEAN, when: '2026-09-02 09:30', f_email: 'x@yopmail.com' }, startToken: tokenFor(formId) });
      expect(res.status).toBe(201);
      expect(row(res.body.id).status).toBe('spam');
      expect(submitCalonBooking).not.toHaveBeenCalled();
    });

    it('lets everything through on a form with the filter switched off', async () => {
      seed({ endScreen: { spam: { enabled: false } } });
      const res = await request(app).post('/api/public/form/spam-form/submit').send({ data: { ...CLEAN, f_email: 'test@example.com' } });
      expect(row(res.body.id).status).toBe('ok');
    });

    it('accepts disposable e-mails on a form that allows them, still checking the rest', async () => {
      const formId = seed({ endScreen: { spam: { allowDisposable: true } } });
      const ok = await request(app).post('/api/public/form/spam-form/submit')
        .send({ data: { ...CLEAN, f_email: 'lead@mailinator.com' }, startToken: tokenFor(formId) });
      expect(row(ok.body.id).status).toBe('ok');
      const held = await request(app).post('/api/public/form/spam-form/submit')
        .send({ data: { ...CLEAN, f_email: 'test@example.com' }, startToken: tokenFor(formId) });
      expect(row(held.body.id).status).toBe('spam');
    });
  });

  describe('admin API', () => {
    async function submitOneOfEach(formId) {
      const clean = await request(app).post('/api/public/form/spam-form/submit').send({ data: CLEAN, startToken: tokenFor(formId) });
      const spam = await request(app).post('/api/public/form/spam-form/submit').send({ data: CLEAN });
      return { cleanId: clean.body.id, spamId: spam.body.id };
    }

    it('lists, counts and exports real submissions only unless asked for spam', async () => {
      const formId = seed();
      const { cleanId, spamId } = await submitOneOfEach(formId);
      const cookie = await login(app);

      const list = await request(app).get(`/api/submissions/${formId}`).set('Cookie', cookie);
      expect(list.body.submissions.map(s => s.id)).toEqual([cleanId]);
      expect(list.body.total).toBe(1);
      expect(list.body.spamCount).toBe(1);

      const spam = await request(app).get(`/api/submissions/${formId}?status=spam`).set('Cookie', cookie);
      expect(spam.body.submissions.map(s => s.id)).toEqual([spamId]);
      expect(spam.body.submissions[0].metadata.spam.reasons).toEqual(['no_token']);

      const all = await request(app).get(`/api/submissions/${formId}?status=all`).set('Cookie', cookie);
      expect(all.body.total).toBe(2);

      const csv = await request(app).get(`/api/submissions/${formId}/export`).set('Cookie', cookie);
      expect(csv.text.split('\n')).toHaveLength(2); // header + the real one

      const forms = await request(app).get('/api/forms').set('Cookie', cookie);
      expect(forms.body.forms[0]).toEqual(expect.objectContaining({ submission_count: 1, spam_count: 1 }));
    });

    it('releases a held submission: status ok, forwarded, booked, audited — once', async () => {
      const formId = seed({ steps: [
        { id: 'when', type: 'date-timeslot', calon: { enabled: true, baseUrl: 'https://calon.example.com', resourceSlug: 'x' } },
        ...STEPS,
      ] });
      addWebhook(formId);
      const res = await request(app).post('/api/public/form/spam-form/submit')
        .send({ data: { ...CLEAN, when: '2026-09-02 09:30 Europe/Berlin' } });
      expect(row(res.body.id).status).toBe('spam');
      const cookie = await login(app);

      const release = await request(app).post(`/api/submissions/${formId}/${res.body.id}/release`).set('Cookie', cookie);
      expect(release.status).toBe(200);
      const stored = row(res.body.id);
      expect(stored.status).toBe('ok');
      expect(stored.metadata.spam.releasedAt).toEqual(expect.any(String));
      expect(stored.metadata.calonPending).toBe(true);
      await waitFor(() => deliveries(res.body.id).length === 1);
      expect(runIntegration).toHaveBeenCalledTimes(1);

      // The calon sweep books the slot it skipped.
      submitCalonBooking.mockResolvedValue({ accepted: true, bookingId: 'bk_9' });
      await processDueCalonBookings(getDb());
      expect(row(res.body.id).metadata.calonBookings.when).toEqual({ status: 'booked', bookingId: 'bk_9' });

      const audit = getDb().prepare("SELECT * FROM audit_log WHERE action = 'submission_released'").all();
      expect(audit).toHaveLength(1);

      const again = await request(app).post(`/api/submissions/${formId}/${res.body.id}/release`).set('Cookie', cookie);
      expect(again.status).toBe(409);
      expect(deliveries(res.body.id)).toHaveLength(1);
    });

    it("refuses to release another user's submission", async () => {
      const formId = seed();
      const { spamId } = await submitOneOfEach(formId);
      const otherId = uuid();
      getDb().prepare('INSERT INTO users (id, email, password_hash, role) VALUES (?, ?, ?, ?)')
        .run(otherId, 'other@test.com', bcrypt.hashSync('otherpass', 10), 'admin');
      const login2 = await request(app).post('/api/auth/login').send({ email: 'other@test.com', password: 'otherpass' });
      const res = await request(app).post(`/api/submissions/${formId}/${spamId}/release`).set('Cookie', login2.headers['set-cookie']);
      expect(res.status).toBe(404);
      expect(row(spamId).status).toBe('spam');
    });
  });
});
