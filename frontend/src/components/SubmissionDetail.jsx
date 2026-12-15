import React, { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { formatServerDateTime } from '../utils/dates';
import { useDialogFocus } from './AdminUI';

// A File Upload answer: { name, type, size, data: <base64 data URL> }.
function isFileValue(val) {
  return val && typeof val === 'object' && typeof val.name === 'string' && typeof val.data === 'string';
}

// Saves an uploaded file. The bytes are always handed over as a download
// (application/octet-stream), never opened in a tab: a respondent could have
// uploaded an HTML file, and the admin origin must not render it.
function downloadFile(val) {
  const comma = val.data.indexOf(',');
  if (!val.data.startsWith('data:') || comma < 0) return;
  const meta = val.data.slice(5, comma);
  const payload = val.data.slice(comma + 1);
  let bytes;
  if (/;base64$/i.test(meta)) {
    const bin = atob(payload);
    bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
  } else {
    bytes = new TextEncoder().encode(decodeURIComponent(payload));
  }
  const url = URL.createObjectURL(new Blob([bytes], { type: 'application/octet-stream' }));
  const a = document.createElement('a');
  a.href = url;
  a.download = val.name.replace(/[\\/]/g, '_') || 'upload';
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

// One response in full: its answers, the tracking data it arrived with (UTMs,
// ad click IDs) and the integration log — where it was sent, with what
// outcome, and every attempt / status check.

const TRACKING_ROWS = [
  ['utm_source', 'Source (utm_source)'],
  ['utm_medium', 'Medium (utm_medium)'],
  ['utm_campaign', 'Campaign (utm_campaign)'],
  ['utm_term', 'Term (utm_term)'],
  ['utm_content', 'Content (utm_content)'],
  ['gclid', 'Google Ads click (gclid)'],
  ['gbraid', 'Google Ads click, iOS app (gbraid)'],
  ['wbraid', 'Google Ads click, iOS web (wbraid)'],
  ['fbc', 'Meta click (fbc)'],
  ['fbp', 'Meta browser ID (fbp)'],
];

const GOOGLE_CLICK_KEYS = ['gclid', 'gbraid', 'wbraid'];

export function hasGoogleAdsClick(metadata) {
  return GOOGLE_CLICK_KEYS.some(k => typeof metadata?.[k] === 'string' && metadata[k]);
}

// Why the spam filter held a response — the reason codes of
// backend/src/utils/spamCheck.js (REASONS), in the operator's words.
const SPAM_REASONS = {
  honeypot: 'A hidden bot-trap field was filled in',
  no_token: 'Sent without loading the form page (typical for bots)',
  bad_token: 'Sent with an invalid form token (typical for bots)',
  token_expired: 'The form was opened more than 24 hours before sending',
  too_fast: 'Sent within seconds of opening the form',
  disposable_email: 'Throwaway e-mail address',
  placeholder_email: 'Placeholder e-mail address (test@…, example.com, …)',
  email_typo: 'E-mail domain looks like a typo (gmail.con, …)',
  fake_phone: 'Phone number looks made up',
  fake_name: 'Name looks made up (asdf, test, Mustermann, …)',
  link_in_name: 'Link or HTML in a name field',
  html_in_text: 'HTML or BBCode in an answer',
  links_in_text: 'Several links in an answer',
  invalid_choice: 'An answer the form does not offer',
};

export function spamReasonText(code) {
  return SPAM_REASONS[code] || code;
}

const INTEGRATION_LABELS = {
  webhook: 'Webhook',
  email: 'Email notification',
  google_sheets: 'Google Sheets',
  google_ads_conversion: 'Google Ads (Server-Side Conversion)',
  meta_conversion_api: 'Meta Conversions API',
};

// status → [label, tone]
const STATUS = {
  pending: ['Pending', 'wait'],
  success: ['Uploaded', 'ok'],
  processing: ['Uploaded – awaiting confirmation', 'wait'],
  unconfirmed: ['Uploaded – unconfirmed', 'wait'],
  skipped: ['Skipped', 'skip'],
  retrying: ['Failed – retrying', 'fail'],
  dead: ['Failed', 'fail'],
  failed: ['Failed', 'fail'],
};

function StatusBadge({ status }) {
  const [label, tone] = STATUS[status] || [status, 'skip'];
  return <span className={`badge resp-status resp-status-${tone}`}>{label}</span>;
}

// The safe summary facts the backend keeps per outcome (never payloads).
const FACTS = [
  ['requestId', 'Request ID'],
  ['requestStatus', 'Google status'],
  ['errorReasons', 'Error reasons'],
  ['fieldWarnings', 'Field warnings'],
  ['eventsReceived', 'Events received'],
  ['fbtraceId', 'fbtrace_id'],
  ['testEvent', 'Test event'],
  ['httpStatus', 'HTTP status'],
  ['updatedRange', 'Range'],
  ['smtp', 'SMTP reply'],
];

function Facts({ response }) {
  if (!response) return null;
  const rows = FACTS.filter(([key]) => response[key] !== undefined && response[key] !== null && response[key] !== '');
  if (!rows.length) return null;
  return (
    <dl className="resp-facts">
      {rows.map(([key, label]) => (
        <React.Fragment key={key}>
          <dt>{label}</dt>
          <dd>{Array.isArray(response[key]) ? response[key].join(', ') : String(response[key])}</dd>
        </React.Fragment>
      ))}
    </dl>
  );
}

function DeliveryCard({ delivery }) {
  const message = delivery.response?.message || delivery.last_error || '';
  const waiting = delivery.status === 'processing' || delivery.status === 'retrying';
  return (
    <div className="resp-delivery">
      <div className="resp-delivery-head">
        <strong>{INTEGRATION_LABELS[delivery.type] || delivery.type}</strong>
        <StatusBadge status={delivery.status} />
      </div>
      {message && <p className="resp-delivery-message">{message}</p>}
      <div className="resp-delivery-meta">
        Last update {formatServerDateTime(delivery.updated_at)}
        {waiting && delivery.next_attempt_at && <> · next {delivery.status === 'processing' ? 'check' : 'attempt'} {formatServerDateTime(delivery.next_attempt_at)}</>}
      </div>
      <Facts response={delivery.response} />
      {delivery.log?.length > 0 && (
        <details className="resp-history">
          <summary>History ({delivery.log.length})</summary>
          <ol>
            {delivery.log.map((entry, i) => (
              <li key={i}>
                <span className="resp-history-time">{formatServerDateTime(entry.created_at)}</span>
                <span>{entry.kind === 'status_check' ? 'Status check' : 'Attempt'}</span>
                <StatusBadge status={entry.status} />
                {entry.message && <span className="resp-history-message">{entry.message}</span>}
              </li>
            ))}
          </ol>
        </details>
      )}
    </div>
  );
}

export default function SubmissionDetail({ formId, submission, fields, formatValue, onClose, onRelease }) {
  const [deliveries, setDeliveries] = useState(null);
  const [logError, setLogError] = useState('');
  const metadata = submission.metadata || {};
  const trackingRows = TRACKING_ROWS.filter(([key]) => metadata[key]);
  const dialogRef = useRef(null);
  useDialogFocus(dialogRef);

  useEffect(() => {
    let cancelled = false;
    setDeliveries(null);
    setLogError('');
    api.getSubmissionIntegrations(formId, submission.id)
      .then(d => { if (!cancelled) setDeliveries(d.deliveries); })
      .catch(err => { if (!cancelled) setLogError(err.message || 'Failed to load the integration log'); });
    return () => { cancelled = true; };
  }, [formId, submission.id]);

  useEffect(() => {
    const onKey = (e) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  return (
    <div className="resp-backdrop" onClick={(e) => { if (e.target === e.currentTarget) onClose(); }}>
      <div ref={dialogRef} className="card resp-dialog" role="dialog" aria-modal="true" aria-labelledby="resp-detail-title">
        <div className="resp-dialog-head">
          <div>
            <h3 id="resp-detail-title">Response details</h3>
            <div className="resp-dialog-sub">Submitted {formatServerDateTime(submission.created_at)}</div>
          </div>
          <button className="btn btn-sm btn-secondary" onClick={onClose} autoFocus>Close</button>
        </div>

        {metadata.spam && (
          <section className="resp-section">
            <h4>{submission.status === 'spam' ? 'Held as spam' : 'Released from spam'}</h4>
            <ul style={{ margin: '0 0 8px 18px', padding: 0 }}>
              {(metadata.spam.reasons || []).map(r => <li key={r}>{spamReasonText(r)}</li>)}
            </ul>
            {submission.status === 'spam' ? (
              <>
                <p className="resp-muted">Not sent to any integration, lodgely or calon while it is held.</p>
                {onRelease && <button className="btn btn-sm btn-primary" onClick={onRelease}>Not spam — release</button>}
              </>
            ) : (
              metadata.spam.releasedAt && <p className="resp-muted">Released {formatServerDateTime(metadata.spam.releasedAt)}.</p>
            )}
          </section>
        )}

        <section className="resp-section">
          <h4>Answers</h4>
          <dl className="resp-facts">
            {fields.map(f => (
              <React.Fragment key={f.id}>
                <dt>{f.label || f.question || f.id}</dt>
                <dd>
                  {formatValue(submission.data?.[f.id], f)}
                  {isFileValue(submission.data?.[f.id]) && (
                    <button
                      type="button"
                      className="btn btn-sm btn-secondary"
                      style={{ marginLeft: 8 }}
                      onClick={() => downloadFile(submission.data[f.id])}
                    >
                      Download
                    </button>
                  )}
                </dd>
              </React.Fragment>
            ))}
          </dl>
        </section>

        <section className="resp-section">
          <h4>Tracking</h4>
          {trackingRows.length === 0 ? (
            <p className="resp-muted">
              No UTM parameters or click IDs were captured. They are only captured when the form was opened
              from a link carrying them, and only after cookie consent.
            </p>
          ) : (
            <dl className="resp-facts">
              {trackingRows.map(([key, label]) => (
                <React.Fragment key={key}>
                  <dt>{label}</dt>
                  <dd className="resp-mono">{metadata[key]}</dd>
                </React.Fragment>
              ))}
            </dl>
          )}
        </section>

        <section className="resp-section">
          <h4>Integrations</h4>
          {logError && <p className="resp-muted">{logError}</p>}
          {!logError && deliveries === null && <p className="resp-muted">Loading…</p>}
          {deliveries && deliveries.length === 0 && (
            <p className="resp-muted">No integration ran for this response.</p>
          )}
          {deliveries && deliveries.map(d => <DeliveryCard key={d.id} delivery={d} />)}
        </section>
      </div>
    </div>
  );
}
