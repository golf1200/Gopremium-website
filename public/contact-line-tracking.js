(function initContactLineTracking(window, document) {
  'use strict';

  var GLOBAL_KEY = '__gpContactLineTrackingV2';
  var LEGACY_SENT_KEY = 'gp_contact_line_sent_v1';
  var ATTRIBUTION_KEY = 'gp_attribution_v1';
  var LEAD_ID_KEY = 'gp_lead_id_v1';
  var ATTR_KEYS = [
    'gclid', 'gbraid', 'wbraid', 'utm_source', 'utm_medium', 'utm_campaign',
    'utm_content', 'utm_term', 'landing_path', 'referrer_host', 'marketing_source'
  ];

  if (window[GLOBAL_KEY]) return;

  function sessionGet(key) {
    try { return window.sessionStorage.getItem(key) || ''; } catch (_error) { return ''; }
  }
  function sessionSet(key, value) {
    try { window.sessionStorage.setItem(key, value); } catch (_error) { /* fail soft */ }
  }
  function correlationId() {
    if (window.crypto && typeof window.crypto.randomUUID === 'function') return window.crypto.randomUUID();
    return 'line_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 12);
  }
  function safeJson(value) {
    try { return JSON.parse(value || '{}') || {}; } catch (_error) { return {}; }
  }
  function clean(value, max) { return String(value == null ? '' : value).trim().slice(0, max); }
  function firstTouchAttribution() {
    var stored = safeJson(sessionGet(ATTRIBUTION_KEY));
    var query = new URLSearchParams(window.location.search || '');
    var out = {};
    ATTR_KEYS.forEach(function (key) {
      out[key] = clean(stored[key] || query.get(key) || '', key === 'landing_path' ? 1200 : 512);
    });
    if (!out.landing_path || out.landing_path.charAt(0) !== '/') out.landing_path = clean(window.location.pathname || '/', 1200);
    if (!out.referrer_host && document.referrer) {
      try { out.referrer_host = clean(new URL(document.referrer).hostname, 255); } catch (_error) { /* ignore */ }
    }
    return out;
  }
  function leadId() {
    var existing = sessionGet(LEAD_ID_KEY);
    if (existing) return existing;
    var created = correlationId().replace(/[^A-Za-z0-9_-]/g, '_').slice(0, 128);
    sessionSet(LEAD_ID_KEY, created);
    return created;
  }
  function placementFor(link) {
    return clean(link.getAttribute('data-line-placement') || link.id || link.className || link.textContent || 'line_link', 160);
  }
  function emit(name, params) {
    if (typeof window.gtag !== 'function') return false;
    window.gtag('event', name, params);
    return true;
  }
  function emitLegacyContactLine(params) {
    if (sessionGet(LEGACY_SENT_KEY) === '1') return false;
    sessionSet(LEGACY_SENT_KEY, '1');
    return emit('contact_line', Object.assign({}, params, {
      measurement_stage: 'outbound_click',
      dedupe_scope: 'browser_tab_session',
      dedupe_version: 'contact-line-v1-transition'
    }));
  }
  function submitLineStart(link) {
    var eventId = correlationId();
    var payload = {
      contractVersion: 'line-attribution-v1', event_id: eventId, lead_id: leadId(),
      clicked_at: new Date().toISOString(), placement: placementFor(link),
      attribution: firstTouchAttribution()
    };
    var common = {
      source: window.location.pathname || '/', placement: payload.placement,
      measurement_stage: 'outbound_click', event_id: eventId
    };
    emit('line_click_attempt', common);
    emitLegacyContactLine(common);

    var form = document.createElement('form');
    form.method = 'POST'; form.action = '/api/line-start'; form.target = '_blank'; form.style.display = 'none';
    var input = document.createElement('input');
    input.type = 'hidden'; input.name = 'payload'; input.value = JSON.stringify(payload);
    form.appendChild(input); document.body.appendChild(form);
    try { form.submit(); } finally { form.remove(); }
  }
  function onDocumentClick(event) {
    var target = event.target;
    var lineLink = target && target.closest && target.closest('a[href*="lin.ee"]');
    if (lineLink) { event.preventDefault(); submitLineStart(lineLink); return; }
    var phoneLink = target && target.closest && target.closest('a[href^="tel:"]');
    if (phoneLink) {
      emit('phone_click', {
        source: window.location.pathname || '/', placement: placementFor(phoneLink),
        measurement_stage: 'outbound_click', event_id: correlationId()
      });
    }
  }
  // React CTA components still call track('contact_line', ...). Route that
  // transitional event through the same session dedupe used by the delegated
  // document handler so one click cannot be counted twice while bubbling.
  window.gpTrackContactLine = function gpTrackContactLine(params) {
    return emitLegacyContactLine(Object.assign({
      source: window.location.pathname || '/', placement: 'react_cta'
    }, params || {}));
  };
  window[GLOBAL_KEY] = { submitLineStart: submitLineStart };
  document.addEventListener('click', onDocumentClick);
})(window, document);
