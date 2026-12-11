const { Router } = require('express');
const { asyncHandler } = require('../middleware/errorHandler');
const { validateFormPayload } = require('../utils/formPayload');
const { prepareSteps } = require('../utils/fieldKeys');
const { getDb } = require('../models/db');
const { authMiddleware, isAdminUser } = require('../middleware/auth');
const { randomUUID: uuid } = require('crypto');
const { customAlphabet } = require('nanoid');
const { validateSlug } = require('../utils/slug');
const { validateSubdomain } = require('../utils/subdomain');
const { sanitizeCss } = require('../utils/sanitizeCss');

function sanitizeTheme(theme) {
  if (!theme || typeof theme !== 'object') return theme;
  if (typeof theme.customCss === 'string') {
    return { ...theme, customCss: sanitizeCss(theme.customCss) };
  }
  return theme;
}

const nanoid = customAlphabet('abcdefghijklmnopqrstuvwxyz0123456789', 8);
const router = Router();

// GTM container ids are interpolated into a raw <script> tag on the public
// form/embed pages, so any non-conforming value must be rejected server-side
// (client-side checks alone aren't enough — this is the actual trust boundary).
const GTM_ID_RE = /^GTM-[A-Z0-9]+$/;
function validateGtmId(gtm_id) {
  if (gtm_id === undefined || gtm_id === null || gtm_id === '') return { ok: true, value: '' };
  if (typeof gtm_id !== 'string' || !GTM_ID_RE.test(gtm_id)) {
    return { ok: false, error: 'GTM container ID must look like GTM-XXXXXXX' };
  }
  return { ok: true, value: gtm_id };
}

// The container is also third-party script on this origin (see
// routes/public.js), so only admins may set or change it. Anyone may remove
// one ('' — that only lowers the risk), and a value equal to the stored one
// passes, since the editor always sends the whole form back. Forms of
// non-admins that already have a container keep it.
function gtmIsSet(value) {
  return value !== undefined && value !== null && value !== '';
}
function gtmAdminOnly(res) {
  return res.status(403).json({
    code: 'gtm_admin_only',
    error: 'Only an admin can set or change a form\'s Google Tag Manager container.',
  });
}

router.use(authMiddleware);

// List forms
router.get('/', (req, res) => {
  const db = getDb();
  const forms = db.prepare(`
    SELECT id, title, slug, published, created_at, updated_at,
      (SELECT COUNT(*) FROM submissions WHERE form_id = forms.id AND status = 'ok') as submission_count,
      (SELECT COUNT(*) FROM submissions WHERE form_id = forms.id AND status = 'spam') as spam_count
    FROM forms WHERE user_id = ? ORDER BY updated_at DESC
  `).all(req.userId);
  res.json({ forms });
});

// Get single form
router.get('/:id', (req, res) => {
  const db = getDb();
  const form = db.prepare('SELECT * FROM forms WHERE id = ? AND user_id = ?').get(req.params.id, req.userId);
  if (!form) return res.status(404).json({ error: 'Form not found' });
  try {
    form.steps = JSON.parse(form.steps);
    form.end_screen = JSON.parse(form.end_screen);
    form.theme = JSON.parse(form.theme);
  } catch {
    return res.status(500).json({ error: 'Form data is corrupted' });
  }
  res.json({ form });
});

// Create form
router.post('/', (req, res) => {
  const db = getDb();
  const id = uuid();
  const slug = nanoid();
  const { title, steps, end_screen, theme, gtm_id } = req.body;

  const shapeError = validateFormPayload(req.body);
  if (shapeError) return res.status(400).json({ error: shapeError });

  if (gtmIsSet(gtm_id) && !isAdminUser(req.userId)) return gtmAdminOnly(res);
  const gtmCheck = validateGtmId(gtm_id);
  if (!gtmCheck.ok) return res.status(400).json({ error: gtmCheck.error });

  // Every leaf field gets a stable key (filled in when the client sent none),
  // and conditions point at keys. Duplicate or malformed keys and conditions
  // on unknown keys are refused, naming the key.
  const prepared = prepareSteps(steps || []);
  if (prepared.error) return res.status(400).json({ error: prepared.error });

  db.prepare(`
    INSERT INTO forms (id, user_id, title, slug, steps, end_screen, theme, gtm_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `).run(
    id, req.userId,
    title || 'Untitled Form',
    slug,
    JSON.stringify(prepared.steps),
    JSON.stringify(end_screen || { title: 'Thank you!', message: 'We will get back to you shortly.' }),
    JSON.stringify(sanitizeTheme(theme) || {}),
    gtmCheck.value
  );

  const form = db.prepare('SELECT * FROM forms WHERE id = ?').get(id);
  try {
    form.steps = JSON.parse(form.steps);
    form.end_screen = JSON.parse(form.end_screen);
    form.theme = JSON.parse(form.theme);
  } catch {
    return res.status(500).json({ error: 'Failed to read created form' });
  }
  res.status(201).json({ form });
});

// Clone (duplicate) a form
router.post('/:id/clone', (req, res) => {
  const db = getDb();
  const source = db.prepare('SELECT * FROM forms WHERE id = ? AND user_id = ?').get(req.params.id, req.userId);
  if (!source) return res.status(404).json({ error: 'Form not found' });

  const newId = uuid();
  const newSlug = nanoid();

  const cloneForm = db.transaction(() => {
    // steps/end_screen/theme are already JSON strings on the source row — copy verbatim.
    // The clone is always a draft with a fresh slug and no subdomain.
    db.prepare(`
      INSERT INTO forms (id, user_id, title, slug, steps, end_screen, theme, gtm_id, published)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, 0)
    `).run(
      newId, req.userId,
      `${source.title} (Copy)`,
      newSlug,
      source.steps, source.end_screen, source.theme, source.gtm_id || ''
    );

    // Copy integrations, but leave them disabled so the clone can't send leads
    // to live destinations until the user reviews and re-enables them.
    const integrations = db.prepare('SELECT type, config FROM integrations WHERE form_id = ?').all(req.params.id);
    const insertIntegration = db.prepare(
      'INSERT INTO integrations (id, form_id, type, enabled, config) VALUES (?, ?, ?, 0, ?)'
    );
    for (const integ of integrations) {
      insertIntegration.run(uuid(), newId, integ.type, integ.config);
    }
  });
  cloneForm();

  const form = db.prepare('SELECT * FROM forms WHERE id = ?').get(newId);
  try {
    form.steps = JSON.parse(form.steps);
    form.end_screen = JSON.parse(form.end_screen);
    form.theme = JSON.parse(form.theme);
  } catch {
    return res.status(500).json({ error: 'Failed to read cloned form' });
  }
  // Match the list-row shape so the dashboard can prepend it without a refetch.
  form.submission_count = 0;
  res.status(201).json({ form });
});

// Update form
router.put('/:id', (req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT * FROM forms WHERE id = ? AND user_id = ?').get(req.params.id, req.userId);
  if (!existing) return res.status(404).json({ error: 'Form not found' });

  const { title, slug, subdomain, steps, end_screen, theme, gtm_id, published } = req.body;

  const shapeError = validateFormPayload(req.body);
  if (shapeError) return res.status(400).json({ error: shapeError });

  // Checked before anything below is written (subdomain and slug changes
  // are applied first), so a refused request changes nothing.
  if (gtmIsSet(gtm_id) && gtm_id !== (existing.gtm_id || '') && !isAdminUser(req.userId)) {
    return gtmAdminOnly(res);
  }
  if (gtm_id !== undefined) {
    const gtmCheck = validateGtmId(gtm_id);
    if (!gtmCheck.ok) return res.status(400).json({ error: gtmCheck.error });
  }

  // See POST: stable field keys + key-based conditions, refused when a key
  // is duplicated, malformed or referenced by a condition after a rename.
  let preparedSteps = null;
  if (steps) {
    const prepared = prepareSteps(steps);
    if (prepared.error) return res.status(400).json({ error: prepared.error });
    preparedSteps = prepared.steps;
  }

  // Handle subdomain change separately: validate, check uniqueness.
  // null/empty string clears it.
  if (subdomain !== undefined) {
    const normalised = subdomain === null || subdomain === '' ? null : String(subdomain).trim().toLowerCase();
    if (normalised !== (existing.subdomain || null)) {
      if (normalised !== null) {
        const v = validateSubdomain(normalised);
        if (!v.ok) return res.status(400).json({ error: v.error });
        const taken = db.prepare(
          'SELECT id FROM forms WHERE subdomain = ? AND id != ?'
        ).get(normalised, req.params.id);
        if (taken) return res.status(409).json({ error: 'That subdomain is already in use by another form' });
      }
      try {
        db.prepare('UPDATE forms SET subdomain = ?, updated_at = datetime(\'now\') WHERE id = ?').run(normalised, req.params.id);
      } catch (err) {
        if (err && err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
          return res.status(409).json({ error: 'That subdomain is already in use' });
        }
        throw err;
      }
    }
  }

  // Handle slug change separately: validate, check uniqueness, archive old slug.
  if (slug !== undefined && slug !== existing.slug) {
    const v = validateSlug(slug);
    if (!v.ok) return res.status(400).json({ error: v.error });

    const slugTaken = db.prepare(
      'SELECT id FROM forms WHERE slug = ? AND id != ?'
    ).get(slug, req.params.id);
    if (slugTaken) return res.status(409).json({ error: 'That URL is already in use by another form' });

    const historyTaken = db.prepare(
      'SELECT form_id FROM slug_history WHERE old_slug = ? AND form_id != ?'
    ).get(slug, req.params.id);
    if (historyTaken) return res.status(409).json({ error: 'That URL was previously used by another form and cannot be reused' });

    const updateSlug = db.transaction(() => {
      // Record the current slug as historical (skip if already an alias of this form).
      db.prepare(
        'INSERT OR IGNORE INTO slug_history (old_slug, form_id) VALUES (?, ?)'
      ).run(existing.slug, req.params.id);
      // If the new slug was previously an alias of THIS form, remove it from history so it's free as canonical.
      db.prepare('DELETE FROM slug_history WHERE old_slug = ?').run(slug);
      db.prepare('UPDATE forms SET slug = ?, updated_at = datetime(\'now\') WHERE id = ?').run(slug, req.params.id);
    });
    try {
      updateSlug();
    } catch (err) {
      if (err && err.code === 'SQLITE_CONSTRAINT_UNIQUE') {
        return res.status(409).json({ error: 'That URL is already in use' });
      }
      throw err;
    }
  }

  db.prepare(`
    UPDATE forms SET
      title = COALESCE(?, title),
      steps = COALESCE(?, steps),
      end_screen = COALESCE(?, end_screen),
      theme = COALESCE(?, theme),
      gtm_id = COALESCE(?, gtm_id),
      published = COALESCE(?, published),
      updated_at = datetime('now')
    WHERE id = ?
  `).run(
    title ?? null,
    preparedSteps ? JSON.stringify(preparedSteps) : null,
    end_screen ? JSON.stringify(end_screen) : null,
    theme ? JSON.stringify(sanitizeTheme(theme)) : null,
    gtm_id ?? null,
    // SQLite can't bind a JSON boolean, and the column is 0/1 either way.
    published == null ? null : (published ? 1 : 0),
    req.params.id
  );

  const form = db.prepare('SELECT * FROM forms WHERE id = ?').get(req.params.id);
  try {
    form.steps = JSON.parse(form.steps);
    form.end_screen = JSON.parse(form.end_screen);
    form.theme = JSON.parse(form.theme);
  } catch {
    return res.status(500).json({ error: 'Form data is corrupted' });
  }
  res.json({ form });
});

// Delete form
router.delete('/:id', (req, res) => {
  const db = getDb();
  const existing = db.prepare('SELECT id FROM forms WHERE id = ? AND user_id = ?').get(req.params.id, req.userId);
  if (!existing) return res.status(404).json({ error: 'Form not found' });
  const deleteForm = db.transaction((formId) => {
    db.prepare('DELETE FROM analytics_events WHERE form_id = ?').run(formId);
    // Delivery rows reference both the form and its integrations; without
    // this the integrations delete fails the FK check once anything was
    // ever delivered for the form.
    db.prepare('DELETE FROM integration_delivery_log WHERE delivery_id IN (SELECT id FROM integration_deliveries WHERE form_id = ?)').run(formId);
    db.prepare('DELETE FROM integration_deliveries WHERE form_id = ?').run(formId);
    db.prepare('DELETE FROM integrations WHERE form_id = ?').run(formId);
    db.prepare('DELETE FROM submissions WHERE form_id = ?').run(formId);
    // Without this, orphaned rows lock the deleted form's old slugs out
    // of reuse — other forms hit a 409 from the history-conflict check.
    db.prepare('DELETE FROM slug_history WHERE form_id = ?').run(formId);
    db.prepare('DELETE FROM forms WHERE id = ?').run(formId);
  });
  deleteForm(req.params.id);
  res.json({ ok: true });
});

// Try reaching a calon instance's availability endpoint, for the "Test connection"
// button on a date-timeslot field. Mirrors the integration test endpoints
// (routes/integrations.js) in spirit, but reads instead of sending anything.
router.post('/:id/calon-test', asyncHandler(async (req, res) => {
  const db = getDb();
  const form = db.prepare('SELECT id FROM forms WHERE id = ? AND user_id = ?').get(req.params.id, req.userId);
  if (!form) return res.status(404).json({ error: 'Form not found' });

  const { baseUrl, resourceSlug } = req.body || {};
  if (!baseUrl || typeof baseUrl !== 'string') {
    return res.status(400).json({ error: 'baseUrl is required' });
  }

  const now = new Date();
  const to = new Date(now.getTime() + 24 * 60 * 60 * 1000);

  try {
    const { fetchCalonAvailability } = require('../models/calon');
    const { timezone, slots } = await fetchCalonAvailability({
      baseUrl,
      resourceSlug: resourceSlug || 'default',
      from: now.toISOString(),
      to: to.toISOString(),
    });
    res.json({ ok: true, timezone, slotCount: slots.length });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message || 'Could not reach calon' });
  }
}));

module.exports = router;
