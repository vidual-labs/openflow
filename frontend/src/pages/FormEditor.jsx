import React, { useState, useEffect, useRef } from 'react';
import { useParams, Link } from 'react-router';
import { PageNotice } from '../components/AdminUI';
import { api } from '../api';
import { embedSnippet, prefillParamKeys } from '../embedSnippet';
import { isUrlPrefillable, normalizeChoice } from '../urlPrefill';
import IntegrationsPanel from '../components/IntegrationsPanel';
import { toRgbTriplet, MAX_UPLOAD_MB } from '../components/FormRenderer';
import AnimatedBackground, { normalizeBgAnimation } from '../components/AnimatedBackground';
import { TEXT_AUTOFILL_OPTIONS, textAutofillLabel, suggestAutofill } from '../autofill';
import { syncFieldKeys, normalizeTypedKey, duplicateKeys, KEY_RE } from '../utils/fieldKeys';
import '../components/FormRenderer.css';

// Field types sorted logically: question types first, then contact/data fields.
// `glyph` is the short text symbol shown in the type's tile (no emoji: it reads
// the same on every platform and fits the admin's quiet look).
const FIELD_TYPES = [
  // --- Question Types ---
  { value: 'text', label: 'Short Text', glyph: 'Aa', defaults: { question: 'What is your answer?', label: 'Answer', placeholder: 'Type your answer...' } },
  { value: 'textarea', label: 'Long Text', glyph: '¶', defaults: { question: 'Tell us more...', label: 'Details', placeholder: 'Type your answer...' } },
  { value: 'number', label: 'Number', glyph: '12', defaults: { question: 'Enter a number', label: 'Number', placeholder: '0' } },
  { value: 'date', label: 'Date', glyph: 'D', defaults: { question: 'Pick a date', label: 'Date', placeholder: '' } },
  { value: 'date-timeslot', label: 'Date & Timeslot', glyph: '◷', defaults: { question: 'Pick a date and time', label: 'Appointment', placeholder: '', durationMin: 30, windowStart: '09:00', windowEnd: '17:00', rangeDays: 14, calon: { enabled: false, baseUrl: '', resourceSlug: 'default' } } },
  { value: 'select', label: 'Single Choice', glyph: '◉', defaults: { question: 'Choose one option', label: 'Choice', placeholder: '', options: ['Option 1', 'Option 2', 'Option 3'] } },
  { value: 'multi-select', label: 'Multiple Choice', glyph: '☑\uFE0E', defaults: { question: 'Choose one or more options', label: 'Selection', placeholder: '', options: ['Option 1', 'Option 2', 'Option 3'] } },
  { value: 'yes-no', label: 'Yes / No', glyph: 'Y/N', defaults: { question: 'Is this correct?', label: 'Confirmation', placeholder: '' } },
  { value: 'rating', label: 'Rating', glyph: '★', defaults: { question: 'How would you rate this?', label: 'Rating', placeholder: '' } },
  { value: 'image-select', label: 'Image / Icon Select', glyph: '▣', defaults: { question: 'Choose an option', label: 'Selection', placeholder: '', options: [{ value: 'opt1', label: 'Option 1', icon: '🏠' }, { value: 'opt2', label: 'Option 2', icon: '🏢' }, { value: 'opt3', label: 'Option 3', icon: '🏗️' }] } },
  { value: 'file-upload', label: 'File Upload', glyph: '↑', defaults: { question: 'Upload a file', label: 'File', placeholder: '', accept: '.pdf,.jpg,.png,.doc,.docx', maxSizeMB: 10 } },
  // --- Contact & Data Fields ---
  { value: 'email', label: 'Email Address', glyph: '@', defaults: { question: 'What is your email address?', label: 'Email', placeholder: 'name@example.com' } },
  { value: 'phone', label: 'Phone Number', glyph: '☏', defaults: { question: 'What is your phone number?', label: 'Phone', placeholder: '+1 234 567890' } },
  { value: 'website', label: 'Website URL', glyph: 'www', defaults: { question: 'What is your website?', label: 'Website', placeholder: 'https://example.com' } },
  { value: 'address', label: 'Address', glyph: '⌂', defaults: { question: 'What is your address?', label: 'Address', placeholder: '' } },
];

const FIELD_TYPE_MAP = Object.fromEntries(FIELD_TYPES.map(f => [f.value, f]));

// Lighten a hex color by amount (0-255) — mirrors the same helper in FormRenderer
function adjustColor(hex, amount) {
  const clean = hex.replace('#', '');
  if (clean.length !== 6) return hex;
  const num = parseInt(clean, 16);
  const r = Math.min(255, (num >> 16) + amount);
  const g = Math.min(255, ((num >> 8) & 0x00ff) + amount);
  const b = Math.min(255, (num & 0x0000ff) + amount);
  return `#${(1 << 24 | r << 16 | g << 8 | b).toString(16).slice(1)}`;
}

// Common emoji categories for the icon picker
const EMOJI_CATEGORIES = {
  'Popular': ['👍', '👎', '❤️', '⭐', '🔥', '✅', '❌', '💡', '🎯', '🚀', '💰', '📦', '🏆', '🎉', '💎', '⚡'],
  'Buildings': ['🏠', '🏢', '🏗️', '🏭', '🏥', '🏫', '🏛️', '⛪', '🏪', '🏨', '🏰', '🏟️'],
  'Transport': ['🚗', '🚕', '🚌', '🏎️', '🚓', '🚲', '✈️', '🚀', '🛳️', '🚁', '🚂', '🏍️'],
  'Nature': ['🌳', '🌺', '🌻', '🌿', '☀️', '🌙', '⭐', '🌊', '🏔️', '🌈', '🍃', '🔥'],
  'Food': ['🍕', '🍔', '🍣', '☕', '🍷', '🎂', '🍎', '🥗', '🍜', '🧁', '🍺', '🥤'],
  'People': ['👤', '👥', '👨‍💻', '👩‍💼', '👨‍🔧', '👩‍⚕️', '👨‍🏫', '👩‍🍳', '🤝', '👋', '💪', '🙌'],
  'Objects': ['💻', '📱', '📧', '📞', '🔑', '🔒', '📊', '📈', '💳', '🛒', '📋', '✏️'],
  'Symbols': ['✓', '✗', '➡️', '⬅️', '⬆️', '⬇️', '♻️', '💲', '📌', '🔗', '⚙️', '🔔'],
};

function savedGtmIdOf(snapshot) {
  try { return (snapshot && JSON.parse(snapshot).gtm_id) || ''; } catch { return ''; }
}

// The GTM field for non-admins: read-only (a container is third-party script
// on OpenFlow's origin, so only an admin may set or change one), with a way
// to remove an existing container. Removing takes effect on Save.
function GtmReadOnly({ form, setForm, savedGtmId }) {
  const note = { color: 'var(--text-light)', fontSize: 13, marginTop: 6 };
  return (
    <>
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input
          id="gtm-container-id"
          className="input"
          value={form.gtm_id || ''}
          readOnly
          placeholder="None"
          aria-describedby="gtm-admin-note"
          style={{ maxWidth: 300, background: 'var(--panel)', color: 'var(--text-light)' }}
        />
        {form.gtm_id ? (
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => setForm({ ...form, gtm_id: '' })}>
            Remove container
          </button>
        ) : savedGtmId ? (
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => setForm({ ...form, gtm_id: savedGtmId })}>
            Undo
          </button>
        ) : null}
      </div>
      <p id="gtm-admin-note" style={note}>
        Only an admin can set or change the GTM container.
        {!form.gtm_id && savedGtmId ? ' Removed — save the form to apply.' : ''}
      </p>
    </>
  );
}

// `isAdmin`: only admins may set or change a form's GTM container (the server
// refuses it with 403 gtm_admin_only); everyone else can only remove one.
export default function FormEditor({ isAdmin = false }) {
  const { id } = useParams();
  const [form, setForm] = useState(null);
  const [primaryHost, setPrimaryHost] = useState(null);
  const [loadError, setLoadError] = useState('');
  const [saving, setSaving] = useState(false);
  const [saved, setSaved] = useState(false);
  const [saveError, setSaveError] = useState('');
  const [activeTab, setActiveTab] = useState('steps');
  const [expandedStep, setExpandedStep] = useState(null);

  useEffect(() => {
    // Fetch site config once so we know whether subdomain hosting is configured.
    api.getSettings().then(d => setPrimaryHost(d.primaryHost || null)).catch(() => {});
  }, []);

  // Snapshot of what the server holds, to warn before unsaved edits are lost.
  const savedSnapshotRef = useRef(null);
  function snapshotOf(f) {
    return f ? JSON.stringify({ title: f.title, steps: f.steps, end_screen: f.end_screen, theme: f.theme, gtm_id: f.gtm_id }) : null;
  }
  const isDirty = !!form && savedSnapshotRef.current !== null && snapshotOf(form) !== savedSnapshotRef.current;

  useEffect(() => {
    setLoadError('');
    api.getForm(id)
      .then(d => { savedSnapshotRef.current = snapshotOf(d.form); setForm(d.form); })
      .catch(err => setLoadError(err.message || 'Failed to load form'));
  }, [id]);

  useEffect(() => {
    if (!isDirty) return undefined;
    function onBeforeUnload(e) {
      e.preventDefault();
      e.returnValue = '';
    }
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [isDirty]);

  if (loadError) return (
    <div style={{ padding: 40, textAlign: 'center', color: 'var(--danger)' }}>
      <p>{loadError}</p>
    </div>
  );
  if (!form) return <div>Loading...</div>;

  async function save(updates = {}) {
    setSaving(true);
    setSaved(false);
    setSaveError('');
    const payload = {
      title: form.title,
      steps: form.steps,
      end_screen: form.end_screen,
      theme: form.theme,
      gtm_id: form.gtm_id,
      published: form.published,
      ...updates,
    };
    const sent = snapshotOf({ ...form, ...updates });
    try {
      const { form: updated } = await api.updateForm(id, payload);
      savedSnapshotRef.current = snapshotOf(updated);
      // Edits typed while the save was on its way stay (and keep the form
      // dirty); only an unchanged form takes the server's copy whole.
      setForm(prev => (snapshotOf(prev) === sent
        ? updated
        : { ...prev, slug: updated.slug, published: updated.published }));
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setSaveError(err.message || 'Failed to save');
    } finally {
      setSaving(false);
    }
  }

  // Every change to the steps goes through here so field keys stay in step
  // with their labels (until the operator edits a key) and conditions follow
  // a renamed key — see utils/fieldKeys.js.
  function commitSteps(steps) {
    setForm({ ...form, steps: syncFieldKeys(form.steps, steps) });
  }

  function updateStep(index, changes) {
    const steps = [...form.steps];
    steps[index] = { ...steps[index], ...changes };
    commitSteps(steps);
  }

  function changeFieldType(index, newType) {
    const fieldDef = FIELD_TYPE_MAP[newType];
    const step = form.steps[index];
    const defaults = fieldDef?.defaults || {};
    const steps = [...form.steps];
    // Keep existing id, update everything else with smart defaults
    steps[index] = {
      id: step.id,
      key: step.key,
      ...(step.keyCustom ? { keyCustom: true } : {}),
      type: newType,
      question: defaults.question || '',
      label: defaults.label || '',
      placeholder: defaults.placeholder || '',
      required: step.required || false,
      // Type-specific defaults
      ...(defaults.options ? { options: defaults.options } : {}),
      ...(defaults.consentText ? { consentText: defaults.consentText } : {}),
      ...(newType === 'date-timeslot' ? {
        durationMin: defaults.durationMin,
        windowStart: defaults.windowStart,
        windowEnd: defaults.windowEnd,
        rangeDays: defaults.rangeDays,
        calon: defaults.calon,
      } : {}),
    };
    commitSteps(steps);
  }

  function addStep() {
    const newId = `field_${Date.now()}`;
    const defaultType = FIELD_TYPES[0];
    const steps = [...form.steps, {
      id: newId,
      type: defaultType.value,
      question: defaultType.defaults.question,
      label: defaultType.defaults.label,
      required: false,
      placeholder: defaultType.defaults.placeholder,
    }];
    commitSteps(steps);
    setExpandedStep(steps.length - 1);
  }

  function removeStep(index) {
    const removed = form.steps[index];
    const removedKeys = new Set(removed?.type === 'group' ? (removed.fields || []).map(f => f.key) : [removed?.key]);
    // A rule pointing at a deleted question would silently stay on the step
    // (and be invisible in the editor once no other field is left to refer to);
    // the server would refuse to save it, naming the key.
    const dropDangling = (s) => (s.condition && removedKeys.has(s.condition.field) ? { ...s, condition: undefined } : s);
    const steps = form.steps.filter((_, i) => i !== index).map(s => {
      const cleaned = dropDangling(s);
      return cleaned.type === 'group' && Array.isArray(cleaned.fields) ? { ...cleaned, fields: cleaned.fields.map(dropDangling) } : cleaned;
    });
    commitSteps(steps);
    if (expandedStep === index) setExpandedStep(null);
    else if (expandedStep > index) setExpandedStep(expandedStep - 1);
  }

  function moveStep(index, dir) {
    const steps = [...form.steps];
    const target = index + dir;
    if (target < 0 || target >= steps.length) return;
    [steps[index], steps[target]] = [steps[target], steps[index]];
    commitSteps(steps);
    if (expandedStep === index) setExpandedStep(target);
    else if (expandedStep === target) setExpandedStep(index);
  }

  // Merge an adjacent pair of single questions into one combined "group" step
  // (max two questions per step). dir = -1 combines with the question above,
  // dir = +1 with the one below. Reversible via splitGroup.
  function combineSteps(index, dir) {
    const topIndex = dir === -1 ? index - 1 : index;
    const a = form.steps[topIndex];
    const b = form.steps[topIndex + 1];
    if (!a || !b || a.type === 'group' || b.type === 'group') return;
    const group = { id: `group_${Date.now()}`, type: 'group', fields: [a, b] };
    // Lift a sub-field condition up to the group so visibility logic still
    // applies while combined; the original is preserved for a lossless split.
    if (a.condition || b.condition) group.condition = a.condition || b.condition;
    const steps = [...form.steps];
    steps.splice(topIndex, 2, group);
    commitSteps(steps);
    setExpandedStep(topIndex);
  }

  // Split a combined step back into its two separate questions.
  function splitGroup(index) {
    const group = form.steps[index];
    if (!group || group.type !== 'group') return;
    const steps = [...form.steps];
    steps.splice(index, 1, ...(group.fields || []));
    commitSteps(steps);
    setExpandedStep(index);
  }

  const baseUrl = window.location.origin;

  return (
    <div className="editor-page">
      <div className="editor-header">
        <div className="editor-header-titles">
          <div className="page-crumb">
            <Link
              to="/"
              className="back-link"
              onClick={e => { if (isDirty && !confirm('You have unsaved changes. Leave without saving?')) e.preventDefault(); }}
            >
              &larr; Forms
            </Link>
            <span className="page-crumb-sep">/</span>
            <span className="page-crumb-current">{form.title || 'Untitled form'}</span>
          </div>
          <div className="editor-title-row">
            <input
              className="editor-title-input"
              value={form.title}
              onChange={e => setForm({ ...form, title: e.target.value })}
              aria-label="Form title"
            />
            <span className={`badge ${form.published ? 'badge-published' : 'badge-draft'}`}>
              {form.published ? 'Live' : 'Draft'}
            </span>
          </div>
        </div>
        <div className="editor-actions">
          {saved && <span className="editor-save-status" style={{ color: 'var(--success)' }}>Saved!</span>}
          {saveError && <span className="editor-save-status" style={{ color: 'var(--danger)' }}>{saveError}</span>}
          {form.published ? (
            <a
              href={`${baseUrl}/embed/${form.slug}`}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-secondary"
              style={{ textDecoration: 'none' }}
            >
              Open Preview &#8599;
            </a>
          ) : null}
          <button className="btn btn-secondary" onClick={() => save({ published: form.published ? 0 : 1 })}>
            {form.published ? 'Unpublish' : 'Publish'}
          </button>
          <button className="btn btn-primary" onClick={() => save()} disabled={saving}>
            {saving ? 'Saving...' : 'Save'}
          </button>
        </div>
      </div>
      <PageNotice />

      {/* Tabs */}
      <div className="editor-tabs">
        {[{ key: 'steps', label: 'Questions' }, { key: 'endscreen', label: 'End Screen' }, { key: 'theme', label: 'Design' }, { key: 'tracking', label: 'GTM, GDPR & Spam' }, { key: 'integrations', label: 'Integrations' }, { key: 'embed', label: 'Embed' }].map(tab => (
          <button
            key={tab.key}
            className={`editor-tab${activeTab === tab.key ? ' active' : ''}`}
            onClick={e => {
              setActiveTab(tab.key);
              // On a narrow screen the tab row scrolls sideways — bring the picked tab fully into view.
              e.currentTarget.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
            }}
          >
            {tab.label}
          </button>
        ))}
      </div>

      {/* Steps Tab */}
      {activeTab === 'steps' && (
        <div>
          {form.steps.map((step, i) => (
            <StepEditor
              key={step.id}
              formId={id}
              step={step}
              index={i}
              total={form.steps.length}
              allSteps={form.steps}
              expanded={expandedStep === i}
              onToggle={() => setExpandedStep(expandedStep === i ? null : i)}
              onChange={(changes) => updateStep(i, changes)}
              onChangeType={(type) => changeFieldType(i, type)}
              onMove={(dir) => moveStep(i, dir)}
              onCombine={(dir) => combineSteps(i, dir)}
              onSplit={() => splitGroup(i)}
              onRemove={() => removeStep(i)}
            />
          ))}

          <button className="btn btn-secondary step-add" onClick={addStep}>
            + Add Question
          </button>
        </div>
      )}

      {/* End Screen Tab */}
      {activeTab === 'endscreen' && (
        <div className="card">
          <div className="input-group">
            <label>Title</label>
            <input className="input" value={form.end_screen?.title || ''} onChange={e => setForm({ ...form, end_screen: { ...form.end_screen, title: e.target.value } })} />
          </div>
          <div className="input-group">
            <label>Message</label>
            <textarea className="input" rows={3} value={form.end_screen?.message || ''} onChange={e => setForm({ ...form, end_screen: { ...form.end_screen, message: e.target.value } })} />
          </div>
          <div className="input-group">
            <label>Redirect URL (optional)</label>
            <input className="input" value={form.end_screen?.redirectUrl || ''} onChange={e => setForm({ ...form, end_screen: { ...form.end_screen, redirectUrl: e.target.value } })} placeholder="https://..." />
          </div>
          {form.end_screen?.redirectUrl && (
            <div className="input-group">
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontWeight: 400, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={!!form.end_screen?.autoRedirect}
                  onChange={e => setForm({ ...form, end_screen: { ...form.end_screen, autoRedirect: e.target.checked } })}
                />
                Automatically open this URL when the form is submitted
              </label>
              <span style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4, display: 'block' }}>Opens in the top-level window, escaping the iframe if OpenFlow is embedded.</span>
            </div>
          )}
        </div>
      )}

      {/* Theme Tab */}
      {activeTab === 'theme' && (
        <div>
          {/* Live Preview */}
          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
              <div>
                <h3 style={{ margin: 0 }}>Live Preview</h3>
                <p style={{ color: 'var(--text-light)', fontSize: 13, margin: 0 }}>Reflects unsaved changes — click <strong>Save</strong> to publish.</p>
              </div>
            </div>
            <ThemePreview theme={form.theme || {}} />
          </div>

          {/* Colors */}
          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
              <div>
                <h3 style={{ margin: 0 }}>Colors</h3>
                <p style={{ color: 'var(--text-light)', fontSize: 13, margin: 0 }}>Define the look and feel of your form.</p>
              </div>
            </div>
            <div className="cols-4" style={{ display: 'grid', gap: 16 }}>
              <div className="input-group">
                <label>Primary Color</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input type="color" value={form.theme?.primaryColor || '#6C5CE7'} onChange={e => setForm({ ...form, theme: { ...form.theme, primaryColor: e.target.value } })} style={{ width: 48, height: 40, border: 'none', cursor: 'pointer', borderRadius: 8 }} />
                  <input className="input" value={form.theme?.primaryColor || '#6C5CE7'} onChange={e => setForm({ ...form, theme: { ...form.theme, primaryColor: e.target.value } })} />
                </div>
              </div>
              <div className="input-group">
                <label>Accent Color</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input type="color" value={form.theme?.accentColor || form.theme?.primaryColor || '#6C5CE7'} onChange={e => setForm({ ...form, theme: { ...form.theme, accentColor: e.target.value } })} style={{ width: 48, height: 40, border: 'none', cursor: 'pointer', borderRadius: 8 }} />
                  <input className="input" value={form.theme?.accentColor || ''} onChange={e => setForm({ ...form, theme: { ...form.theme, accentColor: e.target.value } })} placeholder="Auto" />
                </div>
                <span style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4, display: 'block' }}>Used for animated backgrounds. Auto-derived if empty.</span>
              </div>
              <div className="input-group">
                <label>Background Color</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input type="color" value={form.theme?.backgroundColor || '#FFFFFF'} onChange={e => setForm({ ...form, theme: { ...form.theme, backgroundColor: e.target.value } })} style={{ width: 48, height: 40, border: 'none', cursor: 'pointer', borderRadius: 8 }} />
                  <input className="input" value={form.theme?.backgroundColor || '#FFFFFF'} onChange={e => setForm({ ...form, theme: { ...form.theme, backgroundColor: e.target.value } })} />
                </div>
              </div>
              <div className="input-group">
                <label>Text Color</label>
                <div style={{ display: 'flex', gap: 8 }}>
                  <input type="color" value={form.theme?.textColor || '#2D3436'} onChange={e => setForm({ ...form, theme: { ...form.theme, textColor: e.target.value } })} style={{ width: 48, height: 40, border: 'none', cursor: 'pointer', borderRadius: 8 }} />
                  <input className="input" value={form.theme?.textColor || '#2D3436'} onChange={e => setForm({ ...form, theme: { ...form.theme, textColor: e.target.value } })} />
                </div>
              </div>
            </div>
          </div>

          {/* Animated Background */}
          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
              <div>
                <h3 style={{ margin: 0 }}>Animated Background</h3>
                <p style={{ color: 'var(--text-light)', fontSize: 13, margin: 0 }}>Add subtle motion to make your form feel alive. Uses primary + accent colors.</p>
              </div>
            </div>
            <div className="cols-6" style={{ display: 'grid', gap: 12 }}>
              {[
                { value: 'none', label: 'None', preview: '⊘' },
                { value: 'waves', label: 'Waves', preview: '∿' },
                { value: 'gradientWave', label: 'Gradient Wave', preview: '◐' },
                { value: 'aurora', label: 'Aurora', preview: '≈' },
                { value: 'gatewayFlow', label: 'Gateway Flow', preview: '✦' },
                { value: 'flow', label: 'Flow', preview: '≋' },
              ].map(bg => {
                const selected = normalizeBgAnimation(form.theme?.backgroundAnimation) === bg.value;
                return (
                <button
                  key={bg.value}
                  onClick={() => setForm({ ...form, theme: { ...form.theme, backgroundAnimation: bg.value } })}
                  style={{
                    display: 'flex', flexDirection: 'column', alignItems: 'center', gap: 8,
                    padding: '16px 12px',
                    border: selected ? '1px solid var(--primary)' : '1px solid var(--border-strong)',
                    borderRadius: 12,
                    background: selected ? 'var(--select-bg)' : 'transparent',
                    cursor: 'pointer', fontSize: 13, fontWeight: 600, textAlign: 'center',
                    color: selected ? 'var(--accent-text)' : 'var(--text)',
                    transition: 'all 0.15s',
                  }}
                >
                  <span style={{ fontSize: 28 }}>{bg.preview}</span>
                  {bg.label}
                </button>
                );
              })}
            </div>
          </div>

          {/* Button & Navigation */}
          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
              <div>
                <h3 style={{ margin: 0 }}>Button & Navigation</h3>
                <p style={{ color: 'var(--text-light)', fontSize: 13, margin: 0 }}>Control the position of the "Next" button and keyboard hints.</p>
              </div>
            </div>
            <div className="input-group" style={{ marginBottom: 16 }}>
              <label>Button Position</label>
              <div style={{ display: 'flex', gap: 8 }}>
                {[
                  { value: 'footer', label: 'Footer Bar', desc: 'Fixed navigation bar at the bottom' },
                  { value: 'inline', label: 'Below Input', desc: 'Button below question & input' },
                ].map(opt => (
                  <button
                    key={opt.value}
                    onClick={() => setForm({ ...form, theme: { ...form.theme, buttonPosition: opt.value } })}
                    style={{
                      flex: 1, padding: '12px 14px', textAlign: 'left',
                      border: (form.theme?.buttonPosition || 'footer') === opt.value ? '1px solid var(--primary)' : '1px solid var(--border-strong)',
                      borderRadius: 10,
                      background: (form.theme?.buttonPosition || 'footer') === opt.value ? 'var(--select-bg)' : 'transparent',
                      cursor: 'pointer', transition: 'all 0.15s',
                    }}
                  >
                    <div style={{ fontWeight: 700, fontSize: 14, color: (form.theme?.buttonPosition || 'footer') === opt.value ? 'var(--accent-text)' : 'var(--text)' }}>
                      {opt.label}
                    </div>
                    <div style={{ fontSize: 12, color: 'var(--text-light)', marginTop: 2 }}>{opt.desc}</div>
                  </button>
                ))}
              </div>
            </div>
            <div className="cols-2" style={{ display: 'grid', gap: 16 }}>
              <div className="input-group">
                <label>Enter Key Hint</label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 15, cursor: 'pointer', marginTop: 8 }}>
                  <input
                    type="checkbox"
                    checked={!!form.theme?.showEnterHint}
                    onChange={e => setForm({ ...form, theme: { ...form.theme, showEnterHint: e.target.checked } })}
                    style={{ width: 20, height: 20, accentColor: 'var(--primary)' }}
                  />
                  Show "press Enter" hint next to button
                </label>
                <span style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 8, display: 'block' }}>
                  Displays a subtle keyboard shortcut hint next to the Next button (press Enter &#8629;, or Ctrl/&#8984; + Enter for long-text fields).
                  It fades in on each step as soon as that step's answer is in, so visitors learn that the whole form can be walked through on Enter.
                </span>
              </div>
              <div className="input-group">
                <label>Auto-Advance</label>
                <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 15, cursor: 'pointer', marginTop: 8 }}>
                  <input
                    type="checkbox"
                    checked={!form.theme?.disableAutoAdvance}
                    onChange={e => setForm({ ...form, theme: { ...form.theme, disableAutoAdvance: !e.target.checked } })}
                    style={{ width: 20, height: 20, accentColor: 'var(--primary)' }}
                  />
                  Automatically advance when answer is selected
                </label>
                <span style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 8, display: 'block' }}>
                  Auto-advance only works for choice-based fields (single choice, multiple choice, yes/no, rating, image select) and Date &amp; Timeslot once a time is picked.
                </span>
              </div>
              <div className="input-group">
                <label>Next Button Label</label>
                <input
                  className="input"
                  value={form.theme?.nextButtonLabel || ''}
                  onChange={e => setForm({ ...form, theme: { ...form.theme, nextButtonLabel: e.target.value } })}
                  placeholder="Next"
                />
                <span style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4, display: 'block' }}>Leave blank to use the default "Next →"</span>
              </div>
              <div className="input-group">
                <label>Submit Button Label</label>
                <input
                  className="input"
                  value={form.theme?.submitButtonLabel || ''}
                  onChange={e => setForm({ ...form, theme: { ...form.theme, submitButtonLabel: e.target.value } })}
                  placeholder="Submit"
                />
                <span style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4, display: 'block' }}>Leave blank to use the default "Submit →"</span>
              </div>
            </div>
          </div>

          {/* Language & Typography */}
          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
              <div>
                <h3 style={{ margin: 0 }}>Language & Typography</h3>
                <p style={{ color: 'var(--text-light)', fontSize: 13, margin: 0 }}>Set the respondent-facing language and font for your form.</p>
              </div>
            </div>
            <div className="cols-2" style={{ display: 'grid', gap: 16 }}>
              <div className="input-group">
                <label>Form Language</label>
                <select
                  className="input"
                  value={form.theme?.language || 'en'}
                  onChange={e => setForm({ ...form, theme: { ...form.theme, language: e.target.value } })}
                >
                  <option value="en">English</option>
                  <option value="de">Deutsch (German)</option>
                </select>
                <span style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4, display: 'block' }}>Sets the language for all built-in UI text shown to respondents.</span>
              </div>
              <div className="input-group">
                <label>Font Family</label>
                <select className="input" value={form.theme?.fontFamily || 'inherit'} onChange={e => setForm({ ...form, theme: { ...form.theme, fontFamily: e.target.value } })}>
                  <option value="inherit">System Default</option>
                  <option value="'Inter', sans-serif">Inter</option>
                  <option value="'Space Grotesk', sans-serif">Space Grotesk</option>
                  <option value="'DM Sans', sans-serif">DM Sans</option>
                  <option value="'Plus Jakarta Sans', sans-serif">Plus Jakarta Sans</option>
                  <option value="Georgia, serif">Georgia (Serif)</option>
                  <option value="'Courier New', monospace">Courier New (Mono)</option>
                </select>
              </div>
            </div>
          </div>

          {/* Header / Landing Page */}
          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
              <div>
                <h3 style={{ margin: 0 }}>Header / Landing Page</h3>
                <p style={{ color: 'var(--text-light)', fontSize: 13, margin: 0 }}>Add a logo and tagline to make your form a standalone landing page.</p>
              </div>
            </div>
            <div className="cols-2" style={{ display: 'grid', gap: 16 }}>
              <div className="input-group">
                <label>Logo URL</label>
                <input className="input" value={form.theme?.logoUrl || ''} onChange={e => setForm({ ...form, theme: { ...form.theme, logoUrl: e.target.value } })} placeholder="https://example.com/logo.png" />
                <span style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4, display: 'block' }}>Recommended: max height 48px, PNG/SVG with transparent background</span>
              </div>
              <div className="input-group">
                <label>Logo Position</label>
                <select className="input" value={form.theme?.logoPosition || 'center'} onChange={e => setForm({ ...form, theme: { ...form.theme, logoPosition: e.target.value } })}>
                  <option value="left">Left</option>
                  <option value="center">Center</option>
                </select>
              </div>
            </div>
            <div className="input-group">
              <label>Headline</label>
              <input className="input" value={form.theme?.headline || ''} onChange={e => setForm({ ...form, theme: { ...form.theme, headline: e.target.value } })} placeholder="e.g. Get your free quote in 2 minutes" />
            </div>
            <div className="input-group">
              <label>Subline (optional)</label>
              <input className="input" value={form.theme?.subline || ''} onChange={e => setForm({ ...form, theme: { ...form.theme, subline: e.target.value } })} placeholder="e.g. Answer a few quick questions and we'll get back to you." />
            </div>
            {/* Preview */}
            {(form.theme?.logoUrl || form.theme?.headline) && (
              <div style={{ marginTop: 12, padding: 20, background: 'var(--panel)', borderRadius: 10, textAlign: form.theme?.logoPosition === 'left' ? 'left' : 'center' }}>
                <span style={{ fontSize: 11, color: 'var(--text-light)', display: 'block', marginBottom: 8 }}>Preview:</span>
                {form.theme?.logoUrl && <img src={form.theme.logoUrl} alt="Logo" style={{ maxHeight: 48, marginBottom: 8 }} />}
                {form.theme?.headline && <div style={{ fontSize: 18, fontWeight: 700 }}>{form.theme.headline}</div>}
                {form.theme?.subline && <div style={{ fontSize: 14, color: 'var(--text-light)', marginTop: 4 }}>{form.theme.subline}</div>}
              </div>
            )}
          </div>

          {/* Footer Links */}
          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
              <div>
                <h3 style={{ margin: 0 }}>Footer Links</h3>
                <p style={{ color: 'var(--text-light)', fontSize: 13, margin: 0 }}>Add up to 3 links below the form (e.g. Privacy Policy, Imprint, Terms).</p>
              </div>
            </div>
            <FooterLinksEditor
              links={form.theme?.footerLinks || []}
              onChange={links => setForm({ ...form, theme: { ...form.theme, footerLinks: links } })}
            />
          </div>

          {/* Custom CSS */}
          <div className="card">
            <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 16 }}>
              <div>
                <h3 style={{ margin: 0 }}>Custom CSS</h3>
                <p style={{ color: 'var(--text-light)', fontSize: 13, margin: 0 }}>Advanced: add custom CSS to override any form styles.</p>
              </div>
            </div>
            <div className="input-group">
              <label>CSS</label>
              <textarea
                className="input"
                rows={6}
                value={form.theme?.customCss || ''}
                onChange={e => setForm({ ...form, theme: { ...form.theme, customCss: e.target.value } })}
                placeholder={`.form-renderer { /* your styles */ }\n.form-btn { background: #ff6600; }`}
                style={{ fontFamily: 'monospace', fontSize: 13 }}
              />
            </div>
          </div>
        </div>
      )}

      {/* GTM, GDPR & Spam Tab */}
      {activeTab === 'tracking' && (
        <div>
          {/* GTM */}
          <div className="card">
            <h3 style={{ marginBottom: 4 }}>Google Tag Manager</h3>
            <p style={{ color: 'var(--text-light)', fontSize: 13, marginBottom: 16 }}>
              GTM is injected when this form is viewed — or, with the cookie banner enabled, only after the visitor accepts it. Events are pushed to the dataLayer on each step change and on submit.
              {' '}Browsers signed in to OpenFlow never load it (it would run with your session), so test tracking in a private window.
            </p>
            <div className="input-group">
              <label htmlFor="gtm-container-id">GTM Container ID</label>
              {isAdmin ? (
                <input id="gtm-container-id" className="input" value={form.gtm_id || ''} onChange={e => setForm({ ...form, gtm_id: e.target.value })} placeholder="GTM-XXXXXXX" style={{ maxWidth: 300 }} />
              ) : (
                <GtmReadOnly form={form} setForm={setForm} savedGtmId={savedGtmIdOf(savedSnapshotRef.current)} />
              )}
            </div>
            {form.gtm_id && (
              <div style={{ padding: 12, background: 'rgba(0, 184, 148, 0.12)', borderRadius: 8, fontSize: 13 }}>
                <strong>Events fired:</strong>
                <ul style={{ margin: '8px 0 0 16px', color: 'var(--text-light)' }}>
                  <li><code>openflow_step</code> — on each step change (formId, stepIndex, stepId)</li>
                  <li><code>openflow_submit</code> — on form submission (formId, formTitle, eventId — the submission id, for Meta Pixel deduplication)</li>
                </ul>
              </div>
            )}
          </div>

          {/* GDPR Consent */}
          <div className="card">
            <h3 style={{ marginBottom: 4 }}>GDPR / Submission Consent</h3>
            <p style={{ color: 'var(--text-light)', fontSize: 13, marginBottom: 16 }}>
              When enabled, visitors must agree before the form is submitted. Either way they can agree by pressing
              Enter — the hint says so — or by clicking the box and then Submit.
            </p>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 15, fontWeight: 600, marginBottom: 16, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={!!form.end_screen?.consentEnabled}
                onChange={e => setForm({ ...form, end_screen: { ...form.end_screen, consentEnabled: e.target.checked } })}
                style={{ width: 20, height: 20, accentColor: 'var(--primary)' }}
              />
              Require consent before submission
            </label>
            {form.end_screen?.consentEnabled && (
              <>
                <div className="input-group">
                  <label>Where to Ask</label>
                  <select
                    className="input"
                    value={form.end_screen?.consentMode === 'step' ? 'step' : 'inline'}
                    onChange={e => setForm({ ...form, end_screen: { ...form.end_screen, consentMode: e.target.value } })}
                    style={{ maxWidth: 340 }}
                  >
                    <option value="inline">On the last step — one page, two presses of Enter</option>
                    <option value="step">As its own final step</option>
                  </select>
                  <p style={{ color: 'var(--text-light)', fontSize: 13, marginTop: 6 }}>
                    {form.end_screen?.consentMode === 'step'
                      ? 'The consent gets a screen of its own after the last question.'
                      : 'The checkbox sits under the last question. Enter confirms the answer first; only then does the hint move below the checkbox, where a second Enter is the agreement itself.'}
                  </p>
                </div>
                {form.end_screen?.consentMode === 'step' && (
                  <div className="input-group">
                    <label>Step Headline (optional)</label>
                    <input
                      className="input"
                      value={form.end_screen?.consentHeadline || ''}
                      onChange={e => setForm({ ...form, end_screen: { ...form.end_screen, consentHeadline: e.target.value } })}
                      placeholder="One last thing"
                    />
                  </div>
                )}
                <div className="input-group">
                  <label>Consent Text</label>
                  <textarea
                    className="input"
                    rows={3}
                    value={form.end_screen?.consentText || 'I agree to the privacy policy and terms of service.'}
                    onChange={e => setForm({ ...form, end_screen: { ...form.end_screen, consentText: e.target.value } })}
                    placeholder="I agree to the privacy policy and terms of service."
                  />
                </div>
              </>
            )}
          </div>

          {/* Cookie / Tracking Consent Banner */}
          <div className="card">
            <h3 style={{ marginBottom: 4 }}>Cookie / Tracking Consent Banner</h3>
            <p style={{ color: 'var(--text-light)', fontSize: 13, marginBottom: 16 }}>
              When enabled, a cookie banner is shown to visitors <strong>before</strong> Google Tag Manager is loaded.
              GTM only fires after the visitor accepts. Consent is stored in the browser so the banner does not re-appear on subsequent visits.
            </p>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 15, fontWeight: 600, marginBottom: 16, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={!!form.end_screen?.cookieConsentEnabled}
                onChange={e => setForm({ ...form, end_screen: { ...form.end_screen, cookieConsentEnabled: e.target.checked } })}
                style={{ width: 20, height: 20, accentColor: 'var(--primary)' }}
                disabled={!form.gtm_id}
              />
              Show cookie consent banner before loading GTM
            </label>
            {!form.gtm_id && (
              <p style={{ fontSize: 13, color: 'var(--danger)', marginBottom: 8 }}>A GTM Container ID must be set above to use this feature.</p>
            )}
            {form.end_screen?.cookieConsentEnabled && (
              <div className="cols-2" style={{ display: 'grid', gap: 12 }}>
                <div className="input-group" style={{ gridColumn: '1 / -1' }}>
                  <label>Banner Message</label>
                  <textarea
                    className="input"
                    rows={3}
                    value={form.end_screen?.cookieConsentText || 'We use Google Tag Manager to analyze form interactions and improve your experience. Do you accept?'}
                    onChange={e => setForm({ ...form, end_screen: { ...form.end_screen, cookieConsentText: e.target.value } })}
                    placeholder="We use Google Tag Manager to analyze form interactions…"
                  />
                </div>
                <div className="input-group">
                  <label>Accept Button Label</label>
                  <input
                    className="input"
                    value={form.end_screen?.cookieConsentAcceptLabel || 'Accept'}
                    onChange={e => setForm({ ...form, end_screen: { ...form.end_screen, cookieConsentAcceptLabel: e.target.value } })}
                    placeholder="Accept"
                  />
                </div>
                <div className="input-group">
                  <label>Decline Button Label</label>
                  <input
                    className="input"
                    value={form.end_screen?.cookieConsentDeclineLabel || 'Decline'}
                    onChange={e => setForm({ ...form, end_screen: { ...form.end_screen, cookieConsentDeclineLabel: e.target.value } })}
                    placeholder="Decline"
                  />
                </div>
              </div>
            )}
          </div>

          {/* Spam protection (backend/src/utils/spamCheck.js) */}
          <div className="card">
            <h3 style={{ marginBottom: 4 }}>Spam protection</h3>
            <p style={{ color: 'var(--text-light)', fontSize: 13, marginBottom: 16 }}>
              Catches bots (a hidden trap field, a submit seconds after the page loaded, a post that skipped the form)
              and fake contact details (throwaway or placeholder e-mail addresses, made-up phone numbers, names like
              “asdf”). Suspicious responses are kept under <strong>Responses → Spam</strong> and not sent to
              integrations, lodgely or calon until you release them — nothing is deleted. No third-party service is involved.
            </p>
            <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 15, fontWeight: 600, marginBottom: 12, cursor: 'pointer' }}>
              <input
                type="checkbox"
                checked={form.end_screen?.spam?.enabled !== false}
                onChange={e => setForm({ ...form, end_screen: { ...form.end_screen, spam: { ...form.end_screen?.spam, enabled: e.target.checked } } })}
                style={{ width: 20, height: 20, accentColor: 'var(--primary)' }}
              />
              Hold suspicious responses as spam
            </label>
            {form.end_screen?.spam?.enabled !== false && (
              <label style={{ display: 'flex', alignItems: 'center', gap: 10, fontSize: 14, cursor: 'pointer' }}>
                <input
                  type="checkbox"
                  checked={!!form.end_screen?.spam?.allowDisposable}
                  onChange={e => setForm({ ...form, end_screen: { ...form.end_screen, spam: { ...form.end_screen?.spam, allowDisposable: e.target.checked } } })}
                  style={{ width: 18, height: 18, accentColor: 'var(--primary)' }}
                />
                Accept disposable e-mail addresses (e.g. for a newsletter sign-up where that is fine)
              </label>
            )}
          </div>
        </div>
      )}

      {/* Integrations Tab */}
      {activeTab === 'integrations' && (
        <IntegrationsPanel formId={id} steps={form.steps} />
      )}

      {/* Embed Tab */}
      {activeTab === 'embed' && (
        <div className="card">
          <h3 style={{ marginBottom: 16 }}>Embed Form</h3>
          <p style={{ color: 'var(--text-light)', marginBottom: 24, fontSize: 14 }}>
            Copy the code and paste it into your landing page.
          </p>

          {/* Merge only the renamed field: the server row would replace every
              unsaved edit made on the other tabs. */}
          <SlugEditor
            form={form}
            onUpdated={(updated) => setForm(f => ({ ...f, slug: updated.slug }))}
            baseUrl={baseUrl}
          />

          {primaryHost && (
            <SubdomainEditor
              form={form}
              primaryHost={primaryHost}
              onUpdated={(updated) => setForm(f => ({ ...f, subdomain: updated.subdomain }))}
            />
          )}

          <div className="input-group">
            <label>Direct Link</label>
            <input className="input" readOnly value={`${baseUrl}/f/${form.slug}`} onClick={e => { e.target.select(); navigator.clipboard?.writeText(e.target.value); }} />
          </div>

          <div className="input-group">
            <label htmlFor="embed-code">iFrame Embed Code</label>
            <textarea id="embed-code" className="input" readOnly rows={12} value={embedSnippet({ baseUrl, slug: form.slug, prefillKeys: prefillParamKeys(form.steps) })} onClick={e => { e.target.select(); navigator.clipboard?.writeText(e.target.value); }} />
            <small style={{ color: 'var(--text-light)', fontSize: 12 }}>
              The script passes the page's UTM parameters and ad click IDs (gclid, gbraid, wbraid, fbclid) on to the form, so
              leads from an embedded form keep their campaign and reach the Google Ads / Meta conversion uploads. At submit,
              after cookie consent, it also hands the form this page's Meta Pixel cookies (_fbp, _fbc).
              {prefillParamKeys(form.steps).length > 0 && <> It forwards the parameters of the questions that prefill from the URL as well ({prefillParamKeys(form.steps).map(k => <code key={k} style={{ marginRight: 4 }}>{k}</code>)}) — copy the code again after changing those.</>}
              {' '}Keep it right after the iframe.
            </small>
          </div>

          <div className="input-group">
            <label htmlFor="embed-code-resize">iFrame with Auto-Resize</label>
            <textarea id="embed-code-resize" className="input" readOnly rows={18} value={embedSnippet({ baseUrl, slug: form.slug, autoResize: true, prefillKeys: prefillParamKeys(form.steps) })} onClick={e => { e.target.select(); navigator.clipboard?.writeText(e.target.value); }} />
          </div>

          {form.published ? (
            <a href={`/f/${form.slug}`} target="_blank" className="btn btn-primary" style={{ textDecoration: 'none' }}>
              Open Preview
            </a>
          ) : (
            <p style={{ color: 'var(--warning)', fontSize: 14 }}>Publish the form to embed it.</p>
          )}
        </div>
      )}
    </div>
  );
}

// "Test connection" button for a date-timeslot field's calon panel — hits the
// same admin-only proxy the editor otherwise never needs, just to prove the
// URL and resource slug actually resolve before the field goes live.
function CalonTestButton({ formId, baseUrl, resourceSlug }) {
  const [status, setStatus] = useState(null);
  const [testing, setTesting] = useState(false);

  async function test() {
    setTesting(true);
    setStatus(null);
    try {
      const result = await api.testCalonConnection(formId, { baseUrl, resourceSlug });
      setStatus({ ok: true, message: `Connected — ${result.slotCount} slot(s) free in the next 24h (${result.timezone}).` });
    } catch (err) {
      setStatus({ ok: false, message: err.message || 'Could not reach calon' });
    } finally {
      setTesting(false);
    }
  }

  return (
    <div style={{ marginTop: 12 }}>
      <button type="button" className="btn btn-sm btn-secondary" onClick={test} disabled={testing}>
        {testing ? 'Testing…' : 'Test connection'}
      </button>
      {status && (
        <p style={{ fontSize: 12, marginTop: 8, color: status.ok ? 'var(--success)' : 'var(--danger)' }}>
          {status.message}
        </p>
      )}
    </div>
  );
}

/* ===========================
   StepEditor - Collapsible question card
   =========================== */
// Which of the form's fields calon books under: the respondent's name, email and
// phone. "Automatic" (the default) mirrors the backend's fallback
// (models/calonBooking.js#requesterFor): the first Email and Phone fields, and
// the first Short Text field with a name autofill token — the email stands in
// for a missing name. calon can't book without an email.
function CalonRequesterFields({ step, allSteps, onChange }) {
  const fields = [];
  for (const s of allSteps) {
    if (s.type === 'group' && Array.isArray(s.fields)) fields.push(...s.fields);
    else fields.push(s);
  }
  const others = fields.filter(f => f.id !== step.id);
  const label = f => f.label || f.question || f.id;
  const byType = type => others.filter(f => f.type === type);
  const auto = {
    nameFieldId: others.find(f => f.type === 'text' && ['name', 'given-name'].includes(f.autocomplete)),
    emailFieldId: byType('email')[0],
    phoneFieldId: byType('phone')[0],
  };
  const pickers = [
    { key: 'nameFieldId', title: 'Name', options: others.filter(f => ['text', 'email'].includes(f.type)) },
    { key: 'emailFieldId', title: 'Email', options: byType('email') },
    { key: 'phoneFieldId', title: 'Phone', options: byType('phone') },
  ];
  const cfg = step.calon || {};
  const emailField = cfg.emailFieldId ? others.find(f => f.id === cfg.emailFieldId) : auto.emailFieldId;

  return (
    <div style={{ marginTop: 16 }}>
      <label style={{ fontSize: 13, fontWeight: 600 }}>Book under</label>
      <div className="cols-3" style={{ display: 'grid', gap: 16, marginTop: 8 }}>
        {pickers.map(({ key, title, options }) => (
          <div className="input-group" key={key}>
            <label>{title}</label>
            <select className="input" value={cfg[key] || ''} onChange={e => onChange({ calon: { ...cfg, [key]: e.target.value } })}>
              <option value="">{auto[key] ? `Automatic (${label(auto[key])})` : key === 'nameFieldId' ? 'Automatic (the email)' : 'Automatic (none)'}</option>
              {options.map(f => <option key={f.id} value={f.id}>{label(f)}</option>)}
            </select>
          </div>
        ))}
      </div>
      {!emailField ? (
        <p style={{ fontSize: 12, color: 'var(--danger)', margin: '8px 0 0' }}>
          Add an Email Address field to this form — calon needs an email to book, so submissions can't go through without one.
        </p>
      ) : !emailField.required && (
        <p style={{ fontSize: 12, color: 'var(--text-light)', margin: '8px 0 0' }}>
          Tip: make "{label(emailField)}" required — a visitor who leaves it empty can't book.
        </p>
      )}
    </div>
  );
}

function StepEditor({ formId, step, index, total, allSteps, expanded, onToggle, onChange, onChangeType, onMove, onCombine, onSplit, onRemove }) {
  const isGroup = step.type === 'group';
  const fieldDef = isGroup ? null : FIELD_TYPE_MAP[step.type];
  // Combining is only offered between two adjacent single questions (max 2 per step).
  const canCombineAbove = !isGroup && index > 0 && allSteps[index - 1]?.type !== 'group';
  const canCombineBelow = !isGroup && index < total - 1 && allSteps[index + 1]?.type !== 'group';
  const groupSummary = isGroup
    ? (step.fields || []).map(f => f.label || f.question || f.type).join('  +  ')
    : '';
  const hasAutofillTip = (isGroup ? (step.fields || []) : [step]).some(f => suggestAutofill(f));
  const dupes = duplicateKeys(allSteps);
  const headerKeys = (isGroup ? (step.fields || []) : [step]).map(f => f.key).filter(Boolean);

  return (
    <div className={`card step-card${expanded ? ' open' : ''}`}>
      {/* Collapsed header - always visible */}
      <div className={`step-header${expanded ? ' expanded' : ''}`} onClick={onToggle}>
        <span className="step-index">{index + 1}</span>
        <span className="glyph" aria-hidden="true">{isGroup ? '+' : (fieldDef?.glyph || 'Aa')}</span>
        <div className="step-header-main">
          <span className={`step-row-question${!isGroup && !step.question ? ' is-empty' : ''}`}>
            {isGroup ? groupSummary : (step.question || 'No question set')}
          </span>
          {headerKeys.map(k => (
            <code key={k} className={`key-chip${dupes.has(k) ? ' key-chip-dupe' : ''}`} title="Field key — used in CSV exports, webhooks and lodgely">{k}</code>
          ))}
          {hasAutofillTip && (
            <span className="badge" style={{ fontSize: 11, borderColor: 'var(--amber)', color: 'var(--text)' }} title="Open this question to see how browsers could prefill it">
              Autofill tip
            </span>
          )}
        </div>
        <span className="step-type">{isGroup ? 'Combined step' : (fieldDef?.label || step.type)}</span>
        <div className="step-actions" onClick={e => e.stopPropagation()}>
          <button className="btn btn-sm btn-secondary btn-icon" onClick={() => onMove(-1)} disabled={index === 0} title="Move up" aria-label="Move up">&uarr;</button>
          <button className="btn btn-sm btn-secondary btn-icon" onClick={() => onMove(1)} disabled={index === total - 1} title="Move down" aria-label="Move down">&darr;</button>
          {canCombineAbove && (
            <button className="btn btn-sm btn-secondary" onClick={() => onCombine(-1)} title="Combine with the question above">&uarr; Combine</button>
          )}
          {canCombineBelow && (
            <button className="btn btn-sm btn-secondary" onClick={() => onCombine(1)} title="Combine with the question below">&darr; Combine</button>
          )}
          {isGroup && (
            <button className="btn btn-sm btn-secondary" onClick={onSplit} title="Split back into separate questions">Split</button>
          )}
          <button className="btn btn-sm btn-danger btn-icon" onClick={onRemove} title="Remove question" aria-label="Remove question">&#x2715;</button>
        </div>
        <span className="step-chevron" aria-hidden="true">{expanded ? '\u2303' : '\u2304'}</span>
      </div>

      {/* Expanded content */}
      {expanded && (
        <div className="step-body">
          {isGroup ? (
            <GroupFieldsEditor step={step} allSteps={allSteps} onChange={onChange} />
          ) : (<>
          {/* Field Type Selector - visual grid */}
          <div className="input-group">
            <label>Field Type</label>
            <div className="type-pick-grid">
              {FIELD_TYPES.map(ft => (
                <button
                  key={ft.value}
                  type="button"
                  onClick={() => onChangeType(ft.value)}
                  className={`type-pick${step.type === ft.value ? ' active' : ''}`}
                  aria-pressed={step.type === ft.value}
                >
                  <span className="glyph" aria-hidden="true">{ft.glyph}</span>
                  {ft.label}
                </button>
              ))}
            </div>
          </div>

          <div className="cols-2" style={{ display: 'grid', gap: 16, marginTop: 16 }}>
            <div className="input-group">
              <label>Question</label>
              <input className="input" value={step.question || ''} onChange={e => onChange({ question: e.target.value })} placeholder="Your question..." />
            </div>
            <div className="input-group">
              <label>Label</label>
              <input className="input" value={step.label || ''} onChange={e => onChange({ label: e.target.value })} placeholder="e.g. Name, Email..." />
            </div>
          </div>

          <FieldKeyEditor field={step} duplicate={dupes.has(step.key)} onChange={onChange} />

          {/* Placeholder - not for types that don't use it */}
          {!['select', 'multi-select', 'yes-no', 'rating', 'image-select', 'address', 'date-timeslot'].includes(step.type) && (
            <div className="input-group" style={{ marginTop: 12 }}>
              <label>Placeholder</label>
              <input className="input" value={step.placeholder || ''} onChange={e => onChange({ placeholder: e.target.value })} placeholder="Placeholder text..." />
            </div>
          )}

          <div className="input-group" style={{ marginTop: 12 }}>
            <label>Help text (optional)</label>
            <input className="input" value={step.description || ''} onChange={e => onChange({ description: e.target.value || undefined })} placeholder="Shown under the question" />
          </div>

          {step.type === 'text' && <AutofillEditor field={step} onChange={onChange} />}
          {isUrlPrefillable(step) && <UrlPrefillEditor field={step} onChange={onChange} />}

          {/* Options for select types */}
          {(step.type === 'select' || step.type === 'multi-select') && (
            <>
              <div className="input-group" style={{ marginTop: 12 }}>
                <label>Options</label>
                {step.pricingFilter?.enabled ? (
                  <PricingOptionsEditor
                    options={step.options || []}
                    onChange={options => onChange({ options })}
                  />
                ) : (
                  <OptionsTextarea options={step.options || []} onChange={onChange} />
                )}
              </div>
              {step.type === 'multi-select' && (
                <OtherOptionEditor step={step} onChange={onChange} />
              )}
              <PricingFilterEditor
                pricingFilter={step.pricingFilter}
                allSteps={allSteps}
                currentStepId={step.id}
                options={step.options || []}
                onChange={(pf, opts) => onChange({ pricingFilter: pf, ...(opts !== undefined ? { options: opts } : {}) })}
              />
            </>
          )}

          {/* Image/Icon Select - visual editor */}
          {step.type === 'image-select' && (
            <ImageSelectEditor
              options={step.options || []}
              onChange={options => onChange({ options })}
            />
          )}

          {/* File upload config */}
          {step.type === 'file-upload' && (
            <div className="cols-2" style={{ display: 'grid', gap: 16, marginTop: 12 }}>
              <div className="input-group">
                <label>Accepted File Types</label>
                <input className="input" value={step.accept || '.pdf,.jpg,.png,.doc,.docx'} onChange={e => onChange({ accept: e.target.value })} placeholder=".pdf,.jpg,.png" />
                <span style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4, display: 'block' }}>Comma-separated extensions</span>
              </div>
              <div className="input-group">
                <label>Max File Size (MB)</label>
                <input className="input" type="number" min={1} max={MAX_UPLOAD_MB} value={step.maxSizeMB || 10} onChange={e => onChange({ maxSizeMB: parseInt(e.target.value) || 10 })} style={{ width: 100 }} />
                <span style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4, display: 'block' }}>
                  {Number(step.maxSizeMB) > MAX_UPLOAD_MB
                    ? `Files over ${MAX_UPLOAD_MB} MB can't be sent with a submission, so ${MAX_UPLOAD_MB} MB is the limit that applies.`
                    : `Up to ${MAX_UPLOAD_MB} MB`}
                </span>
              </div>
            </div>
          )}

          {/* Address sub-fields config */}
          {step.type === 'address' && (
            <div style={{ marginTop: 12, padding: 16, background: 'var(--panel)', borderRadius: 10 }}>
              <p style={{ fontSize: 13, color: 'var(--text-light)', marginBottom: 8 }}>
                This field automatically collects: <strong>Street</strong>, <strong>Postal Code</strong>, <strong>City</strong>, and optionally <strong>Country</strong>.
              </p>

              {/* Custom placeholder labels for core sub-fields */}
              <div style={{ marginBottom: 12 }}>
                <p style={{ fontSize: 13, color: 'var(--text-light)', marginBottom: 8 }}>Field labels (leave blank to use defaults):</p>
                <div className="cols-2" style={{ display: 'grid', gap: 8 }}>
                  <input className="input" value={(step.addressLabels || {}).street || ''} onChange={e => onChange({ addressLabels: { ...(step.addressLabels || {}), street: e.target.value } })} placeholder="Street and house number *" />
                  <input className="input" value={(step.addressLabels || {}).postalCode || ''} onChange={e => onChange({ addressLabels: { ...(step.addressLabels || {}), postalCode: e.target.value } })} placeholder="Postal code *" />
                  <input className="input" value={(step.addressLabels || {}).city || ''} onChange={e => onChange({ addressLabels: { ...(step.addressLabels || {}), city: e.target.value } })} placeholder="City *" />
                  <input className="input" value={(step.addressLabels || {}).country || ''} onChange={e => onChange({ addressLabels: { ...(step.addressLabels || {}), country: e.target.value } })} placeholder="Country (optional)" />
                </div>
              </div>

              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
                <input type="checkbox" checked={step.showCountry !== false} onChange={e => onChange({ showCountry: e.target.checked })} />
                Include country field
              </label>

              {/* Custom fields */}
              <div style={{ marginTop: 16 }}>
                <p style={{ fontSize: 13, color: 'var(--text-light)', marginBottom: 8 }}>Custom sub-fields:</p>
                {(step.customFields || []).map((field, idx) => (
                  <div key={idx} style={{ background: 'var(--panel-alt)', padding: 12, borderRadius: 8, marginBottom: 8, border: '1px solid var(--border)' }}>
                    <div style={{ display: 'flex', gap: 8, marginBottom: 8 }}>
                      <select className="input" value={field.type} onChange={e => {
                        const updated = [...(step.customFields || [])];
                        updated[idx] = { ...field, type: e.target.value };
                        onChange({ customFields: updated });
                      }} style={{ width: 120 }}>
                        <option value="text">Text</option>
                        <option value="dropdown">Dropdown</option>
                        <option value="radio">Radio</option>
                      </select>
                      <input className="input" value={field.label || ''} onChange={e => {
                        const updated = [...(step.customFields || [])];
                        updated[idx] = { ...field, label: e.target.value };
                        onChange({ customFields: updated });
                      }} placeholder="Label" style={{ flex: 1 }} />
                      {field.key && <code title="Field key (follows the label)" style={{ alignSelf: 'center', fontSize: 11, color: 'var(--text-light)' }}>{field.key}</code>}
                      <button className="btn btn-sm btn-secondary" onClick={() => {
                        const updated = (step.customFields || []).filter((_, i) => i !== idx);
                        onChange({ customFields: updated });
                      }}>×</button>
                    </div>
                    {(field.type === 'dropdown' || field.type === 'radio') && (
                      <input className="input" value={field.options || ''} onChange={e => {
                        const updated = [...(step.customFields || [])];
                        updated[idx] = { ...field, options: e.target.value };
                        onChange({ customFields: updated });
                      }} placeholder="Options (comma-separated)" style={{ width: '100%' }} />
                    )}
                  </div>
                ))}
                <button className="btn btn-sm btn-secondary" onClick={() => {
                  const newField = { type: 'text', label: '', id: `custom_${Date.now()}` };
                  onChange({ customFields: [...(step.customFields || []), newField] });
                }}>+ Add custom field</button>
              </div>
            </div>
          )}

          {/* Rating max config */}
          {step.type === 'rating' && (
            <div className="input-group" style={{ marginTop: 12 }}>
              <label>Max Stars</label>
              <input className="input" type="number" min={3} max={10} value={step.max || 5} onChange={e => onChange({ max: parseInt(e.target.value) || 5 })} style={{ width: 100 }} />
            </div>
          )}

          {/* Number range, stepper size and prefilled start value */}
          {step.type === 'number' && (
            <>
              <div className="cols-2" style={{ display: 'grid', gap: 16, marginTop: 12 }}>
                <div className="input-group">
                  <label>Min</label>
                  <input className="input" type="number" value={step.min ?? ''} onChange={e => onChange({ min: e.target.value ? parseInt(e.target.value) : undefined })} placeholder="No minimum" />
                </div>
                <div className="input-group">
                  <label>Max</label>
                  <input className="input" type="number" value={step.max ?? ''} onChange={e => onChange({ max: e.target.value ? parseInt(e.target.value) : undefined })} placeholder="No maximum" />
                </div>
              </div>
              <div className="cols-2" style={{ display: 'grid', gap: 16, marginTop: 12 }}>
                <div className="input-group">
                  <label>Step size</label>
                  <input className="input" type="number" min={1} value={step.stepSize ?? ''} onChange={e => onChange({ stepSize: e.target.value ? parseInt(e.target.value) : undefined })} placeholder="1" />
                  <span style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4, display: 'block' }}>How much one +/&minus; click changes the number.</span>
                </div>
                <div className="input-group">
                  <label>Start value</label>
                  <input className="input" type="number" value={step.defaultValue ?? ''} onChange={e => onChange({ defaultValue: e.target.value !== '' ? parseInt(e.target.value) : undefined })} placeholder="Empty" />
                  <span style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4, display: 'block' }}>The field starts at this value, so the visitor only needs a few clicks to adjust it. Useful when 0 or 1 is an unlikely answer. Leave empty to start blank.</span>
                </div>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, marginTop: 12 }}>
                <input type="checkbox" checked={step.hideStepper || false} onChange={e => onChange({ hideStepper: e.target.checked })} />
                Hide the +/&minus; buttons (plain input only)
              </label>
            </>
          )}

          {/* Date: single day vs. timeframe, plus the selectable window */}
          {step.type === 'date' && (
            <>
              <div className="input-group" style={{ marginTop: 12 }}>
                <label>Selection mode</label>
                <select className="input" value={step.dateMode || 'single'} onChange={e => onChange({ dateMode: e.target.value })}>
                  <option value="single">Single day</option>
                  <option value="range">Date range (from &ndash; to)</option>
                </select>
                <span style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4, display: 'block' }}>
                  A calendar is always visible on the step. In range mode the visitor picks a start and an end day, and the answer is stored as "2026-08-10 &ndash; 2026-08-14".
                </span>
              </div>
              <div className="cols-2" style={{ display: 'grid', gap: 16, marginTop: 12 }}>
                <div className="input-group">
                  <label>Earliest date</label>
                  <input className="input" type="date" value={step.minDate || ''} onChange={e => onChange({ minDate: e.target.value || undefined })} />
                </div>
                <div className="input-group">
                  <label>Latest date</label>
                  <input className="input" type="date" value={step.maxDate || ''} onChange={e => onChange({ maxDate: e.target.value || undefined })} />
                </div>
              </div>
              <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, marginTop: 12 }}>
                <input type="checkbox" checked={step.disablePast || false} onChange={e => onChange({ disablePast: e.target.checked })} />
                Don't allow dates in the past
              </label>
            </>
          )}

          {/* Date & Timeslot: standalone slot generation, plus an optional calon connection */}
          {step.type === 'date-timeslot' && (
            <>
              <div className="cols-3" style={{ display: 'grid', gap: 16, marginTop: 12 }}>
                <div className="input-group">
                  <label>Slot length (minutes)</label>
                  <input className="input" type="number" min={5} value={step.durationMin ?? 30} onChange={e => onChange({ durationMin: parseInt(e.target.value) || 30 })} />
                </div>
                <div className="input-group">
                  <label>Daily window</label>
                  <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
                    <input className="input" type="time" value={step.windowStart || '09:00'} onChange={e => onChange({ windowStart: e.target.value })} style={{ minWidth: 0 }} />
                    <span>&ndash;</span>
                    <input className="input" type="time" value={step.windowEnd || '17:00'} onChange={e => onChange({ windowEnd: e.target.value })} style={{ minWidth: 0 }} />
                  </div>
                </div>
                <div className="input-group">
                  <label>Days ahead selectable</label>
                  <input className="input" type="number" min={1} max={31} value={step.rangeDays ?? 14} onChange={e => onChange({ rangeDays: parseInt(e.target.value) || 14 })} />
                </div>
              </div>
              <span style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4, display: 'block' }}>
                Used to generate the selectable times. With calon connected (below), calon's own scheduling rules decide which times are offered; the slot length is still the length asked for and booked there.
              </span>

              <div style={{ marginTop: 16, padding: 16, background: 'var(--panel)', borderRadius: 10 }}>
                <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
                  <input type="checkbox" checked={step.calon?.enabled || false} onChange={e => onChange({ calon: { ...(step.calon || {}), enabled: e.target.checked } })} />
                  Connect to calon: real-time availability and booking
                </label>
                <p style={{ fontSize: 12, color: 'var(--text-light)', margin: '8px 0 0' }}>
                  Optional — calon is a separate, self-hosted booking tool
                  (<a href="https://github.com/vidual-labs/calon" target="_blank" rel="noopener noreferrer">vidual-labs/calon</a>).
                  Connected, visitors only see times calon reports as free, and on submit the picked
                  time is booked in calon — which also writes it into the calendar connected there. A
                  time taken in the meantime sends the visitor back to pick another. With no
                  connection, visitors pick from the generated times above with no conflict checking
                  and nothing is booked, which still works fine for a simple lead form.
                </p>

                {step.calon?.enabled && (
                  <>
                    <div className="cols-2-1" style={{ display: 'grid', gap: 16, marginTop: 12 }}>
                      <div className="input-group">
                        <label>calon URL</label>
                        <input className="input" value={step.calon?.baseUrl || ''} onChange={e => onChange({ calon: { ...(step.calon || {}), baseUrl: e.target.value } })} placeholder="https://calon.example.com" />
                      </div>
                      <div className="input-group">
                        <label>Calendar (resource slug)</label>
                        <input className="input" value={step.calon?.resourceSlug || 'default'} onChange={e => onChange({ calon: { ...(step.calon || {}), resourceSlug: e.target.value } })} placeholder="default" />
                      </div>
                    </div>
                    {step.calon?.baseUrl && (
                      <CalonTestButton formId={formId} baseUrl={step.calon.baseUrl} resourceSlug={step.calon.resourceSlug} />
                    )}
                    <CalonRequesterFields step={step} allSteps={allSteps} onChange={onChange} />
                  </>
                )}
              </div>
            </>
          )}

          <div style={{ display: 'flex', gap: 24, marginTop: 16 }}>
            <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
              <input type="checkbox" checked={step.required || false} onChange={e => onChange({ required: e.target.checked })} />
              Required
            </label>
          </div>

          {/* Conditional Logic */}
          <ConditionEditor
            condition={step.condition}
            allSteps={allSteps}
            currentStepId={step.id}
            onChange={condition => onChange({ condition })}
          />
          </>)}
        </div>
      )}
    </div>
  );
}

/* ===========================
   GroupFieldsEditor - edits the two sub-fields of a combined step
   =========================== */
function GroupFieldsEditor({ step, allSteps, onChange }) {
  const fields = step.fields || [];

  const dupes = duplicateKeys(allSteps);

  function updateField(i, changes) {
    onChange({ fields: fields.map((f, idx) => (idx === i ? { ...f, ...changes } : f)) });
  }

  // Reorder questions inside the step. The first one gets the cursor on the
  // public form, so this is how an operator picks which field starts focused.
  function moveField(i, dir) {
    const target = i + dir;
    if (target < 0 || target >= fields.length) return;
    const next = [...fields];
    [next[i], next[target]] = [next[target], next[i]];
    onChange({ fields: next });
  }

  function changeFieldType(i, newType) {
    const def = FIELD_TYPE_MAP[newType];
    const d = def?.defaults || {};
    onChange({
      fields: fields.map((f, idx) => (idx === i ? {
        id: f.id,
        key: f.key,
        ...(f.keyCustom ? { keyCustom: true } : {}),
        type: newType,
        question: d.question || '',
        label: d.label || '',
        placeholder: d.placeholder || '',
        required: f.required || false,
        ...(d.options ? { options: d.options } : {}),
      } : f)),
    });
  }

  return (
    <>
      <p style={{ fontSize: 13, color: 'var(--text-light)', marginBottom: 16 }}>
        This step shows {fields.length === 2 ? 'two' : fields.length} questions on one screen. Use <strong>Split</strong> on the step header to separate them again.
      </p>
      {fields.map((f, i) => (
        <div key={f.id} style={{ border: '1px solid var(--border)', borderRadius: 10, padding: 16, marginBottom: 12 }}>
          <div style={{ display: 'flex', alignItems: 'center', justifyContent: 'space-between', marginBottom: 12 }}>
            <div style={{ fontSize: 13, fontWeight: 600 }}>
              Question {i + 1}{i === 0 && <span style={{ fontWeight: 400, color: 'var(--text-light)' }}> · gets the cursor first</span>}
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              <button className="btn btn-sm btn-secondary" onClick={() => moveField(i, -1)} disabled={i === 0} title="Move this question up">&uarr;</button>
              <button className="btn btn-sm btn-secondary" onClick={() => moveField(i, 1)} disabled={i === fields.length - 1} title="Move this question down">&darr;</button>
            </div>
          </div>
          <SubFieldEditor
            field={f}
            duplicate={dupes.has(f.key)}
            onChange={changes => updateField(i, changes)}
            onChangeType={type => changeFieldType(i, type)}
          />
        </div>
      ))}

      {/* Either/or requirement across the fields */}
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, marginBottom: 4 }}>
        <input type="checkbox" checked={!!step.requireOne} onChange={e => onChange({ requireOne: e.target.checked })} />
        Require at least one answer (any field)
      </label>
      <p style={{ fontSize: 12, color: 'var(--text-light)', marginBottom: 8 }}>
        The visitor must fill in at least one of them. Use each field's own <strong>Required</strong> toggle to force that specific field instead.
      </p>

      {/* The combined step is shown/hidden as a unit via a group-level condition. */}
      <ConditionEditor
        condition={step.condition}
        allSteps={allSteps}
        currentStepId={step.id}
        onChange={condition => onChange({ condition })}
      />
    </>
  );
}

/* ===========================
   SubFieldEditor - compact editor for a single field inside a combined step
   =========================== */
/* ===========================
   FieldKeyEditor - the field's stable key (CSV, webhooks, lodgely, conditions)
   =========================== */
// The key follows the label until the operator types one (`keyCustom`);
// clearing the input hands it back to the label. Conditions referencing the
// key are rewritten on every rename (utils/fieldKeys.js#syncFieldKeys).
function FieldKeyEditor({ field, duplicate, onChange }) {
  const custom = !!field.keyCustom;
  const value = field.key || '';
  const invalid = custom && value !== '' && !KEY_RE.test(value);
  return (
    <div className="input-group" style={{ marginTop: 12 }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
        Field key
        {custom && (
          <button type="button" className="btn btn-sm btn-secondary" style={{ padding: '0 8px', fontSize: 11 }} onClick={() => onChange({ key: undefined, keyCustom: undefined })} title="Derive the key from the label again">
            ↺ follow label
          </button>
        )}
      </label>
      <input
        className="input"
        value={value}
        onChange={e => {
          const typed = normalizeTypedKey(e.target.value);
          if (typed === '') onChange({ key: undefined, keyCustom: undefined });
          else onChange({ key: typed, keyCustom: true });
        }}
        spellCheck={false}
        style={{ fontFamily: 'ui-monospace, SFMono-Regular, Menlo, monospace', fontSize: 13, borderColor: duplicate || invalid ? 'var(--danger)' : undefined }}
      />
      <p style={{ fontSize: 12, color: duplicate || invalid ? 'var(--danger)' : 'var(--text-light)', marginTop: 4 }}>
        {duplicate
          ? 'Another field already uses this key — the form cannot be saved until it is unique.'
          : invalid
            ? 'Lower-case letters, digits and underscores only, starting with a letter.'
            : custom
              ? 'Fixed by you. Lead tools such as lodgely map this field by its key, so keep it stable once leads are flowing.'
              : 'Derived from the label; lead tools such as lodgely map this field by its key. Edit to fix it.'}
      </p>
    </div>
  );
}

/* ===========================
   AutofillEditor - lets browsers prefill a Short Text field
   =========================== */
// `autocomplete` undefined = never decided (a detected meaning shows a hint);
// '' = operator chose "none"/dismissed the hint; otherwise a token from
// TEXT_AUTOFILL_OPTIONS.
function AutofillEditor({ field, onChange }) {
  const suggestion = suggestAutofill(field);

  function switchType(type) {
    const defaults = FIELD_TYPE_MAP[type]?.defaults || {};
    const textDefault = FIELD_TYPE_MAP.text.defaults.placeholder;
    // Keep the operator's wording; only swap a generic placeholder for the new type's.
    const placeholder = !field.placeholder || field.placeholder === textDefault ? defaults.placeholder : field.placeholder;
    onChange({ type, placeholder, autocomplete: undefined });
  }

  return (
    <>
      {suggestion && (
        <div style={{ marginTop: 12, padding: 12, borderRadius: 10, border: '1px solid rgba(253,203,110,0.8)', background: 'rgba(253,203,110,0.12)', fontSize: 13 }}>
          <div style={{ marginBottom: 8 }}>
            <strong>Tip:</strong> {suggestion.kind === 'type' ? (
              <>This looks like a <strong>{suggestion.label.toLowerCase()}</strong> question. Use the <strong>{suggestion.label}</strong> field type so browsers can prefill it from the visitor's saved details, mobile devices show the right keyboard, and the answer is validated.</>
            ) : (
              <>This looks like a <strong>{textAutofillLabel(suggestion.token).toLowerCase()}</strong> field. Let browsers prefill it from the visitor's saved details. Contact fields that need typing are where most visitors drop off.</>
            )}
          </div>
          <div style={{ display: 'flex', gap: 8 }}>
            {suggestion.kind === 'type' ? (
              <button className="btn btn-sm btn-primary" onClick={() => switchType(suggestion.type)}>Switch to {suggestion.label}</button>
            ) : (
              <button className="btn btn-sm btn-primary" onClick={() => onChange({ autocomplete: suggestion.token })}>Enable autofill as {textAutofillLabel(suggestion.token)}</button>
            )}
            <button className="btn btn-sm btn-secondary" onClick={() => onChange({ autocomplete: '' })}>Dismiss</button>
          </div>
        </div>
      )}
      <div className="input-group" style={{ marginTop: 12 }}>
        <label>Browser Autofill</label>
        <select className="input" value={field.autocomplete || ''} onChange={e => onChange({ autocomplete: e.target.value })}>
          <option value="">None</option>
          {TEXT_AUTOFILL_OPTIONS.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
        </select>
        <span style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4, display: 'block' }}>
          Tells browsers what this field holds, so they can offer the visitor's saved name, company, etc. Email, phone, website and address fields do this automatically.
        </span>
      </div>
    </>
  );
}

/* ===========================
   UrlPrefillEditor - answer a choice question from the form link
   =========================== */
// `urlPrefill` undefined/disabled = off. The parameter is the field's key; see
// urlPrefill.js for how a value is matched to an option.
function UrlPrefillEditor({ field, onChange }) {
  const cfg = field.urlPrefill || {};
  const enabled = !!cfg.enabled;
  const example = (() => {
    if (field.type === 'yes-no') return 'yes';
    const first = (field.options || [])[0];
    const label = typeof first === 'string' ? first : (first?.label ?? first?.value);
    return normalizeChoice(label) || 'option';
  })();
  const param = field.key || 'key';
  return (
    <div className="input-group" style={{ marginTop: 12 }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
        <input type="checkbox" checked={enabled} onChange={e => onChange({ urlPrefill: e.target.checked ? { enabled: true, skip: cfg.skip !== false } : undefined })} />
        Prefill from URL parameter
      </label>
      {enabled && (
        <>
          <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, marginTop: 8 }}>
            <input type="checkbox" checked={cfg.skip !== false} onChange={e => onChange({ urlPrefill: { ...cfg, enabled: true, skip: e.target.checked } })} />
            Skip this question when the link answers it
          </label>
          <span style={{ fontSize: 11, color: 'var(--text-light)', marginTop: 4, display: 'block' }}>
            Link to the form with <code>?{param}={example}</code> to answer this question in advance. The parameter is the field key;
            the value is an option's value or label (case, spaces and dashes don't matter){field.type === 'multi-select' ? ', several separated by commas' : ''}.
            A value that matches no option is ignored and the question is shown as usual.
          </span>
        </>
      )}
    </div>
  );
}

function SubFieldEditor({ field, duplicate, onChange, onChangeType }) {
  return (
    <>
      <div className="input-group">
        <label>Field Type</label>
        <div className="type-pick-grid">
          {FIELD_TYPES.map(ft => (
            <button
              key={ft.value}
              type="button"
              onClick={() => onChangeType(ft.value)}
              className={`type-pick${field.type === ft.value ? ' active' : ''}`}
              aria-pressed={field.type === ft.value}
            >
              <span className="glyph" aria-hidden="true">{ft.glyph}</span>
              {ft.label}
            </button>
          ))}
        </div>
      </div>

      <div className="cols-2" style={{ display: 'grid', gap: 16, marginTop: 16 }}>
        <div className="input-group">
          <label>Question</label>
          <input className="input" value={field.question || ''} onChange={e => onChange({ question: e.target.value })} placeholder="Your question..." />
        </div>
        <div className="input-group">
          <label>Label</label>
          <input className="input" value={field.label || ''} onChange={e => onChange({ label: e.target.value })} placeholder="e.g. Name, Email..." />
        </div>
      </div>

      <FieldKeyEditor field={field} duplicate={duplicate} onChange={onChange} />

      {!['select', 'multi-select', 'yes-no', 'rating', 'image-select', 'address'].includes(field.type) && (
        <div className="input-group" style={{ marginTop: 12 }}>
          <label>Placeholder</label>
          <input className="input" value={field.placeholder || ''} onChange={e => onChange({ placeholder: e.target.value })} placeholder="Placeholder text..." />
        </div>
      )}

      {field.type === 'text' && <AutofillEditor field={field} onChange={onChange} />}
      {isUrlPrefillable(field) && <UrlPrefillEditor field={field} onChange={onChange} />}

      {(field.type === 'select' || field.type === 'multi-select') && (
        <div className="input-group" style={{ marginTop: 12 }}>
          <label>Options</label>
          <OptionsTextarea options={field.options || []} onChange={onChange} />
        </div>
      )}

      {field.type === 'multi-select' && (
        <OtherOptionEditor step={field} onChange={onChange} />
      )}

      <div style={{ display: 'flex', gap: 24, marginTop: 16 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
          <input type="checkbox" checked={field.required || false} onChange={e => onChange({ required: e.target.checked })} />
          Required
        </label>
      </div>
    </>
  );
}

/* ===========================
   SlugEditor - editable form URL slug
   =========================== */
const SLUG_REGEX = /^[a-z0-9]+(-[a-z0-9]+)*$/;
const SLUG_MIN = 3;
const SLUG_MAX = 60;
const SLUG_RESERVED = new Set([
  'admin', 'api', 'login', 'logout', 'embed', 'f',
  'dashboard', 'forms', 'public', 'assets', 'static',
  'settings', 'auth', 'signup', 'signin', 'register',
  'health', 'robots', 'sitemap', 'favicon', 'www',
]);

function validateSlugClient(slug) {
  if (slug.length < SLUG_MIN) return `At least ${SLUG_MIN} characters required.`;
  if (slug.length > SLUG_MAX) return `At most ${SLUG_MAX} characters allowed.`;
  if (!SLUG_REGEX.test(slug)) return 'Use only lowercase letters, digits, and hyphens (no leading/trailing or consecutive hyphens).';
  if (SLUG_RESERVED.has(slug)) return `"${slug}" is reserved and cannot be used.`;
  return '';
}

function SlugEditor({ form, onUpdated, baseUrl }) {
  const [value, setValue] = useState(form.slug);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => { setValue(form.slug); }, [form.slug]);

  const trimmed = value.trim();
  const clientError = trimmed && trimmed !== form.slug ? validateSlugClient(trimmed) : '';
  const dirty = trimmed !== form.slug;
  const canSave = dirty && !clientError && !saving;

  async function save() {
    setError('');
    setSaved(false);
    setSaving(true);
    try {
      const { form: updated } = await api.updateForm(form.id, { slug: trimmed });
      onUpdated(updated);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setError(err.message || 'Failed to update URL');
    } finally {
      setSaving(false);
    }
  }

  const displayError = error || clientError;

  return (
    <div className="input-group">
      <label>Form URL</label>
      <div className="affix-row">
        <div className="affix-group">
          <div className="affix affix-before" title={`${baseUrl}/f/`}>
            {baseUrl}/f/
          </div>
          <input
            className="input"
            value={value}
            onChange={e => setValue(e.target.value)}
            spellCheck={false}
            style={{
              borderRadius: '0 8px 8px 0',
              borderLeft: 'none',
              flex: 1,
              minWidth: 0,
              fontFamily: 'monospace',
            }}
            onKeyDown={e => { if (e.key === 'Enter' && canSave) save(); }}
          />
        </div>
        <button
          className="btn btn-primary"
          onClick={save}
          disabled={!canSave}
          style={{ whiteSpace: 'nowrap' }}
        >
          {saving ? 'Saving...' : 'Update URL'}
        </button>
      </div>
      <div style={{ marginTop: 6, minHeight: 18, fontSize: 12 }}>
        {displayError ? (
          <span style={{ color: 'var(--danger)' }}>{displayError}</span>
        ) : saved ? (
          <span style={{ color: 'var(--success)' }}>URL updated. The previous URL will redirect to the new one.</span>
        ) : (
          <span style={{ color: 'var(--text-light)' }}>Lowercase letters, digits and hyphens. 3–60 characters.</span>
        )}
      </div>
    </div>
  );
}

/* ===========================
   SubdomainEditor - bind a form to a vanity subdomain of the operator host
   =========================== */
const SUBDOMAIN_RESERVED = new Set([
  'www', 'api', 'admin', 'app', 'mail', 'ftp', 'dashboard',
  'auth', 'login', 'logout', 'status', 'blog', 'docs', 'help',
  'support', 'cdn', 'static', 'assets', 'embed', 'public',
  'mx', 'smtp', 'imap', 'pop', 'pop3', 'ns', 'ns1', 'ns2',
  'autodiscover', 'autoconfig', 'webmail',
]);

function validateSubdomainClient(value) {
  if (value.length < SLUG_MIN) return `At least ${SLUG_MIN} characters required.`;
  if (value.length > SLUG_MAX) return `At most ${SLUG_MAX} characters allowed.`;
  if (!SLUG_REGEX.test(value)) return 'Use only lowercase letters, digits, and hyphens (no leading/trailing or consecutive hyphens).';
  if (SUBDOMAIN_RESERVED.has(value)) return `"${value}" is reserved and cannot be used as a subdomain.`;
  return '';
}

function SubdomainEditor({ form, primaryHost, onUpdated }) {
  const current = form.subdomain || '';
  const [value, setValue] = useState(current);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState('');
  const [saved, setSaved] = useState(false);

  useEffect(() => { setValue(form.subdomain || ''); }, [form.subdomain]);

  const trimmed = value.trim().toLowerCase();
  const dirty = trimmed !== (current || '');
  const clientError = trimmed && dirty ? validateSubdomainClient(trimmed) : '';
  const canSave = dirty && !clientError && !saving;

  async function save(newValue) {
    setError('');
    setSaved(false);
    setSaving(true);
    try {
      const { form: updated } = await api.updateForm(form.id, { subdomain: newValue || null });
      onUpdated(updated);
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    } catch (err) {
      setError(err.message || 'Failed to update subdomain');
    } finally {
      setSaving(false);
    }
  }

  const displayError = error || clientError;

  return (
    <div className="input-group">
      <label>Custom subdomain (optional)</label>
      <div className="affix-row">
        <div className="affix-group">
          <input
            className="input"
            value={value}
            onChange={e => setValue(e.target.value)}
            placeholder="acme"
            spellCheck={false}
            style={{
              borderRadius: '8px 0 0 8px',
              flex: 1,
              minWidth: 0,
              fontFamily: 'monospace',
            }}
            onKeyDown={e => { if (e.key === 'Enter' && canSave) save(trimmed); }}
          />
          <div className="affix affix-after" title={`.${primaryHost}`}>
            .{primaryHost}
          </div>
        </div>
        <button
          className="btn btn-primary"
          onClick={() => save(trimmed)}
          disabled={!canSave}
          style={{ whiteSpace: 'nowrap' }}
        >
          {saving ? 'Saving...' : 'Update'}
        </button>
        {current && !dirty && (
          <button
            className="btn btn-secondary"
            onClick={() => { setValue(''); save(''); }}
            disabled={saving}
            style={{ whiteSpace: 'nowrap' }}
          >
            Remove
          </button>
        )}
      </div>
      <div style={{ marginTop: 6, minHeight: 18, fontSize: 12 }}>
        {displayError ? (
          <span style={{ color: 'var(--danger)' }}>{displayError}</span>
        ) : saved ? (
          <span style={{ color: 'var(--success)' }}>
            {trimmed ? `Your form is now reachable at https://${trimmed}.${primaryHost}` : 'Custom subdomain removed.'}
          </span>
        ) : current ? (
          <span style={{ color: 'var(--text-light)' }}>
            Live at <a href={`https://${current}.${primaryHost}`} target="_blank" rel="noopener noreferrer" style={{ color: 'var(--accent-text)' }}>
              https://{current}.{primaryHost}
            </a>. Publish the form for it to be reachable.
          </span>
        ) : (
          <span style={{ color: 'var(--text-light)' }}>
            Serve this form at its own subdomain of <code>{primaryHost}</code>. Requires a wildcard DNS record to be configured by the operator.
          </span>
        )}
      </div>
    </div>
  );
}

/* ===========================
   OptionsTextarea - Textarea for editing select/multi-select options
   Uses local state so trailing newlines are preserved while typing
   =========================== */
function OptionsTextarea({ options, onChange }) {
  const toText = opts => (opts || []).map(o => typeof o === 'string' ? o : o.label).join('\n');
  const [text, setText] = useState(() => toText(options));
  const prevText = useRef(text);

  // Sync if parent changes options externally (e.g. switching steps)
  const canonicalText = toText(options);
  if (canonicalText !== toText(prevText.current.split('\n').filter(Boolean))) {
    if (text.split('\n').filter(Boolean).join('\n') !== canonicalText) {
      setText(canonicalText);
    }
  }

  return (
    <textarea
      className="input"
      rows={4}
      value={text}
      onChange={e => {
        const val = e.target.value;
        setText(val);
        prevText.current = val;
        onChange({ options: val.split('\n').filter(Boolean) });
      }}
      placeholder={"Option 1\nOption 2\nOption 3"}
    />
  );
}

/* ===========================
   OtherOptionEditor - "Other" choice with a free-text box (multiple choice)
   =========================== */
function OtherOptionEditor({ step, onChange }) {
  return (
    <div style={{ marginTop: 12, padding: 16, background: 'var(--panel)', borderRadius: 10 }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
        <input
          type="checkbox"
          checked={!!step.allowOther}
          onChange={e => onChange({ allowOther: e.target.checked })}
        />
        Add an "Other" option with a free-text field
      </label>
      <p style={{ fontSize: 12, color: 'var(--text-light)', margin: '6px 0 0 24px' }}>
        Optional for the visitor — they can pick it and type their own answer, which is
        saved alongside the other selections.
      </p>
      {step.allowOther && (
        <div className="cols-2" style={{ display: 'grid', gap: 8, marginTop: 12 }}>
          <div className="input-group">
            <label>Option label</label>
            <input
              className="input"
              value={step.otherLabel || ''}
              onChange={e => onChange({ otherLabel: e.target.value })}
              placeholder="Other"
            />
          </div>
          <div className="input-group">
            <label>Text field placeholder</label>
            <input
              className="input"
              value={step.otherPlaceholder || ''}
              onChange={e => onChange({ otherPlaceholder: e.target.value })}
              placeholder="Please specify..."
            />
          </div>
        </div>
      )}
    </div>
  );
}

/* ===========================
   ImageSelectEditor - Visual editor for image/icon options
   =========================== */
function ImageSelectEditor({ options, onChange }) {
  const [showEmojiPicker, setShowEmojiPicker] = useState(null); // index of option being edited
  const [activeCategory, setActiveCategory] = useState('Popular');

  function addOption() {
    onChange([...options, { value: `opt_${Date.now()}`, label: 'New Option', icon: '⭐' }]);
  }

  function updateOption(index, changes) {
    const updated = [...options];
    updated[index] = { ...updated[index], ...changes };
    onChange(updated);
  }

  function removeOption(index) {
    onChange(options.filter((_, i) => i !== index));
    if (showEmojiPicker === index) setShowEmojiPicker(null);
  }

  function moveOption(index, dir) {
    const updated = [...options];
    const target = index + dir;
    if (target < 0 || target >= updated.length) return;
    [updated[index], updated[target]] = [updated[target], updated[index]];
    onChange(updated);
  }

  return (
    <div style={{ marginTop: 12 }}>
      <label style={{ display: 'block', marginBottom: 8, fontWeight: 600, fontSize: 13, color: 'var(--text-light)' }}>
        Options
      </label>

      {/* Option cards */}
      <div style={{ display: 'flex', flexDirection: 'column', gap: 8 }}>
        {options.map((opt, i) => {
          const optObj = typeof opt === 'string' ? { value: opt, label: opt, icon: '' } : opt;
          return (
            <div key={i} className="image-option-row" style={{
              display: 'flex', alignItems: 'center', gap: 10, padding: '10px 14px',
              background: 'var(--panel)', borderRadius: 10, border: '1px solid var(--border)',
            }}>
              {/* Icon/Emoji display + picker trigger */}
              <button
                onClick={() => setShowEmojiPicker(showEmojiPicker === i ? null : i)}
                style={{
                  width: 48, height: 48, display: 'flex', alignItems: 'center', justifyContent: 'center',
                  fontSize: 24, border: '2px dashed var(--border)', borderRadius: 10, background: 'var(--panel-alt)', cursor: 'pointer',
                  transition: 'all 0.15s',
                  ...(showEmojiPicker === i ? { borderColor: 'var(--primary)', background: 'var(--select-bg)' } : {}),
                }}
                title="Pick icon"
              >
                {optObj.icon || optObj.image ? (
                  optObj.image ? <img src={optObj.image} alt="" style={{ width: 32, height: 32, objectFit: 'contain' }} /> : optObj.icon
                ) : '+'}
              </button>

              {/* Label + value */}
              <div className="image-option-fields">
                <input
                  className="input"
                  value={optObj.label || ''}
                  onChange={e => updateOption(i, { label: e.target.value })}
                  placeholder="Label"
                  style={{ fontSize: 14, padding: '8px 10px' }}
                />
                <input
                  className="input image-option-value"
                  value={optObj.value || ''}
                  onChange={e => updateOption(i, { value: e.target.value })}
                  placeholder="Value"
                  style={{ fontSize: 14, padding: '8px 10px' }}
                />
              </div>

              {/* Image URL input */}
              <input
                className="input image-option-url"
                value={optObj.image || ''}
                onChange={e => updateOption(i, { image: e.target.value, icon: e.target.value ? '' : optObj.icon })}
                placeholder="Image URL (1:1, min 200x200)"
                title="Recommended: square image (1:1 ratio), minimum 200x200px. PNG, JPG, SVG or WebP."
                style={{ fontSize: 12, padding: '8px 10px' }}
              />

              {/* Controls */}
              <div style={{ display: 'flex', gap: 2 }}>
                <button className="btn btn-sm btn-secondary" onClick={() => moveOption(i, -1)} disabled={i === 0} style={{ padding: '4px 6px', fontSize: 11 }}>&uarr;</button>
                <button className="btn btn-sm btn-secondary" onClick={() => moveOption(i, 1)} disabled={i === options.length - 1} style={{ padding: '4px 6px', fontSize: 11 }}>&darr;</button>
                <button className="btn btn-sm btn-danger" onClick={() => removeOption(i)} style={{ padding: '4px 6px', fontSize: 11 }}>x</button>
              </div>
            </div>
          );
        })}
      </div>

      {/* Emoji picker dropdown */}
      {showEmojiPicker !== null && (
        <EmojiPicker
          activeCategory={activeCategory}
          onCategoryChange={setActiveCategory}
          onSelect={(emoji) => {
            updateOption(showEmojiPicker, { icon: emoji, image: '' });
            setShowEmojiPicker(null);
          }}
          onClose={() => setShowEmojiPicker(null)}
        />
      )}

      <button
        className="btn btn-secondary"
        onClick={addOption}
        style={{ marginTop: 10, width: '100%', justifyContent: 'center', padding: 10, fontSize: 13 }}
      >
        + Add Option
      </button>
    </div>
  );
}

/* ===========================
   ConditionEditor - Show/hide step based on previous answer
   =========================== */
// The answers a field with a fixed set of choices can hold, exactly as they are
// stored — which isn't always what the respondent sees: Yes / No is stored as
// "yes" / "no", an image option as its value, a rating as its number. With a
// free-text box it was easy to type the visible label and end up with a rule
// that never matches. Mirrors how FormRenderer.jsx stores each choice.
function conditionChoices(field) {
  if (!field) return null;
  if (field.type === 'yes-no') return [{ value: 'yes', label: 'Yes' }, { value: 'no', label: 'No' }];
  if (field.type === 'rating') {
    const max = Number(field.max) > 0 ? Number(field.max) : 5;
    return Array.from({ length: max }, (_, i) => ({ value: String(i + 1), label: String(i + 1) }));
  }
  if (['select', 'multi-select', 'image-select'].includes(field.type) && Array.isArray(field.options)) {
    return field.options
      .map(opt => {
        if (typeof opt === 'string') return { value: opt, label: opt };
        const value = field.type === 'image-select' ? opt?.value : (opt?.value ?? opt?.label);
        const label = opt?.label || value;
        return { value: value == null ? '' : String(value), label: label == null ? '' : String(label) };
      })
      .filter(c => c.value !== '');
  }
  return null;
}

function ConditionEditor({ condition, allSteps, currentStepId, onChange }) {
  const enabled = !!condition;
  // Build the list of referenceable fields, expanding combined steps into their
  // individual sub-fields and excluding the current step (and its own sub-fields).
  const fieldOptions = [];
  for (const s of allSteps) {
    if (s.id === currentStepId) continue;
    // Conditions reference fields by their stable key (see utils/fieldKeys.js).
    if (s.type === 'group' && Array.isArray(s.fields)) {
      for (const f of s.fields) if (f.key) fieldOptions.push({ key: f.key, label: f.label || f.question || f.key, field: f });
    } else if (s.key) {
      fieldOptions.push({ key: s.key, label: s.label || s.question || s.key, field: s });
    }
  }

  // A fixed set of answers is offered as a list for "equals" / "does not
  // equal" (and for "contains" on a multiple choice, whose answer is the
  // ticked options joined together). A value that is not among them — typed
  // before this list existed, or an option renamed since — stays selectable.
  const referenced = fieldOptions.find(o => o.key === condition?.field)?.field;
  const choices = conditionChoices(referenced);
  const op = condition?.op || 'equals';
  const offerChoices = !!choices?.length && (op === 'equals' || op === 'not_equals' || (op === 'contains' && referenced?.type === 'multi-select'));
  const currentValue = condition?.value || '';
  const valueIsChoice = !currentValue || (choices || []).some(c => c.value === currentValue);

  function toggle() {
    if (enabled) {
      onChange(null);
    } else {
      onChange({ field: fieldOptions[0]?.key || '', op: 'equals', value: '' });
    }
  }

  if (fieldOptions.length === 0) return null;

  return (
    <div style={{ marginTop: 16, padding: 14, background: 'var(--bg)', borderRadius: 10, border: '1px solid var(--border)' }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
        <input type="checkbox" checked={enabled} onChange={toggle} />
        Conditional Logic
      </label>
      {enabled && condition && (
        <div style={{ display: 'flex', gap: 8, marginTop: 10, alignItems: 'center', flexWrap: 'wrap' }}>
          <span style={{ fontSize: 13, color: 'var(--text-light)' }}>Show this step only if</span>
          <select className="input" value={condition.field || ''} onChange={e => onChange({ ...condition, field: e.target.value })} style={{ width: 'auto', minWidth: 140, padding: '6px 10px', fontSize: 13 }}>
            <option value="">-- Select field --</option>
            {fieldOptions.map(o => (
              <option key={o.key} value={o.key}>{o.label} ({o.key})</option>
            ))}
          </select>
          <select className="input" value={condition.op || 'equals'} onChange={e => onChange({ ...condition, op: e.target.value })} style={{ width: 'auto', padding: '6px 10px', fontSize: 13 }}>
            <option value="equals">equals</option>
            <option value="not_equals">does not equal</option>
            <option value="contains">contains</option>
            <option value="is_set">is answered</option>
            <option value="is_not_set">is not answered</option>
          </select>
          {!['is_set', 'is_not_set'].includes(condition.op) && (offerChoices ? (
            <select className="input" value={currentValue} onChange={e => onChange({ ...condition, value: e.target.value })} style={{ width: 'auto', minWidth: 120, padding: '6px 10px', fontSize: 13 }}>
              <option value="">-- Select answer --</option>
              {choices.map(c => (
                <option key={c.value} value={c.value}>{c.label === c.value ? c.label : `${c.label} (${c.value})`}</option>
              ))}
              {!valueIsChoice && <option value={currentValue}>{currentValue} (not an answer of this field)</option>}
            </select>
          ) : (
            <input className="input" value={condition.value || ''} onChange={e => onChange({ ...condition, value: e.target.value })} placeholder="Value" style={{ width: 'auto', minWidth: 120, padding: '6px 10px', fontSize: 13 }} />
          ))}
        </div>
      )}
    </div>
  );
}

/* ===========================
   PricingOptionsEditor - Per-option label + maxBudget when pricing filter is on
   =========================== */
function PricingOptionsEditor({ options, onChange }) {
  function updateOption(i, changes) {
    const updated = [...options];
    updated[i] = { ...updated[i], ...changes };
    onChange(updated);
  }

  function addOption() {
    onChange([...options, { label: '', maxBudget: '' }]);
  }

  function removeOption(i) {
    onChange(options.filter((_, idx) => idx !== i));
  }

  const normalized = options.map(o => typeof o === 'string' ? { label: o, maxBudget: '' } : o);

  return (
    <div style={{ display: 'flex', flexDirection: 'column', gap: 6, marginTop: 6 }}>
      <div style={{ display: 'grid', gridTemplateColumns: '1fr 140px 28px', gap: 6, fontSize: 12, color: 'var(--text-light)', marginBottom: 2 }}>
        <span>Option label</span>
        <span>Max value</span>
        <span />
      </div>
      {normalized.map((opt, i) => (
        <div key={i} style={{ display: 'grid', gridTemplateColumns: '1fr 140px 28px', gap: 6, alignItems: 'center' }}>
          <input
            className="input"
            value={opt.label || ''}
            onChange={e => updateOption(i, { label: e.target.value })}
            placeholder="e.g. 1000–2000€"
            style={{ fontSize: 13 }}
          />
          <input
            className="input"
            type="number"
            min={0}
            value={opt.maxBudget === '' || opt.maxBudget === undefined ? '' : opt.maxBudget}
            onChange={e => updateOption(i, { maxBudget: e.target.value === '' ? '' : Number(e.target.value) })}
            placeholder="upper bound"
            style={{ fontSize: 13 }}
          />
          <button className="btn btn-sm btn-danger" onClick={() => removeOption(i)} style={{ padding: '4px 8px' }}>×</button>
        </div>
      ))}
      <button className="btn btn-secondary btn-sm" onClick={addOption} style={{ marginTop: 4, alignSelf: 'flex-start' }}>+ Add option</button>
      <p style={{ fontSize: 11, color: 'var(--text-light)', margin: '4px 0 0' }}>
        Set the upper bound for each option. Options whose ceiling falls below the calculated minimum (quantity × rate) will be hidden.
      </p>
    </div>
  );
}

/* ===========================
   PricingFilterEditor - Flat-rate pricing filter config for select fields
   =========================== */
function PricingFilterEditor({ pricingFilter, allSteps, currentStepId, options, onChange }) {
  const enabled = !!pricingFilter?.enabled;
  const otherSteps = allSteps.filter(s => s.id !== currentStepId);

  function toggle() {
    if (enabled) {
      // Convert options back to plain strings when disabling
      const plainOptions = options.map(o => typeof o === 'string' ? o : (o.label || ''));
      onChange(null, plainOptions);
    } else {
      // Convert options to extended objects when enabling
      const extOptions = options.map(o => typeof o === 'string' ? { label: o, maxBudget: '' } : o);
      onChange({ enabled: true, field: otherSteps[0]?.id || '', rate: 40 }, extOptions);
    }
  }

  return (
    <div style={{ marginTop: 12, padding: 14, background: 'var(--panel)', borderRadius: 10, border: '1px solid var(--border)' }}>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, fontWeight: 600, cursor: 'pointer' }}>
        <input type="checkbox" checked={enabled} onChange={toggle} />
        Flat-rate Pricing Filter
      </label>
      {enabled && pricingFilter && (
        <div style={{ marginTop: 10 }}>
          <p style={{ fontSize: 12, color: 'var(--text-light)', marginBottom: 10 }}>
            Automatically hide options whose maximum value falls below <em>quantity × rate</em>. Useful any time a choice depends on a calculated minimum (e.g. price per person, price per item).
          </p>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
            <span style={{ fontSize: 13, color: 'var(--text-light)' }}>Quantity field</span>
            <select
              className="input"
              value={pricingFilter.field || ''}
              onChange={e => onChange({ ...pricingFilter, field: e.target.value })}
              style={{ width: 'auto', minWidth: 140, padding: '6px 10px', fontSize: 13 }}
            >
              <option value="">-- Select field --</option>
              {otherSteps.map(s => (
                <option key={s.id} value={s.id}>{s.label || s.question || s.id}</option>
              ))}
            </select>
            <span style={{ fontSize: 13, color: 'var(--text-light)' }}>× rate</span>
            <input
              className="input"
              type="number"
              min={1}
              value={pricingFilter.rate ?? 40}
              onChange={e => onChange({ ...pricingFilter, rate: Number(e.target.value) || 40 })}
              style={{ width: 80, padding: '6px 10px', fontSize: 13 }}
            />
            <span style={{ fontSize: 13, color: 'var(--text-light)' }}>per unit</span>
          </div>
        </div>
      )}
    </div>
  );
}

/* ===========================
   FooterLinksEditor - Max 3 footer links
   =========================== */
function FooterLinksEditor({ links, onChange }) {
  function updateLink(index, changes) {
    const updated = [...links];
    updated[index] = { ...updated[index], ...changes };
    onChange(updated);
  }

  function addLink() {
    if (links.length >= 3) return;
    onChange([...links, { title: '', url: '' }]);
  }

  function removeLink(index) {
    onChange(links.filter((_, i) => i !== index));
  }

  return (
    <div>
      {links.map((link, i) => (
        <div key={i} style={{ display: 'flex', gap: 8, marginBottom: 8, alignItems: 'center' }}>
          <input className="input" value={link.title || ''} onChange={e => updateLink(i, { title: e.target.value })} placeholder="Link title" style={{ flex: 1 }} />
          <input className="input" value={link.url || ''} onChange={e => updateLink(i, { url: e.target.value })} placeholder="https://..." style={{ flex: 2 }} />
          <button className="btn btn-sm btn-danger" onClick={() => removeLink(i)}>x</button>
        </div>
      ))}
      {links.length < 3 && (
        <button className="btn btn-secondary btn-sm" onClick={addLink} style={{ marginTop: 4 }}>
          + Add Link
        </button>
      )}
    </div>
  );
}

/* ===========================
   EmojiPicker - Category-based emoji selector
   =========================== */
function EmojiPicker({ activeCategory, onCategoryChange, onSelect, onClose }) {
  const ref = useRef();

  useEffect(() => {
    function handleClickOutside(e) {
      if (ref.current && !ref.current.contains(e.target)) onClose();
    }
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [onClose]);

  return (
    <div ref={ref} style={{
      marginTop: 8, border: '1px solid var(--border)', borderRadius: 12, background: 'var(--panel-alt)',
      boxShadow: '0 8px 32px rgba(0,0,0,0.12)', overflow: 'hidden', maxWidth: 420,
    }}>
      {/* Category tabs */}
      <div style={{
        display: 'flex', gap: 0, overflowX: 'auto', borderBottom: '1px solid var(--border)',
        padding: '0 4px',
      }}>
        {Object.keys(EMOJI_CATEGORIES).map(cat => (
          <button
            key={cat}
            onClick={() => onCategoryChange(cat)}
            style={{
              padding: '8px 12px', border: 'none', fontSize: 12, fontWeight: 600, cursor: 'pointer',
              background: activeCategory === cat ? 'var(--primary)' : 'transparent',
              color: activeCategory === cat ? 'white' : 'var(--text-light)',
              borderRadius: '6px 6px 0 0', whiteSpace: 'nowrap', transition: 'all 0.15s',
            }}
          >
            {cat}
          </button>
        ))}
      </div>

      {/* Emoji grid */}
      <div style={{
        display: 'grid', gridTemplateColumns: 'repeat(auto-fill, minmax(40px, 1fr))', gap: 2, padding: 8, maxHeight: 180, overflowY: 'auto',
      }}>
        {(EMOJI_CATEGORIES[activeCategory] || []).map((emoji, i) => (
          <button
            key={i}
            onClick={() => onSelect(emoji)}
            style={{
              width: 40, height: 40, display: 'flex', alignItems: 'center', justifyContent: 'center',
              fontSize: 22, border: 'none', borderRadius: 8, background: 'transparent', cursor: 'pointer',
              transition: 'background 0.1s',
            }}
            onMouseEnter={e => e.target.style.background = 'var(--hover)'}
            onMouseLeave={e => e.target.style.background = 'transparent'}
          >
            {emoji}
          </button>
        ))}
      </div>
    </div>
  );
}

/* ===========================
   ThemePreview - Animated background live preview
   =========================== */
function ThemePreview({ theme }) {
  const bgAnimation = normalizeBgAnimation(theme.backgroundAnimation);
  const primaryColor = theme.primaryColor || '#6C5CE7';
  const accentColor = theme.accentColor || adjustColor(primaryColor, 40);
  const bgColor = theme.backgroundColor || '#FFFFFF';
  const textColor = theme.textColor || '#2D3436';

  const cssVars = {
    '--form-primary': primaryColor,
    '--form-bg': bgColor,
    '--form-text': textColor,
    '--form-text-rgb': toRgbTriplet(textColor),
    '--form-bg-accent': accentColor,
  };

  return (
    <div className="form-preview" style={{
      position: 'relative',
      height: 200,
      borderRadius: 12,
      overflow: 'hidden',
      border: '1px solid var(--border)',
      background: bgColor,
      ...cssVars,
    }}>
      {/* Animated background shapes */}
      <AnimatedBackground animation={bgAnimation} primaryColor={primaryColor} accentColor={accentColor} backgroundColor={bgColor} />
      {/* Placeholder form content */}
      <div style={{ position: 'relative', zIndex: 1, padding: '28px 32px', color: textColor, fontFamily: theme.fontFamily || 'inherit' }}>
        <div style={{ fontSize: 11, fontWeight: 700, color: primaryColor, textTransform: 'uppercase', letterSpacing: '0.5px', marginBottom: 10, opacity: 0.8 }}>
          1 / 3
        </div>
        <div style={{ fontSize: 20, fontWeight: 700, marginBottom: 20 }}>How does your form look?</div>
        <button style={{
          background: `linear-gradient(135deg, ${primaryColor}, ${accentColor})`, color: '#fff',
          border: 'none', padding: '10px 22px',
          borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: 'default',
        }}>
          {theme.nextButtonLabel || 'Next'} →
        </button>
      </div>
      {bgAnimation === 'none' && (
        <div style={{ position: 'absolute', bottom: 10, right: 14, fontSize: 12, color: textColor, opacity: 0.35 }}>
          No animation selected
        </div>
      )}
    </div>
  );
}
