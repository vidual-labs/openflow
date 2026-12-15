import React, { useState, useEffect } from 'react';
import { useParams, useNavigate } from 'react-router';
import FormRenderer from '../components/FormRenderer';
import { api } from '../api';
import { LOCALES, browserLocale, loadErrorText } from '../locales';
import { captureTracking, withMetaCookies } from '../clickIds';
import { readStorage, writeStorage } from '../utils/storage';

function CookieBanner({ form, onAccept, onDecline }) {
  const es = form.end_screen || {};
  // Defaults follow the form's language (Design tab), like every other
  // respondent-facing string; the operator's own texts still win.
  const locale = LOCALES[form.theme?.language] || LOCALES.en;
  const text = es.cookieConsentText || locale.cookieConsentText;
  const acceptLabel = es.cookieConsentAcceptLabel || locale.cookieAccept;
  const declineLabel = es.cookieConsentDeclineLabel || locale.cookieDecline;
  const primary = form.theme?.primaryColor || '#6C5CE7';

  return (
    <div
      role="region"
      aria-label={locale.cookieBannerLabel}
      style={{
        position: 'fixed', bottom: 0, left: 0, right: 0, zIndex: 9999,
        background: '#fff', borderTop: '1px solid #e0e0e0',
        boxShadow: '0 -4px 24px rgba(0,0,0,0.10)',
        padding: '16px 24px',
        display: 'flex', flexDirection: 'column', gap: 12,
      }}
    >
      <p style={{ margin: 0, fontSize: 14, color: '#2D3436', lineHeight: 1.5 }}>{text}</p>
      <div style={{ display: 'flex', gap: 10 }}>
        <button
          onClick={onAccept}
          style={{
            background: primary, color: '#fff', border: 'none',
            padding: '9px 20px', borderRadius: 8, fontSize: 14, fontWeight: 600, cursor: 'pointer',
          }}
        >
          {acceptLabel}
        </button>
        <button
          onClick={onDecline}
          style={{
            background: 'none', color: '#636E72', border: '1px solid #ccc',
            padding: '9px 20px', borderRadius: 8, fontSize: 14, cursor: 'pointer',
          }}
        >
          {declineLabel}
        </button>
      </div>
    </div>
  );
}

// Shown instead of GTM when the API left the form's container out because
// this browser is signed in to OpenFlow (`gtmSuppressed`, routes/public.js):
// a third-party tag on this origin would otherwise run with the session.
// Respondents never get the flag, so their page is unchanged. Inline styles
// only — admin CSS must never reach the form pages.
export function GtmSuppressedNotice({ form }) {
  const [hidden, setHidden] = useState(false);
  if (!form?.gtmSuppressed || hidden) return null;
  const locale = LOCALES[form.theme?.language] || LOCALES.en;
  return (
    <div
      role="status"
      style={{
        position: 'fixed', top: 8, left: '50%', transform: 'translateX(-50%)', zIndex: 9998,
        width: 'max-content', maxWidth: 'calc(100% - 16px)', boxSizing: 'border-box',
        display: 'flex', alignItems: 'flex-start', gap: 10,
        padding: '7px 10px 7px 12px', borderRadius: 8,
        background: 'rgba(45, 52, 54, 0.9)', color: '#fff',
        fontFamily: '-apple-system, BlinkMacSystemFont, \'Segoe UI\', Roboto, sans-serif',
        fontSize: 12, lineHeight: 1.45, boxShadow: '0 2px 10px rgba(0,0,0,0.15)',
      }}
    >
      <span>{locale.gtmSuppressedNotice}</span>
      <button
        type="button"
        onClick={() => setHidden(true)}
        aria-label={locale.gtmSuppressedDismiss}
        title={locale.gtmSuppressedDismiss}
        style={{ background: 'none', border: 'none', color: 'inherit', cursor: 'pointer', fontSize: 15, lineHeight: 1, padding: 0, opacity: 0.75 }}
      >
        ×
      </button>
    </div>
  );
}

export default function FormView({ slugProp, hostMode = false }) {
  const params = useParams();
  const slug = slugProp || params.slug;
  const navigate = useNavigate();
  const [form, setForm] = useState(null);
  const [error, setError] = useState('');
  // null = not yet determined, true = accepted, false = declined, 'pending' = needs banner
  const [cookieConsent, setCookieConsent] = useState(null);
  const [clickIds, setClickIds] = useState({});

  // The browser tab shows the form's title, not the app name.
  useEffect(() => {
    if (!form?.title) return undefined;
    const prev = document.title;
    document.title = form.title;
    return () => { document.title = prev; };
  }, [form?.title]);

  // Force light theme on public form pages (dark mode is admin-only)
  useEffect(() => {
    const root = document.documentElement;
    const prev = root.getAttribute('data-theme');
    root.setAttribute('data-theme', 'light');
    return () => {
      if (prev) root.setAttribute('data-theme', prev);
      else root.removeAttribute('data-theme');
    };
  }, []);

  // Keep the document's declared language in sync with the form's respondent-
  // facing language, so assistive tech uses the right pronunciation/voice
  // (WCAG 3.1.1) instead of whatever the admin shell's <html lang> happens to be.
  useEffect(() => {
    const root = document.documentElement;
    const prev = root.getAttribute('lang');
    root.setAttribute('lang', form?.theme?.language === 'de' ? 'de' : 'en');
    return () => {
      if (prev) root.setAttribute('lang', prev);
      else root.removeAttribute('lang');
    };
  }, [form?.theme?.language]);

  useEffect(() => {
    api.getPublicForm(slug)
      .then(d => {
        // On a per-form subdomain the canonical URL is just "/" — never
        // navigate away from it even after a slug rename.
        if (!hostMode && d.form && d.form.slug && d.form.slug !== slug) {
          // Keep the query string: links shared before a rename carry the
          // ad click ids (gclid/fbclid) the conversion uploads depend on.
          navigate(`/f/${d.form.slug}${window.location.search}${window.location.hash}`, { replace: true });
          return;
        }
        setForm(d.form);
      })
      .catch(e => setError({ status: e.status }));
  }, [slug, navigate, hostMode]);

  // Determine cookie consent state once form is loaded. This gates both GTM
  // injection and ad click-ID capture (gclid/gbraid/wbraid/fbclid), so it no longer
  // short-circuits on gtm_id alone.
  useEffect(() => {
    if (!form) return;
    if (!form.end_screen?.cookieConsentEnabled) { setCookieConsent(true); return; }
    const stored = readStorage('local', `of_cc_${form.id}`);
    if (stored === 'accepted') { setCookieConsent(true); }
    else if (stored === 'declined') { setCookieConsent(false); }
    else { setCookieConsent('pending'); }
  }, [form]);

  // Capture ad click IDs (Google Ads gclid/gbraid/wbraid, Meta fbclid) and
  // UTM parameters from the landing URL, once consent allows it, so they can
  // ride along with the submission (server-side conversion upload, reporting).
  useEffect(() => {
    if (cookieConsent !== true) return;
    const ids = captureTracking();
    if (Object.keys(ids).length) setClickIds(ids);
  }, [cookieConsent]);

  // Inject GTM only when consent is given — and never for a browser signed in
  // to OpenFlow (the API then sends no container and `gtmSuppressed`).
  useEffect(() => {
    if (!form?.gtm_id || form.gtmSuppressed || cookieConsent !== true) return;
    if (!/^GTM-[A-Z0-9]+$/.test(form.gtm_id)) return;
    const script = document.createElement('script');
    script.innerHTML = `
      (function(w,d,s,l,i){w[l]=w[l]||[];w[l].push({'gtm.start':
      new Date().getTime(),event:'gtm.js'});var f=d.getElementsByTagName(s)[0],
      j=d.createElement(s),dl=l!='dataLayer'?'&l='+l:'';j.async=true;j.src=
      'https://www.googletagmanager.com/gtm.js?id='+i+dl;f.parentNode.insertBefore(j,f);
      })(window,document,'script','dataLayer','${form.gtm_id}');
    `;
    document.head.appendChild(script);
    return () => { if (document.head.contains(script)) document.head.removeChild(script); };
  }, [form?.gtm_id, form?.gtmSuppressed, cookieConsent]);

  function handleAccept() {
    writeStorage('local', `of_cc_${form.id}`, 'accepted');
    setCookieConsent(true);
  }
  function handleDecline() {
    writeStorage('local', `of_cc_${form.id}`, 'declined');
    setCookieConsent(false);
  }

  if (error) return <div style={{ padding: 40, textAlign: 'center' }} role="alert"><h2>{loadErrorText(error)}</h2></div>;
  if (!form) return <div style={{ padding: 40, textAlign: 'center' }} role="status" aria-live="polite">{browserLocale().loading}</div>;

  return (
    <>
      <FormRenderer form={form} onSubmit={(data, spam) => api.submitForm(slug, data, cookieConsent === true ? withMetaCookies(clickIds) : clickIds, { ...spam, startToken: form.startToken })} />
      <GtmSuppressedNotice form={form} />
      {cookieConsent === 'pending' && (
        <CookieBanner form={form} onAccept={handleAccept} onDecline={handleDecline} />
      )}
    </>
  );
}
