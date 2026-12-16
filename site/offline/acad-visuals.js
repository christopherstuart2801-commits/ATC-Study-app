/* Lesson visuals for the station ACAD list already in the page.
   Drawings use only wording from public JO 7110.65 text stored in this app.
   No exam answers and no controlled material. */
(function (root) {
  'use strict';

  function esc(value) {
    return String(value == null ? '' : value).replace(/[&<>"]/g, function (ch) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch];
    });
  }

  function radio(on) {
    var steps = [
      ['1', 'Aircraft', 'Identification of the aircraft'],
      ['2', 'ATC unit', 'Identification of the ATC unit'],
      ['3', 'Message', 'The message, if there is one'],
      ['4', 'Over', 'The word “over”, if required']
    ];
    var boxes = steps.map(function (step, i) {
      return '<button type="button" class="aid-step' + (i === on ? ' on' : '') + '" data-action="visstep" data-step="' + i + '"><b>' + step[0] + '</b><span>' + esc(step[1]) + '</span><small>' + esc(step[2]) + '</small></button>';
    }).join('<span class="aid-arrow" aria-hidden="true">→</span>');
    return '<div class="aid-flow" data-visual="radio">' + boxes + '</div>' +
      '<p class="aid-cite">JO 7110.65 2-4-8 · Radio message format. Initial contact, in this order.</p>';
  }

  function minima() {
    return '<svg class="aid-svg" viewBox="0 0 360 168" role="img" aria-label="Terminal radar separation from 7110.65 5-5-4">' +
      '<circle cx="168" cy="84" r="70" fill="none" stroke="#1f9c66" stroke-width="1.5"/>' +
      '<circle cx="168" cy="84" r="36" fill="none" stroke="#39f0a0" stroke-width="1.5"/>' +
      '<circle cx="168" cy="84" r="3" fill="#d6e7df"/>' +
      '<text x="176" y="80" fill="#d6e7df" font-size="11">Antenna</text>' +
      '<text x="206" y="58" fill="#39f0a0" font-size="11">Inside 40 miles · 3 miles</text>' +
      '<text x="206" y="118" fill="#8fd9b4" font-size="11">40 miles or more · 5 miles</text>' +
      '</svg>' +
      '<p class="aid-cite">JO 7110.65 5-5-4 · Minima. Single sensor ASR or DTAS. Other cases in that paragraph differ.</p>';
  }

  function pattern() {
    return '<svg class="aid-svg" viewBox="0 0 360 180" role="img" aria-label="Traffic pattern legs from the pilot/controller glossary">' +
      '<rect x="150" y="78" width="120" height="16" rx="2" fill="#1b2f29"/>' +
      '<text x="168" y="90" fill="#d6e7df" font-size="10">Runway</text>' +
      '<path d="M270 86 H300 V40 H70 V132 H150" fill="none" stroke="#39f0a0" stroke-width="1.6"/>' +
      '<text x="248" y="74" fill="#8fd9b4" font-size="11">Upwind</text>' +
      '<text x="150" y="32" fill="#8fd9b4" font-size="11">Crosswind</text>' +
      '<text x="78" y="74" fill="#8fd9b4" font-size="11">Downwind</text>' +
      '<text x="78" y="150" fill="#8fd9b4" font-size="11">Base</text>' +
      '<text x="168" y="150" fill="#8fd9b4" font-size="11">Final</text>' +
      '</svg>' +
      '<p class="aid-cite">JO 7110.65 Pilot/Controller Glossary · Traffic pattern. Upwind, crosswind, downwind, base, and final.</p>';
  }

  function drawing(id, on) {
    if (id === 'ACAD-0520') return radio(on);
    if (id === 'ACAD-0534' || id === 'ACAD-0540/0535') return minima();
    if (id === 'ACAD-0525/0526') return pattern();
    return '';
  }

  function html(topic, step) {
    if (!topic) return '';
    var id = String(topic.id || '');
    var on = Number(step) || 0;
    var body = drawing(id, on);
    var cite = '';
    var refs = topic.refs || [];
    for (var i = 0; i < refs.length; i++) {
      if (refs[i] && refs[i][0] && refs[i][2] !== 'hdr' && refs[i][2] !== 'blocked') { cite = refs[i][0]; break; }
    }
    return '<section class="aid" data-acad="' + esc(id) + '">' +
      '<p class="aid-k">' + esc(id) + '</p>' +
      '<h3>' + esc(topic.t || topic.full || '') + '</h3>' +
      '<p class="aid-req">' + esc(topic.req || '') + '</p>' +
      body +
      (cite && !body ? '<p class="aid-cite">This lesson starts at ' + esc(cite) + '.</p>' : '') +
      '</section>';
  }

  root.VATC_VISUAL = { html: html };
})(typeof globalThis !== 'undefined' ? globalThis : this);
