/* Admin upload and review. The attestation box has to be checked before a
   file can be sent. With station sign-in off, nothing is uploaded. */
(function (root) {
  'use strict';

  var ATTEST = 'unclassified, not Distribution C, not NATOPS';
  var state = {
    attested: false,
    file: null,
    docType: 'other',
    msg: '',
    jobs: [],
    items: [],
    loaded: false,
    loading: false,
    editing: ''
  };

  function remote() {
    return !!(root.VATC_DATA && root.VATC_DATA.enabled && root.VATC_DATA.enabled() && root.VATC_CONFIG && root.VATC_CONFIG.workerUrl);
  }

  function notify() {
    try { document.dispatchEvent(new CustomEvent('vatc-build')); } catch (e) { /* tests have no document */ }
  }

  function badge(verify) {
    if (verify === 'passed') return '<span class="pill ok">Cite passed</span>';
    if (verify === 'failed') return '<span class="pill warn">Cite failed</span>';
    return '<span class="pill warn">Needs review</span>';
  }

  function html(esc) {
    esc = esc || function (s) { return String(s == null ? '' : s); };
    if (root.VATC_DATA && root.VATC_DATA.enabled && root.VATC_DATA.enabled() && !state.loaded && !state.loading) {
      state.loading = true;
      root.VATC_DATA.reviewQueue().then(function (pack) {
        state.jobs = pack.jobs || [];
        state.items = pack.items || [];
        state.loaded = true;
        state.loading = false;
        notify();
      }).catch(function () {
        state.msg = 'The review list did not load.';
        state.loaded = true;
        state.loading = false;
        notify();
      });
    }
    var jobs = state.jobs.length ? state.jobs.map(function (job) {
      return '<p class="log-posline"><b>Job ' + esc(job.id) + '</b><span>' + esc(job.status) + (job.stage ? ' · ' + esc(job.stage) : '') + '</span></p>' +
        (job.error ? '<p class="log-err">' + esc(job.error) + '</p>' : '') +
        (job.note ? '<p class="log-lead">' + esc(job.note) + '</p>' : '');
    }).join('') : '<p class="log-lead">No generation jobs yet.</p>';
    var groups = { position: 'Positions', lesson: 'Lessons', acad: 'ACADs', quizlet: 'Quizlets', flashcard: 'Flashcards' };
    var queue = Object.keys(groups).map(function (kind) {
      var rows = state.items.filter(function (item) { return item.kind === kind; });
      var cards = rows.length ? rows.map(function (item) {
        var id = esc(item.id);
        var canApprove = item.verify === 'passed' && item.state === 'draft';
        var editing = state.editing === kind + ':' + item.id;
        var editor = editing ? '<label>Text<textarea id="bld-text" maxlength="2000">' + esc(item.detail || item.title) + '</textarea></label><button type="button" class="btn" data-action="bldsave" data-kind="' + esc(kind) + '" data-id="' + id + '">Save edit</button>' : '';
        return '<article class="crw-block"><p>' + badge(item.verify) + ' <span class="pill">' + esc(item.state) + '</span></p><p><b>' + esc(item.title) + '</b></p>' +
          (item.detail ? '<p class="log-lead">' + esc(item.detail) + '</p>' : '') +
          '<p class="log-lead">' + esc(item.locator) + (item.quote ? ' · ' + esc(item.quote) : ' · No cite') + '</p>' + editor +
          '<div class="log-tools"><button type="button" class="btn sec" data-action="bldedit" data-kind="' + esc(kind) + '" data-id="' + id + '">Edit</button>' +
          '<button type="button" class="btn" data-action="bldapprove" data-kind="' + esc(kind) + '" data-id="' + id + '"' + (canApprove ? '' : ' disabled') + '>Approve</button>' +
          '<button type="button" class="btn sec" data-action="bldreject" data-kind="' + esc(kind) + '" data-id="' + id + '">Reject</button>' +
          '<button type="button" class="btn sec" data-action="bldcheck" data-kind="' + esc(kind) + '" data-id="' + id + '">Check cite</button></div></article>';
      }).join('') : '<p class="log-lead">None waiting.</p>';
      return '<section class="crw-block"><h3>' + groups[kind] + '</h3>' + cards + '</section>';
    }).join('');
    return '<section class="crw-block"><h3>Station build</h3>' +
      '<p class="log-lead">Upload this station\'s own unclassified notes. Students and trainers see an item only after you approve it.</p>' +
      (state.msg ? '<p class="log-err" role="alert">' + esc(state.msg) + '</p>' : '') +
      '<form class="log-form" onsubmit="return false">' +
      '<label><input id="bld-attest" type="checkbox"' + (state.attested ? ' checked' : '') + '> ' + esc(ATTEST) + '</label>' +
      '<label>Document type<select id="bld-type">' +
      [['local_lq', 'Local LQ'], ['strip_guide', 'Strip guide'], ['qual_sheet', 'Qual sheet'], ['other', 'Other']].map(function (row) {
        return '<option value="' + row[0] + '"' + (state.docType === row[0] ? ' selected' : '') + '>' + row[1] + '</option>';
      }).join('') + '</select></label>' +
      '<label>File<input id="bld-file" type="file" accept=".txt,.md,.pdf,application/pdf,text/plain"></label>' +
      (state.file ? '<p class="log-lead">' + esc(state.file.name) + '</p>' : '') +
      '<button type="button" class="btn" data-action="bldupload"' + (state.attested ? '' : ' disabled') + '>Upload</button>' +
      '</form></section>' +
      '<section class="crw-block"><h3>Jobs</h3>' + jobs + '</section>' +
      '<h2 class="sec">Review queue</h2><p class="log-lead">A failed cite cannot be approved. Edit it, then check the cite again.</p>' + queue;
  }

  async function upload() {
    if (!state.attested) {
      state.msg = 'Check the attestation before the file can be stored.';
      notify();
      return;
    }
    if (!state.file) {
      state.msg = 'Choose a file. Nothing was stored.';
      notify();
      return;
    }
    var cfg = root.VATC_CONFIG || {};
    if (!remote() || !root.VATC_DATA || !root.VATC_DATA.token) {
      state.msg = 'The upload service is not configured. The file was not stored.';
      notify();
      return;
    }
    var token = await root.VATC_DATA.token();
    if (!token) {
      state.msg = 'Sign in to this station before uploading. The file was not stored.';
      notify();
      return;
    }
    var body = new FormData();
    body.set('file', state.file);
    body.set('doc_type', state.docType || 'other');
    body.set('attestation_accepted', 'true');
    body.set('attestation', ATTEST);
    var account = root.VATC_DATA.account ? root.VATC_DATA.account() : {};
    if (account.facilityId) body.set('facility_id', account.facilityId);
    var res = await fetch(String(cfg.workerUrl).replace(/\/$/, '') + '/api/uploads', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token },
      body: body
    });
    var payload = {};
    try { payload = await res.json(); } catch (e) { payload = {}; }
    state.msg = res.ok ? 'Upload queued as job ' + (payload.job_id || '') + '.' : (payload.error || 'The upload was refused. The file was not stored.');
    state.loaded = false;
    notify();
  }

  async function decide(kind, id, mode, text) {
    if (!root.VATC_DATA || !root.VATC_DATA.reviewUpdate || !root.VATC_DATA.enabled()) {
      state.msg = 'Station sign-in is off, so this draft was not changed.';
      notify();
      return;
    }
    var account = root.VATC_DATA.account();
    var patch = {};
    if (mode === 'approve') {
      patch = { state: 'approved', approved_by: account.id, approved_at: new Date().toISOString() };
    } else if (mode === 'reject') {
      patch = { state: 'rejected', approved_by: null, approved_at: null };
    } else if (mode === 'edit') {
      if (kind === 'flashcard') patch = { answer: text };
      else if (kind === 'position') patch = { name: text };
      else patch = { title: text };
    }
    try {
      await root.VATC_DATA.reviewUpdate(kind, id, patch);
      state.msg = mode === 'approve' ? 'Approved. Students at this station can see it.' : 'Saved as a draft.';
      state.editing = '';
      state.loaded = false;
    } catch (e) {
      state.msg = 'That change was not saved. A failed cite cannot be approved.';
    }
    notify();
  }

  async function checkCite(kind, id) {
    var cfg = root.VATC_CONFIG || {};
    if (!remote()) {
      state.msg = 'The cite check runs after the upload service is configured.';
      notify();
      return;
    }
    var token = await root.VATC_DATA.token();
    var res = await fetch(String(cfg.workerUrl).replace(/\/$/, '') + '/api/verify', {
      method: 'POST',
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify({ kind: kind, id: Number(id) })
    });
    state.msg = res.ok ? 'Cite check finished. The item is still a draft.' : 'The cite check did not finish.';
    state.loaded = false;
    notify();
  }

  function action(name, el) {
    el = el || {};
    if (name === 'bldattest') {
      state.attested = !!el.checked;
      notify();
      return;
    }
    if (name === 'bldfile') { state.file = el.file || null; notify(); return; }
    if (name === 'bldupload') { upload(); return; }
    var kind = el.dataset ? el.dataset.kind : el.kind;
    var id = el.dataset ? el.dataset.id : el.id;
    if (name === 'bldedit') { state.editing = kind + ':' + id; notify(); return; }
    if (name === 'bldsave') {
      var field = document.getElementById('bld-text');
      decide(kind, id, 'edit', field ? field.value : (el.text || ''));
      return;
    }
    if (name === 'bldapprove') { decide(kind, id, 'approve'); return; }
    if (name === 'bldreject') { decide(kind, id, 'reject'); return; }
    if (name === 'bldcheck') { checkCite(kind, id); }
  }

  function onChange(e) {
    var el = e.target;
    if (!el || !el.id) return;
    if (el.id === 'bld-attest') action('bldattest', el);
    if (el.id === 'bld-file') { state.file = el.files && el.files[0] || state.file; notify(); }
    if (el.id === 'bld-type') state.docType = el.value || 'other';
  }

  if (typeof document !== 'undefined' && document.addEventListener) {
    document.addEventListener('change', onChange);
  }

  root.VATC_BUILD = { html: html, action: action, ATTEST: ATTEST };
})(typeof globalThis !== 'undefined' ? globalThis : this);
