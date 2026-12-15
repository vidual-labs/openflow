import React, { useState, useEffect, useRef } from 'react';
import { api } from '../api';
import { flattenFields } from '../utils/steps';

// The operator-facing name of a stored integration type (google_ads_conversion → "Google Ads …").
function integrationLabel(type) {
  return (INTEGRATION_TYPES.find(t => t.value === type) || {}).label || type;
}

const INTEGRATION_TYPES = [
  { value: 'webhook', label: 'Webhook', glyph: '{ }', description: 'Send submission data to any URL' },
  { value: 'email', label: 'Email Notification', glyph: '@', description: 'Send email on each submission' },
  { value: 'google_sheets', label: 'Google Sheets (Simple)', glyph: '▦', description: 'Via Google Apps Script — no JSON key needed' },
  { value: 'google_sheets_sa', label: 'Google Sheets (Service Account)', glyph: '▦', description: 'Via service account JSON key' },
  { value: 'google_ads_conversion', label: 'Google Ads (Server-Side Conversion)', glyph: 'Ad', description: 'Upload leads as offline conversions via the Data Manager API' },
  { value: 'meta_conversion_api', label: 'Meta Conversions API', glyph: 'M', description: 'Send leads to Facebook/Instagram Ads server-side' },
];

export default function IntegrationsPanel({ formId, steps = [] }) {
  const [integrations, setIntegrations] = useState([]);
  const [adding, setAdding] = useState(null);
  const [testing, setTesting] = useState(null);
  const [testResult, setTestResult] = useState(null);
  const [error, setError] = useState('');
  const [deliveries, setDeliveries] = useState([]);
  const [showDeliveries, setShowDeliveries] = useState(false);
  const [retrying, setRetrying] = useState(null);
  // Config edits are applied locally at once and saved a moment after the
  // last keystroke (one PUT per pause instead of per character). Saving on
  // every onChange with the input bound to the server's response dropped
  // and reordered characters typed while a request was in flight.
  const integrationsRef = useRef(integrations);
  integrationsRef.current = integrations;
  const pendingRef = useRef({});

  useEffect(() => {
    api.getIntegrations(formId)
      .then(d => setIntegrations(d.integrations))
      .catch(err => setError(err.message || 'Failed to load integrations'));
  }, [formId]);

  function loadDeliveries() {
    api.getDeliveries(formId).then(d => setDeliveries(d.deliveries)).catch(() => {});
  }

  // Poll periodically so a dead delivery (client's webhook down) surfaces
  // without the user needing to refresh the page during a live campaign.
  useEffect(() => {
    loadDeliveries();
    const timer = setInterval(loadDeliveries, 30000);
    return () => clearInterval(timer);
  }, [formId]);

  async function retryDelivery(id) {
    setRetrying(id);
    try {
      await api.retryDelivery(formId, id);
      loadDeliveries();
    } catch (err) {
      setError(err.message || 'Retry failed');
    } finally {
      setRetrying(null);
    }
  }

  // 'failed' = rejected by the receiving API after upload (e.g. Google Ads: invalid gclid).
  const failedDeliveries = deliveries.filter(d => d.status === 'dead' || d.status === 'retrying' || d.status === 'failed');

  async function addIntegration(type) {
    if (adding) return;
    setAdding(type);
    setError('');
    const actualType = type === 'google_sheets_sa' ? 'google_sheets' : type;
    const defaults = {
      webhook: { url: '', secret: '', method: 'POST' },
      email: { smtp_host: '', smtp_port: 587, smtp_user: '', smtp_pass: '', smtp_secure: false, to: '', from: '', subject: '', contact_links_enabled: true, lodgely_link_enabled: false, lodgely_url: '', lodgely_button_text: '' },
      google_sheets: { mode: 'apps_script', apps_script_url: '' },
      google_sheets_sa: { mode: 'service_account', credentials_json: '', spreadsheet_id: '', sheet_name: 'Sheet1' },
      google_ads_conversion: {
        client_id: '', client_secret: '', refresh_token: '',
        customer_id: '', login_customer_id: '', conversion_action_id: '',
        currency_code: 'USD', default_value: '', value_field_id: '',
      },
      meta_conversion_api: {
        pixel_id: '', access_token: '', test_event_code: '',
        currency_code: 'USD', default_value: '', value_field_id: '',
      },
    };
    try {
      const { integration } = await api.createIntegration(formId, { type: actualType, config: defaults[type] || defaults[actualType] });
      setIntegrations(prev => [integration, ...prev]);
    } catch (err) {
      setError(err.message || 'Failed to add integration');
    } finally {
      setAdding(null);
    }
  }

  // Applies the server's row but keeps config edits typed while the request
  // was in flight (they are saved by their own pending flush).
  function applyServerIntegration(integration) {
    setIntegrations(prev => prev.map(i => {
      if (i.id !== integration.id) return i;
      const stillPending = pendingRef.current[integration.id]?.patch;
      return stillPending ? { ...integration, config: { ...integration.config, ...stillPending } } : integration;
    }));
  }

  async function updateIntegration(id, updates) {
    try {
      const { integration } = await api.updateIntegration(formId, id, updates);
      applyServerIntegration(integration);
    } catch (err) {
      setError(err.message || 'Failed to update integration');
    }
  }

  async function flushConfig(id) {
    const pending = pendingRef.current[id];
    if (!pending) return;
    clearTimeout(pending.timer);
    delete pendingRef.current[id];
    const current = integrationsRef.current.find(i => i.id === id);
    if (!current) return;
    try {
      const { integration } = await api.updateIntegration(formId, id, { config: current.config });
      applyServerIntegration(integration);
    } catch (err) {
      setError(err.message || 'Failed to update integration');
    }
  }

  // Save whatever is still pending when the panel unmounts (tab switch).
  useEffect(() => () => {
    for (const id of Object.keys(pendingRef.current)) flushConfig(id);
  }, []);

  async function deleteIntegration(id) {
    if (!confirm('Delete this integration?')) return;
    try {
      await api.deleteIntegration(formId, id);
      setIntegrations(prev => prev.filter(i => i.id !== id));
    } catch (err) {
      setError(err.message || 'Failed to delete integration');
    }
  }

  async function testIntegration(id) {
    setTesting(id);
    setTestResult(null);
    try {
      // The test runs against the stored config, so land pending edits first.
      await flushConfig(id);
      const result = await api.testIntegration(formId, id);
      const first = result.results?.[0];
      setTestResult({ id, ok: first?.ok ?? false, error: first?.error });
    } catch (err) {
      setTestResult({ id, ok: false, error: err.message });
    } finally {
      setTesting(null);
    }
  }

  function updateConfig(id, key, value) {
    setIntegrations(prev => prev.map(i => i.id === id ? { ...i, config: { ...i.config, [key]: value } } : i));
    integrationsRef.current = integrationsRef.current.map(i => i.id === id ? { ...i, config: { ...i.config, [key]: value } } : i);
    const pending = pendingRef.current[id] || { patch: {}, timer: null };
    pending.patch = { ...pending.patch, [key]: value };
    clearTimeout(pending.timer);
    pending.timer = setTimeout(() => flushConfig(id), 400);
    pendingRef.current[id] = pending;
  }

  // Both Google Sheets variants share one type and differ by config.mode.
  function typeInfo(integration) {
    const value = integration.type === 'google_sheets' && integration.config?.mode === 'service_account'
      ? 'google_sheets_sa'
      : integration.type;
    return INTEGRATION_TYPES.find(t => t.value === value) || INTEGRATION_TYPES.find(t => t.value === integration.type);
  }

  return (
    <div>
      {error && (
        <div style={{ padding: '10px 16px', marginBottom: 16, borderRadius: 8, background: 'rgba(225, 112, 85, 0.12)', color: 'var(--danger)', fontSize: 14 }}>
          {error}
        </div>
      )}

      {failedDeliveries.length > 0 && (
        <div className="card" style={{ marginBottom: 16, borderLeft: '4px solid var(--danger)' }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
            <strong style={{ color: 'var(--danger)' }}>
              {failedDeliveries.length} lead{failedDeliveries.length > 1 ? 's' : ''} failed to deliver to an integration
            </strong>
            <button className="btn btn-sm btn-secondary" onClick={() => setShowDeliveries(s => !s)}>
              {showDeliveries ? 'Hide' : 'Show'} details
            </button>
          </div>
          {showDeliveries && (
            <div style={{ overflowX: 'auto' }}>
            <table style={{ width: '100%', marginTop: 12, fontSize: 13, borderCollapse: 'collapse' }}>
              <thead>
                <tr style={{ textAlign: 'left', color: 'var(--text-light)' }}>
                  <th style={{ padding: '4px 8px' }}>Type</th>
                  <th style={{ padding: '4px 8px' }}>Status</th>
                  <th style={{ padding: '4px 8px' }}>Attempts</th>
                  <th style={{ padding: '4px 8px' }}>Error</th>
                  <th style={{ padding: '4px 8px' }}></th>
                </tr>
              </thead>
              <tbody>
                {failedDeliveries.map(d => (
                  <tr key={d.id} style={{ borderTop: '1px solid var(--border)' }}>
                    <td style={{ padding: '4px 8px' }}>{integrationLabel(d.type)}</td>
                    <td style={{ padding: '4px 8px' }}>{d.status === 'dead' ? 'Failed (gave up)' : d.status === 'failed' ? 'Rejected' : 'Retrying'}</td>
                    <td style={{ padding: '4px 8px' }}>{d.attempts}</td>
                    <td style={{ padding: '4px 8px', color: 'var(--danger)' }}>{d.last_error || '-'}</td>
                    <td style={{ padding: '4px 8px' }}>
                      <button className="btn btn-sm btn-secondary" disabled={retrying === d.id} onClick={() => retryDelivery(d.id)}>
                        {retrying === d.id ? 'Retrying...' : 'Retry now'}
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          )}
        </div>
      )}

      {/* Add new integration */}
      <div style={{ display: 'flex', gap: 8, marginBottom: 24, flexWrap: 'wrap' }}>
        {INTEGRATION_TYPES.map(t => (
          <button
            key={t.value}
            className="btn btn-secondary"
            onClick={() => addIntegration(t.value)}
            disabled={adding !== null}
          >
            <span className="glyph" aria-hidden="true" style={{ width: 22, height: 22, fontSize: 10 }}>{t.glyph}</span> {adding === t.value ? 'Adding...' : `Add ${t.label}`}
          </button>
        ))}
      </div>

      {integrations.length === 0 && (
        <div className="card" style={{ textAlign: 'center', padding: 48 }}>
          <h3 style={{ marginBottom: 8 }}>No integrations yet</h3>
          <p style={{ color: 'var(--text-light)' }}>Add a webhook, email notification, or Google Sheets integration.</p>
        </div>
      )}

      {integrations.map(integration => (
        <div key={integration.id} className="card" style={{ marginBottom: 16 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', flexWrap: 'wrap', gap: 8, marginBottom: 16 }}>
            <div style={{ display: 'flex', alignItems: 'center', gap: 12 }}>
              <span className="glyph" aria-hidden="true">{typeInfo(integration)?.glyph}</span>
              <div>
                <strong>{typeInfo(integration)?.label}</strong>
                <span className={`badge ${integration.enabled ? 'badge-published' : 'badge-draft'}`} style={{ marginLeft: 8 }}>
                  {integration.enabled ? 'Active' : 'Disabled'}
                </span>
              </div>
            </div>
            <div style={{ display: 'flex', gap: 4 }}>
              <button
                className="btn btn-sm btn-secondary"
                onClick={() => updateIntegration(integration.id, { enabled: !integration.enabled })}
              >
                {integration.enabled ? 'Disable' : 'Enable'}
              </button>
              <button
                className="btn btn-sm btn-secondary"
                onClick={() => testIntegration(integration.id)}
                disabled={testing === integration.id}
              >
                {testing === integration.id ? 'Testing...' : 'Test'}
              </button>
              <button className="btn btn-sm btn-danger" onClick={() => deleteIntegration(integration.id)}>Delete</button>
            </div>
          </div>

          {testResult && testResult.id === integration.id && (
            <div role="status" style={{
              padding: '8px 12px', marginBottom: 16, borderRadius: 8, fontSize: 13,
              background: `color-mix(in srgb, var(${testResult.ok ? '--success' : '--danger'}) 10%, transparent)`,
              color: testResult.ok ? 'var(--success)' : 'var(--danger)',
            }}>
              {testResult.ok ? 'Test successful!' : `Test failed: ${testResult.error || 'Unknown error'}`}
            </div>
          )}

          {integration.config_error && (
            <div style={{ padding: '8px 12px', marginBottom: 16, borderRadius: 8, fontSize: 13, background: 'rgba(225, 112, 85, 0.12)', color: 'var(--danger)' }}>
              {integration.config_error}
            </div>
          )}

          {integration.type === 'webhook' && (
            <WebhookConfig config={integration.config} secrets={integration.secrets || {}} onChange={(k, v) => updateConfig(integration.id, k, v)} />
          )}
          {integration.type === 'email' && (
            <EmailConfig config={integration.config} secrets={integration.secrets || {}} onChange={(k, v) => updateConfig(integration.id, k, v)} />
          )}
          {integration.type === 'google_sheets' && (
            <GoogleSheetsConfig config={integration.config} secrets={integration.secrets || {}} onChange={(k, v) => updateConfig(integration.id, k, v)} />
          )}
          {integration.type === 'google_ads_conversion' && (
            <GoogleAdsConfig config={integration.config} secrets={integration.secrets || {}} steps={steps} onChange={(k, v) => updateConfig(integration.id, k, v)} />
          )}
          {integration.type === 'meta_conversion_api' && (
            <MetaConversionApiConfig config={integration.config} secrets={integration.secrets || {}} steps={steps} onChange={(k, v) => updateConfig(integration.id, k, v)} />
          )}
        </div>
      ))}
    </div>
  );
}

// Secrets are write-only (backend/src/models/integrationSecrets.js): the API
// only says whether one is stored. Typing a value replaces it on blur/Enter,
// leaving the field empty keeps the stored one, and "Remove" clears it.
function SecretInput({ secret, onSave, placeholder, multiline = false }) {
  const [draft, setDraft] = useState('');
  const isSet = !!secret?.set;

  function commit() {
    if (!draft.trim()) return;
    onSave(draft);
    setDraft('');
  }

  const shared = {
    className: 'input',
    value: draft,
    onChange: e => setDraft(e.target.value),
    onBlur: commit,
    placeholder: isSet ? 'Saved — type to replace' : (placeholder || ''),
    autoComplete: 'off',
  };

  return (
    <div>
      {multiline ? (
        <textarea {...shared} rows={6} spellCheck={false} style={{ fontFamily: 'monospace', fontSize: 12 }} />
      ) : (
        <input {...shared} type="password" onKeyDown={e => { if (e.key === 'Enter') commit(); }} />
      )}
      {isSet && (
        <div style={{ display: 'flex', alignItems: 'center', gap: 8, marginTop: 4, fontSize: 12, color: 'var(--text-light)' }}>
          <span>Stored encrypted — not shown again</span>
          <button type="button" className="btn btn-sm btn-secondary" onClick={() => onSave(null)}>Remove</button>
        </div>
      )}
    </div>
  );
}

function WebhookConfig({ config, secrets, onChange }) {
  return (
    <div className="cols-2" style={{ display: 'grid', gap: 12 }}>
      <div className="input-group" style={{ gridColumn: '1 / -1' }}>
        <label>Webhook URL</label>
        <input className="input" value={config.url || ''} onChange={e => onChange('url', e.target.value)} placeholder="https://example.com/webhook" />
      </div>
      <div className="input-group">
        <label>Method</label>
        <select className="input" value={config.method || 'POST'} onChange={e => onChange('method', e.target.value)}>
          <option value="POST">POST</option>
          <option value="PUT">PUT</option>
        </select>
      </div>
      <div className="input-group">
        <label>Secret (optional, for HMAC signature)</label>
        <SecretInput secret={secrets.secret} onSave={v => onChange('secret', v)} placeholder="Optional signing secret" />
      </div>
    </div>
  );
}

function EmailConfig({ config, secrets, onChange }) {
  return (
    <div className="cols-2" style={{ display: 'grid', gap: 12 }}>
      <div className="input-group">
        <label>SMTP Host</label>
        <input className="input" value={config.smtp_host || ''} onChange={e => onChange('smtp_host', e.target.value)} placeholder="smtp.gmail.com" />
      </div>
      <div className="input-group">
        <label>SMTP Port</label>
        <input className="input" type="number" value={config.smtp_port || 587} onChange={e => onChange('smtp_port', Number(e.target.value))} />
      </div>
      <div className="input-group">
        <label>SMTP User</label>
        <input className="input" value={config.smtp_user || ''} onChange={e => onChange('smtp_user', e.target.value)} placeholder="user@gmail.com" />
      </div>
      <div className="input-group">
        <label>SMTP Password</label>
        <SecretInput secret={secrets.smtp_pass} onSave={v => onChange('smtp_pass', v)} />
      </div>
      <div className="input-group">
        <label>To (recipient)</label>
        <input className="input" value={config.to || ''} onChange={e => onChange('to', e.target.value)} placeholder="notify@company.com" />
      </div>
      <div className="input-group">
        <label>From (optional)</label>
        <input className="input" value={config.from || ''} onChange={e => onChange('from', e.target.value)} placeholder="OpenFlow <noreply@...>" />
      </div>
      <div className="input-group" style={{ gridColumn: '1 / -1' }}>
        <label>Subject (optional)</label>
        <input className="input" value={config.subject || ''} onChange={e => onChange('subject', e.target.value)} placeholder="New submission: {form title}" />
      </div>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14 }}>
        <input type="checkbox" checked={config.smtp_secure || false} onChange={e => onChange('smtp_secure', e.target.checked)} />
        Use SSL/TLS (port 465)
      </label>
      <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, gridColumn: '1 / -1' }}>
        <input type="checkbox" checked={config.contact_links_enabled !== false} onChange={e => onChange('contact_links_enabled', e.target.checked)} />
        Make email and phone answers clickable (mailto: / tel: links)
      </label>
      <div style={{ gridColumn: '1 / -1', borderTop: '1px solid var(--border)', marginTop: 8, paddingTop: 12 }}>
        <label style={{ display: 'flex', alignItems: 'center', gap: 8, fontSize: 14, marginBottom: config.lodgely_link_enabled ? 12 : 0 }}>
          <input type="checkbox" checked={config.lodgely_link_enabled || false} onChange={e => onChange('lodgely_link_enabled', e.target.checked)} />
          Include a link to lodgely in this email
        </label>
        {config.lodgely_link_enabled && (
          <div className="cols-2" style={{ display: 'grid', gap: 12 }}>
            <div className="input-group">
              <label>lodgely URL</label>
              <input className="input" value={config.lodgely_url || ''} onChange={e => onChange('lodgely_url', e.target.value)} placeholder="https://lodgely.yourcompany.com" />
            </div>
            <div className="input-group">
              <label>Button text (optional)</label>
              <input className="input" value={config.lodgely_button_text || ''} onChange={e => onChange('lodgely_button_text', e.target.value)} placeholder="Open in lodgely" />
            </div>
          </div>
        )}
      </div>
    </div>
  );
}

function GoogleSheetsConfig({ config, secrets, onChange }) {
  const mode = config.mode || 'service_account';

  if (mode === 'apps_script') {
    return (
      <div style={{ display: 'grid', gridTemplateColumns: '1fr', gap: 12 }}>
        <div className="input-group">
          <label>Google Apps Script Web App URL</label>
          <input className="input" value={config.apps_script_url || ''} onChange={e => onChange('apps_script_url', e.target.value)} placeholder="https://script.google.com/macros/s/.../exec" />
        </div>
        <div style={{ background: 'rgba(108, 92, 231, 0.10)', borderRadius: 8, padding: 16, fontSize: 13, lineHeight: 1.7 }}>
          <strong>Setup (3 steps):</strong>
          <ol style={{ margin: '8px 0 0 16px', padding: 0 }}>
            <li>Open your Google Sheet &rarr; Extensions &rarr; Apps Script</li>
            <li>Replace the code with the script below, click <strong>Deploy &rarr; New deployment &rarr; Web app</strong></li>
            <li>Set "Who has access" to <strong>Anyone</strong>, then copy the URL here</li>
          </ol>
          <details style={{ marginTop: 12 }}>
            <summary style={{ cursor: 'pointer', fontWeight: 600 }}>Show Apps Script code</summary>
            <pre style={{ background: 'var(--panel)', color: 'var(--text)', border: '1px solid var(--border)', padding: 12, borderRadius: 6, marginTop: 8, fontSize: 11, overflow: 'auto', whiteSpace: 'pre-wrap' }}>{`function doPost(e) {
  var sheet = SpreadsheetApp.getActiveSpreadsheet().getActiveSheet();
  var data = JSON.parse(e.postData.contents);

  // Write headers if first row is empty
  if (sheet.getLastRow() === 0) {
    var headers = ['Timestamp'].concat(Object.keys(data.data || {}));
    sheet.appendRow(headers);
  }

  // Append the submission row
  var row = [new Date().toISOString()];
  var keys = Object.keys(data.data || {});
  keys.forEach(function(key) {
    var val = data.data[key];
    row.push(typeof val === 'object' ? JSON.stringify(val) : val);
  });
  sheet.appendRow(row);

  return ContentService
    .createTextOutput(JSON.stringify({ok: true}))
    .setMimeType(ContentService.MimeType.JSON);
}`}</pre>
          </details>
        </div>
      </div>
    );
  }

  // Service account mode
  return (
    <div className="cols-2" style={{ display: 'grid', gap: 12 }}>
      <div className="input-group" style={{ gridColumn: '1 / -1' }}>
        <label>Spreadsheet ID</label>
        <input className="input" value={config.spreadsheet_id || ''} onChange={e => onChange('spreadsheet_id', e.target.value)} placeholder="From the Google Sheets URL" />
        <p style={{ fontSize: 12, color: 'var(--text-light)', marginTop: 4 }}>
          Find it in the URL: docs.google.com/spreadsheets/d/<strong>SPREADSHEET_ID</strong>/edit
        </p>
      </div>
      <div className="input-group">
        <label>Sheet Name</label>
        <input className="input" value={config.sheet_name || 'Sheet1'} onChange={e => onChange('sheet_name', e.target.value)} />
      </div>
      <div className="input-group" style={{ gridColumn: '1 / -1' }}>
        <label>Service Account Credentials (JSON)</label>
        <SecretInput
          multiline
          secret={secrets.credentials_json}
          onSave={v => { try { onChange('credentials_json', JSON.parse(v)); } catch { onChange('credentials_json', v); } }}
          placeholder='Paste your Google service account JSON key here...'
        />
        {secrets.credentials_json?.hint && (
          <p style={{ fontSize: 12, color: 'var(--text-light)', marginTop: 4 }}>
            Service account: <code>{secrets.credentials_json.hint}</code>
          </p>
        )}
        <p style={{ fontSize: 12, color: 'var(--text-light)', marginTop: 4 }}>
          Create a service account in Google Cloud Console, download the JSON key, and share the spreadsheet with the service account email.
        </p>
      </div>
    </div>
  );
}

function GoogleAdsConfig({ config, secrets, steps, onChange }) {
  const fields = flattenFields(steps);

  return (
    <div className="cols-2" style={{ display: 'grid', gap: 12 }}>
      <div style={{ gridColumn: '1 / -1', background: 'rgba(108, 92, 231, 0.10)', borderRadius: 8, padding: 16, fontSize: 13, lineHeight: 1.7 }}>
        Requires a one-time setup outside OpenFlow: create an OAuth client in
        Google Cloud Console, enable the Data Manager API, and generate a
        refresh token for a user with access to your Google Ads account. Only
        submissions that arrive with a captured <code>gclid</code>/<code>gbraid</code>/<code>wbraid</code> (i.e.
        the visitor came from a Google Ads click) are uploaded — organic
        submissions are skipped.
      </div>
      <div className="input-group">
        <label>OAuth Client ID</label>
        <input className="input" value={config.client_id || ''} onChange={e => onChange('client_id', e.target.value)} />
      </div>
      <div className="input-group">
        <label>OAuth Client Secret</label>
        <SecretInput secret={secrets.client_secret} onSave={v => onChange('client_secret', v)} />
      </div>
      <div className="input-group" style={{ gridColumn: '1 / -1' }}>
        <label>Refresh Token</label>
        <SecretInput secret={secrets.refresh_token} onSave={v => onChange('refresh_token', v)} />
      </div>
      <div className="input-group">
        <label>Customer ID</label>
        <input className="input" value={config.customer_id || ''} onChange={e => onChange('customer_id', e.target.value)} placeholder="123-456-7890" />
      </div>
      <div className="input-group">
        <label>Login Customer ID (optional)</label>
        <input className="input" value={config.login_customer_id || ''} onChange={e => onChange('login_customer_id', e.target.value)} placeholder="Only if under a manager (MCC) account" />
      </div>
      <div className="input-group" style={{ gridColumn: '1 / -1' }}>
        <label>Conversion Action ID</label>
        <input className="input" value={config.conversion_action_id || ''} onChange={e => onChange('conversion_action_id', e.target.value)} />
      </div>
      <div className="input-group">
        <label>Currency</label>
        <input className="input" value={config.currency_code || 'USD'} onChange={e => onChange('currency_code', e.target.value)} placeholder="USD" />
      </div>
      <div className="input-group">
        <label>Default Value (optional)</label>
        <input className="input" type="number" value={config.default_value ?? ''} onChange={e => onChange('default_value', e.target.value)} placeholder="e.g. 100" />
      </div>
      <div className="input-group" style={{ gridColumn: '1 / -1' }}>
        <label>Value Field (optional — overrides default value when answered)</label>
        <select className="input" value={config.value_field_id || ''} onChange={e => onChange('value_field_id', e.target.value)}>
          <option value="">None — use default value</option>
          {fields.map(f => (
            <option key={f.id} value={f.id}>{f.label || f.question || f.id}</option>
          ))}
        </select>
      </div>
    </div>
  );
}

function MetaConversionApiConfig({ config, secrets, steps, onChange }) {
  const fields = flattenFields(steps);

  return (
    <div className="cols-2" style={{ display: 'grid', gap: 12 }}>
      <div style={{ gridColumn: '1 / -1', background: 'rgba(108, 92, 231, 0.10)', borderRadius: 8, padding: 16, fontSize: 13, lineHeight: 1.7 }}>
        Sends a server-side <code>Lead</code> event to Meta's Conversions API on
        every submission — no Meta Pixel needs to be installed on the form.
        Any <strong>Email</strong> / <strong>Phone</strong> field is hashed (SHA-256) and sent for
        matching, along with the visitor's IP and user agent, plus the ad click ID
        (<code>fbclid</code>) and any Meta Pixel cookies once cookie consent allows it. The
        submission id is sent as <code>event_id</code> for deduplication. Find the Pixel
        ID and generate an access token in Events Manager &rarr; Data Sources
        &rarr; your Pixel &rarr; Settings &rarr; Conversions API.
      </div>
      <div className="input-group">
        <label>Pixel ID</label>
        <input className="input" value={config.pixel_id || ''} onChange={e => onChange('pixel_id', e.target.value)} placeholder="123456789012345" />
      </div>
      <div className="input-group">
        <label>Access Token</label>
        <SecretInput secret={secrets.access_token} onSave={v => onChange('access_token', v)} />
      </div>
      <div className="input-group" style={{ gridColumn: '1 / -1' }}>
        <label>Test Event Code (optional)</label>
        <input className="input" value={config.test_event_code || ''} onChange={e => onChange('test_event_code', e.target.value)} placeholder="From Events Manager → Test Events" />
        <p style={{ fontSize: 12, color: 'var(--text-light)', marginTop: 4 }}>
          Set this while testing so events show up under Test Events instead
          of being counted as real leads. The "Test" button above sends a
          real event only while this is set. Remove it before going live.
        </p>
      </div>
      <div className="input-group">
        <label>Currency</label>
        <input className="input" value={config.currency_code || 'USD'} onChange={e => onChange('currency_code', e.target.value)} placeholder="USD" />
      </div>
      <div className="input-group">
        <label>Default Value (optional)</label>
        <input className="input" type="number" value={config.default_value ?? ''} onChange={e => onChange('default_value', e.target.value)} placeholder="e.g. 100" />
      </div>
      <div className="input-group" style={{ gridColumn: '1 / -1' }}>
        <label>Value Field (optional — overrides default value when answered)</label>
        <select className="input" value={config.value_field_id || ''} onChange={e => onChange('value_field_id', e.target.value)}>
          <option value="">None — use default value</option>
          {fields.map(f => (
            <option key={f.id} value={f.id}>{f.label || f.question || f.id}</option>
          ))}
        </select>
      </div>
    </div>
  );
}
