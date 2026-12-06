/* Remote sign-in and station data. Classic script, also required by node tests.
   The publishable key is read from data/vector-config.js. This file never
   reads a service-role key and never writes a password. If the station server
   does not answer, sign-in reports that and the page keeps the demo roster. */
(function (root) {
  'use strict';

  var QUEUE_KEY = 'vatc.syncQueue.v1';
  var DOWN = 'The station server did not answer. Demo sign-in on this device still works.';
  var signedUpAs = '';
  var client = null;
  var reach = 'unknown';
  var bag = emptyBag();

  function emptyBag() {
    return {
      id: '',
      facilityId: '',
      user: null,
      roster: [],
      positionsByCode: {},
      acadsByPublic: {},
      lessonsByPublic: {},
      study: { lessons: [], cards: [] },
      pendingConfirm: false,
      flushing: false
    };
  }

  function config() {
    return root.VATC_CONFIG || {};
  }

  function enabled() {
    return config().useSupabase === true && !!config().supabaseUrl && !!config().supabasePublishableKey;
  }

  function transportDown(err) {
    if (!err) return false;
    if (err.status === 0) return true;
    if (String(err.name || '') === 'AuthRetryableFetchError') return true;
    return /failed to fetch|network|load failed|timeout|aborted/i.test(String(err.message || ''));
  }

  function doFetch(url, opts) {
    var fn = root.fetch;
    if (typeof fn !== 'function') {
      var err = new Error('network');
      err.status = 0;
      throw err;
    }
    return fn.call(root, url, opts);
  }

  function emailFor(username) {
    var name = String(username || '').trim().toLowerCase();
    if (!/^[a-z0-9._-]{1,80}$/.test(name) || /^[0-9]+$/.test(name)) return '';
    return name + '@users.vector.invalid';
  }

  function storage() {
    try {
      if (typeof localStorage !== 'undefined') return localStorage;
    } catch (e) { /* private mode */ }
    return root.__VATC_STORAGE || null;
  }

  function readQueue() {
    var store = storage();
    if (!store) return [];
    try {
      var data = JSON.parse(store.getItem(QUEUE_KEY) || '[]');
      return Array.isArray(data) ? data : [];
    } catch (e) {
      return [];
    }
  }

  function writeQueue(list) {
    var store = storage();
    if (!store) return;
    try { store.setItem(QUEUE_KEY, JSON.stringify(list)); } catch (e) { /* keep memory copy only */ }
  }

  function loadLibrary() {
    return new Promise(function (resolve, reject) {
      if (root.supabase && root.supabase.createClient) return resolve(root.supabase);
      if (typeof document === 'undefined') return reject(new Error('library'));
      var s = document.createElement('script');
      s.src = 'vendor/sb-client/client.js';
      s.onload = function () {
        if (root.supabase && root.supabase.createClient) resolve(root.supabase);
        else reject(new Error('library'));
      };
      s.onerror = function () { reject(new Error('library')); };
      document.head.appendChild(s);
    });
  }

  async function getClient() {
    if (client) return client;
    var lib = await loadLibrary();
    client = lib.createClient(config().supabaseUrl, config().supabasePublishableKey, {
      auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: false }
    });
    return client;
  }

  function monthYm(value) {
    var s = String(value || '');
    return /^\d{4}-\d{2}/.test(s) ? s.slice(0, 7) : '';
  }

  function mapPositions(rows) {
    return (rows || []).map(function (row) {
      var code = row.positions && row.positions.code || row.position_code || '';
      var out = { code: code, status: row.status || 'not started' };
      if (row.training_start_date) out.trainingStartDate = String(row.training_start_date).slice(0, 10);
      if (row.qualification_date) out.qualifiedDate = String(row.qualification_date).slice(0, 10);
      return out;
    }).filter(function (row) { return row.code; });
  }

  function mapCurrency(rows) {
    return (rows || []).map(function (row) {
      return {
        month: monthYm(row.month),
        position: row.position_code,
        hours: Number(row.hours)
      };
    }).filter(function (row) { return row.month && row.position && isFinite(row.hours); });
  }

  function mapHours(rows) {
    return (rows || []).map(function (row) {
      return {
        date: String(row.entry_date || '').slice(0, 10),
        position: row.position_code,
        hours: Number(row.hours),
        note: row.note || ''
      };
    });
  }

  function dataOf(res) {
    if (!res || res.error) {
      var err = new Error('read');
      err.cause = res && res.error;
      throw err;
    }
    return res.data || [];
  }

  async function loadSession(sb) {
    var session = await sb.auth.getSession();
    var user = session && session.data && session.data.session && session.data.session.user;
    if (!user) {
      bag = emptyBag();
      return '';
    }
    var profiles = dataOf(await sb.from('profiles').select('id, username, display_name, facility_id, role, email_confirmed_at, contact_email, facilities!profiles_facility_id_fkey(item_prefix,name), facility_crews(name)').eq('id', user.id));
    var profile = profiles[0];
    if (!profile) return 'This account has no station profile yet.';
    if (!profile.email_confirmed_at) {
      bag.id = profile.id;
      bag.facilityId = profile.facility_id;
      bag.pendingConfirm = true;
      bag.user = {
        username: profile.username,
        name: profile.display_name,
        facility: profile.facility_id,
        stationId: profile.facility_id,
        crew: '',
        role: profile.role,
        email: profile.contact_email || '',
        pending: true,
        accessCode: '',
        positions: [],
        lessonsDone: [],
        testsPassed: [],
        hoursLog: [],
        currency: []
      };
      bag.roster = [];
      bag.study = { lessons: [], cards: [] };
      return 'confirm';
    }
    bag.pendingConfirm = false;
    var facility = profile.facilities || {};
    var crew = profile.facility_crews || {};
    var positions = dataOf(await sb.from('user_positions').select('status, training_start_date, qualification_date, positions(code)').eq('profile_id', profile.id));
    var currency = dataOf(await sb.from('monthly_currency').select('position_code, month, hours').eq('profile_id', profile.id));
    var hours = dataOf(await sb.from('hours_log').select('entry_date, position_code, hours, note').eq('profile_id', profile.id));
    var passedAcads = dataOf(await sb.from('user_acads_passed').select('acads(public_id)').eq('profile_id', profile.id));
    var passedLessons = dataOf(await sb.from('user_lessons_passed').select('lessons(public_id)').eq('profile_id', profile.id));
    var catalogPositions = dataOf(await sb.from('positions').select('id, code, name').eq('facility_id', profile.facility_id));
    var lessons = dataOf(await sb.from('lessons').select('id, public_id, title, kind, state').eq('state', 'approved'));
    var acads = dataOf(await sb.from('acads').select('id, public_id, title, lesson_id').eq('state', 'approved'));
    var cards = dataOf(await sb.from('flashcards').select('id, prompt, answer, quizlet_id').eq('state', 'approved'));
    var cites = dataOf(await sb.from('citations').select('item_kind, item_id, locator, quote'));
    var people = dataOf(await sb.from('profiles').select('username, display_name, role, facility_id, facilities!profiles_facility_id_fkey(item_prefix), facility_crews(name)'));
    bag.id = profile.id;
    bag.facilityId = profile.facility_id;
    bag.positionsByCode = {};
    catalogPositions.forEach(function (row) { if (row.code) bag.positionsByCode[row.code] = row.id; });
    bag.acadsByPublic = {};
    acads.forEach(function (row) { if (row.public_id) bag.acadsByPublic[row.public_id] = row.id; });
    bag.lessonsByPublic = {};
    lessons.forEach(function (row) { if (row.public_id) bag.lessonsByPublic[row.public_id] = row; });
    var lessonsDone = [];
    passedAcads.forEach(function (row) {
      if (row.acads && row.acads.public_id) lessonsDone.push(row.acads.public_id);
    });
    passedLessons.forEach(function (row) {
      if (row.lessons && row.lessons.public_id) lessonsDone.push(row.lessons.public_id);
    });
    bag.user = {
      username: profile.username,
      name: profile.display_name,
      facility: facility.item_prefix || profile.facility_id,
      stationId: profile.facility_id,
      crew: crew.name || '',
      role: profile.role,
      accessCode: '',
      positions: mapPositions(positions),
      lessonsDone: lessonsDone,
      testsPassed: bag.user && bag.user.username === profile.username ? (bag.user.testsPassed || []) : [],
      hoursLog: mapHours(hours),
      currency: mapCurrency(currency)
    };
    bag.roster = people.map(function (row) {
      var fac = row.facilities || {};
      var crewRow = row.facility_crews || {};
      return {
        username: row.username,
        name: row.display_name,
        facility: fac.item_prefix || row.facility_id,
        crew: crewRow.name || '',
        role: row.role,
        accessCode: ''
      };
    });
    var citeByItem = {};
    cites.forEach(function (row) {
      var key = row.item_kind + ':' + row.item_id;
      if (!citeByItem[key]) citeByItem[key] = row;
    });
    bag.study = {
      lessons: lessons.map(function (row) {
        return { id: row.public_id, title: row.title, kind: row.kind };
      }),
      cards: cards.map(function (row) {
        var cite = citeByItem['flashcard:' + row.id] || {};
        return { prompt: row.prompt, answer: row.answer, locator: cite.locator || '', quote: cite.quote || '' };
      })
    };
    return '';
  }

  async function login(username, password) {
    if (!enabled()) return 'Station sign-in is off.';
    var email = emailFor(username);
    if (!email) return 'That username or password does not match.';
    try {
      var sb = await getClient();
      var signed = await sb.auth.signInWithPassword({ email: email, password: password });
      if (!signed || signed.error) {
        if (transportDown(signed && signed.error)) {
          reach = 'down';
          return DOWN;
        }
        return 'That username or password does not match.';
      }
      var err = await loadSession(sb);
      if (err) return err;
      await flush();
      return '';
    } catch (e) {
      if (e && e.message === 'library') return 'The station sign-in did not load.';
      if (transportDown(e)) {
        reach = 'down';
        return DOWN;
      }
      return 'The station sign-in did not load.';
    }
  }

  async function logout() {
    bag = emptyBag();
    if (!enabled() || !client) return;
    try { await client.auth.signOut(); } catch (e) { /* local session is already cleared */ }
  }

  async function probe() {
    if (!enabled()) {
      reach = 'off';
      return false;
    }
    var ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
    var timer = ctrl ? setTimeout(function () { ctrl.abort(); }, 6000) : null;
    try {
      var res = await doFetch(String(config().supabaseUrl).replace(/\/$/, '') + '/auth/v1/health', {
        headers: { apikey: config().supabasePublishableKey },
        cache: 'no-store',
        signal: ctrl ? ctrl.signal : undefined
      });
      reach = res && res.ok ? 'up' : 'down';
    } catch (e) {
      reach = 'down';
    }
    if (timer) clearTimeout(timer);
    return reach === 'up';
  }

  async function restore() {
    if (!enabled()) return;
    var up = await probe();
    if (!up) return;
    try {
      var sb = await getClient();
      await loadSession(sb);
      await flush();
    } catch (e) {
      if (transportDown(e) || transportDown(e && e.cause)) reach = 'down';
    }
  }

  function base() {
    return bag.user;
  }

  function roster() {
    return bag.roster.slice();
  }

  function applyLocal(part, list) {
    if (!bag.user) return;
    if (part === 'positions') bag.user.positions = list;
    else if (part === 'currency') bag.user.currency = list;
    else if (part === 'hoursLog') bag.user.hoursLog = list;
    else if (part === 'lessonsDone') bag.user.lessonsDone = list;
    else if (part === 'testsPassed') bag.user.testsPassed = list;
  }

  function write(part, list) {
    applyLocal(part, list);
    if (part === 'testsPassed') return;
    var queue = readQueue().filter(function (job) { return job.part !== part; });
    queue.push({ part: part, list: list });
    writeQueue(queue);
    flush();
  }

  function online() {
    if (typeof navigator === 'undefined') return true;
    return navigator.onLine !== false;
  }

  async function send(part, list) {
    var sb = await getClient();
    if (part === 'currency') {
      for (var i = 0; i < list.length; i++) {
        var row = list[i];
        var saved = await sb.from('monthly_currency').upsert({
          profile_id: bag.id,
          facility_id: bag.facilityId,
          position_code: row.position,
          month: row.month + '-01',
          hours: row.hours
        }, { onConflict: 'profile_id,facility_id,position_code,month' });
        if (saved.error) throw saved.error;
      }
      return;
    }
    if (part === 'positions') {
      for (var p = 0; p < list.length; p++) {
        var pos = list[p];
        var positionId = bag.positionsByCode[pos.code];
        if (!positionId) continue;
        var status = pos.status || 'not started';
        var body = {
          profile_id: bag.id,
          position_id: positionId,
          facility_id: bag.facilityId,
          status: status,
          training_start_date: status === 'not started' ? null : (pos.trainingStartDate || null),
          qualification_date: status === 'qualified' ? (pos.qualifiedDate || null) : null
        };
        var up = await sb.from('user_positions').upsert(body, { onConflict: 'profile_id,position_id' });
        if (up.error) throw up.error;
      }
      return;
    }
    if (part === 'hoursLog') {
      var removed = await sb.from('hours_log').delete().eq('profile_id', bag.id);
      if (removed.error) throw removed.error;
      if (!list.length) return;
      var inserted = await sb.from('hours_log').insert(list.map(function (row) {
        return {
          profile_id: bag.id,
          facility_id: bag.facilityId,
          position_code: row.position,
          entry_date: row.date,
          hours: row.hours,
          note: row.note || null
        };
      }));
      if (inserted.error) throw inserted.error;
      return;
    }
    if (part === 'lessonsDone') {
      var wantedAcads = {};
      var wantedLessons = {};
      list.forEach(function (id) {
        if (bag.acadsByPublic[id]) wantedAcads[id] = bag.acadsByPublic[id];
        else if (bag.lessonsByPublic[id] && bag.lessonsByPublic[id].kind === 'no_acad') wantedLessons[id] = bag.lessonsByPublic[id].id;
      });
      var haveAcads = dataOf(await sb.from('user_acads_passed').select('acad_id, acads(public_id)').eq('profile_id', bag.id));
      var haveLessons = dataOf(await sb.from('user_lessons_passed').select('lesson_id, lessons(public_id)').eq('profile_id', bag.id));
      var seenAcad = {};
      for (var a = 0; a < haveAcads.length; a++) {
        var ap = haveAcads[a].acads && haveAcads[a].acads.public_id;
        seenAcad[ap] = true;
        if (ap && !wantedAcads[ap]) {
          var delA = await sb.from('user_acads_passed').delete().eq('profile_id', bag.id).eq('acad_id', haveAcads[a].acad_id);
          if (delA.error) throw delA.error;
        }
      }
      var acadIds = Object.keys(wantedAcads);
      for (var n = 0; n < acadIds.length; n++) {
        if (seenAcad[acadIds[n]]) continue;
        var addA = await sb.from('user_acads_passed').insert({ profile_id: bag.id, acad_id: wantedAcads[acadIds[n]] });
        if (addA.error) throw addA.error;
      }
      var seenLesson = {};
      for (var l = 0; l < haveLessons.length; l++) {
        var lp = haveLessons[l].lessons && haveLessons[l].lessons.public_id;
        seenLesson[lp] = true;
        if (lp && !wantedLessons[lp]) {
          var delL = await sb.from('user_lessons_passed').delete().eq('profile_id', bag.id).eq('lesson_id', haveLessons[l].lesson_id);
          if (delL.error) throw delL.error;
        }
      }
      var lessonIds = Object.keys(wantedLessons);
      for (var m = 0; m < lessonIds.length; m++) {
        if (seenLesson[lessonIds[m]]) continue;
        var addL = await sb.from('user_lessons_passed').insert({ profile_id: bag.id, lesson_id: wantedLessons[lessonIds[m]] });
        if (addL.error) throw addL.error;
      }
    }
  }

  async function flush() {
    if (bag.flushing || !bag.id || !online()) return;
    var queue = readQueue();
    if (!queue.length) return;
    bag.flushing = true;
    var pending = queue.slice();
    try {
      for (var i = 0; i < pending.length; i++) {
        await send(pending[i].part, pending[i].list);
        queue = readQueue().filter(function (job) { return job.part !== pending[i].part; });
        writeQueue(queue);
      }
    } catch (e) { /* leave the queue for the next connection */ }
    bag.flushing = false;
  }

  function account() {
    return { id: bag.id, facilityId: bag.facilityId };
  }

  async function token() {
    if (!enabled() || !client) return '';
    var session = await client.auth.getSession();
    var live = session && session.data && session.data.session;
    return live && live.access_token || '';
  }

  async function grab(sb, table, columns) {
    var res = await sb.from(table).select(columns).order('id', { ascending: false });
    if (res.error) throw res.error;
    return res.data || [];
  }

  async function reviewQueue() {
    if (!enabled() || !bag.id) return { jobs: [], items: [] };
    var sb = await getClient();
    var jobs = await grab(sb, 'generation_jobs', 'id, status, stage, error, note');
    var cites = await grab(sb, 'citations', 'item_kind, item_id, locator, quote');
    function citeFor(kind, id) {
      return cites.find(function (row) { return row.item_kind === kind && String(row.item_id) === String(id); }) || {};
    }
    function pack(kind, rows, titleOf, detailOf) {
      return rows.filter(function (row) { return row.origin !== 'catalog'; }).map(function (row) {
        var cite = citeFor(kind, row.id);
        return {
          kind: kind,
          id: row.id,
          title: titleOf(row),
          detail: detailOf(row),
          state: row.state,
          verify: row.verify_status || 'needs_review',
          locator: cite.locator || '',
          quote: cite.quote || ''
        };
      });
    }
    var items = []
      .concat(pack('position', await grab(sb, 'positions', 'id, code, name, state, verify_status, origin'), function (row) { return row.code + ' · ' + row.name; }, function () { return ''; }))
      .concat(pack('lesson', await grab(sb, 'lessons', 'id, public_id, title, summary, state, verify_status, origin'), function (row) { return row.public_id + ' · ' + row.title; }, function (row) { return row.summary || ''; }))
      .concat(pack('acad', await grab(sb, 'acads', 'id, public_id, title, summary, state, verify_status, origin'), function (row) { return row.public_id + ' · ' + row.title; }, function (row) { return row.summary || ''; }))
      .concat(pack('quizlet', await grab(sb, 'quizlets', 'id, title, state, verify_status, origin'), function (row) { return row.title; }, function () { return ''; }))
      .concat(pack('flashcard', await grab(sb, 'flashcards', 'id, prompt, answer, state, verify_status, origin'), function (row) { return row.prompt; }, function (row) { return row.answer || ''; }));
    return { jobs: jobs, items: items.filter(function (row) { return row.state !== 'approved'; }) };
  }

  async function reviewUpdate(kind, id, patch) {
    var table = { position: 'positions', lesson: 'lessons', acad: 'acads', quizlet: 'quizlets', flashcard: 'flashcards' }[kind];
    if (!table || !enabled()) throw new Error('Station sign-in is off.');
    var sb = await getClient();
    var res = await sb.from(table).update(patch).eq('id', id);
    if (res.error) throw res.error;
  }

  function studyBlock(esc) {
    if (!enabled() || !bag.user) return '';
    esc = esc || function (s) { return String(s || ''); };
    var lessons = bag.study.lessons.map(function (row) {
      return '<div class="pos-row"><div class="name"><b>' + esc(row.id) + '</b> ' + esc(row.title) + '</div><span class="pill ok">Approved</span></div>';
    }).join('');
    var cards = bag.study.cards.map(function (row) {
      var cite = row.quote ? '<div class="when">' + esc(row.locator) + ' · ' + esc(row.quote) + '</div>' : '';
      return '<div class="pos-row"><div class="name"><b>' + esc(row.prompt) + '</b> ' + esc(row.answer) + '</div>' + cite + '</div>';
    }).join('');
    var empty = !lessons && !cards ? '<p class="log-lead">No station-built lesson or flashcard is approved yet.</p>' : '';
    return '<h2 class="sec">Station build</h2><p class="log-lead">Approved items for this station. Drafts are not listed.</p>' + empty + lessons + cards;
  }

  function b64ToBuf(value) {
    var s = String(value || '').replace(/-/g, '+').replace(/_/g, '/');
    var pad = s.length % 4 === 0 ? '' : '='.repeat(4 - (s.length % 4));
    var bin = atob(s + pad);
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out.buffer;
  }

  function bufToB64(buf) {
    var bytes = buf instanceof ArrayBuffer ? new Uint8Array(buf) : new Uint8Array(buf);
    var bin = '';
    for (var i = 0; i < bytes.length; i++) bin += String.fromCharCode(bytes[i]);
    return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/g, '');
  }

  function creationOptions(options) {
    var publicKey = {
      challenge: b64ToBuf(options.challenge),
      rp: options.rp,
      user: {
        id: b64ToBuf(options.user.id),
        name: options.user.name,
        displayName: options.user.displayName
      },
      pubKeyCredParams: options.pubKeyCredParams,
      timeout: options.timeout,
      attestation: options.attestation,
      authenticatorSelection: options.authenticatorSelection
    };
    if (options.excludeCredentials && options.excludeCredentials.length) {
      publicKey.excludeCredentials = options.excludeCredentials.map(function (row) {
        return { type: 'public-key', id: b64ToBuf(row.id), transports: row.transports };
      });
    }
    return { publicKey: publicKey };
  }

  function requestOptions(options) {
    return {
      publicKey: {
        challenge: b64ToBuf(options.challenge),
        rpId: options.rpId,
        timeout: options.timeout,
        userVerification: options.userVerification || 'required'
      }
    };
  }

  function packCredential(cred) {
    var raw = cred.rawId;
    var id = typeof raw === 'string' ? raw : bufToB64(raw);
    var response = cred.response || {};
    var packed = {
      id: id,
      rawId: id,
      type: cred.type || 'public-key',
      clientExtensionResults: {},
      response: { clientDataJSON: bufToB64(response.clientDataJSON) }
    };
    if (response.attestationObject) {
      packed.response.attestationObject = bufToB64(response.attestationObject);
      if (response.getTransports) packed.response.transports = response.getTransports();
    } else {
      packed.response.authenticatorData = bufToB64(response.authenticatorData);
      packed.response.signature = bufToB64(response.signature);
      if (response.userHandle) packed.response.userHandle = bufToB64(response.userHandle);
    }
    return packed;
  }

  async function callFunction(name, body) {
    var sb = await getClient();
    if (!sb.functions || !sb.functions.invoke) throw new Error('library');
    var res = await sb.functions.invoke(name, { body: body });
    if (!res || res.error) {
      if (transportDown(res && res.error)) {
        reach = 'down';
        return { error: DOWN };
      }
      return { error: 'The station could not complete that request.' };
    }
    if (res.data && res.data.error) return { error: String(res.data.error) };
    return { data: res.data || {} };
  }

  function credentialsApi() {
    return root.navigator && root.navigator.credentials;
  }

  async function join(fields) {
    if (!enabled()) return 'Station sign-in is off.';
    try {
      var called = await callFunction('join', {
        facilityId: fields && fields.facilityId,
        firstName: fields && fields.firstName,
        lastName: fields && fields.lastName,
        contactEmail: fields && fields.contactEmail,
        username: fields && fields.username,
        password: fields && fields.password
      });
      if (called.error) return called.error;
      var username = (called.data && called.data.username) || (fields && fields.username);
      var err = await login(username, fields.password);
      if (err && err !== 'confirm') return err;
      signedUpAs = username || '';
      return err === 'confirm' ? 'confirm' : '';
    } catch (e) {
      if (e && e.message === 'library') return 'The station sign-in did not load.';
      if (transportDown(e)) reach = 'down';
      return DOWN;
    }
  }

  async function listStations(accessCode) {
    if (!enabled()) return { error: 'Station sign-in is off.' };
    try {
      return await callFunction('join', { stations: true, accessCode: accessCode || '' });
    } catch (e) {
      if (transportDown(e)) {
        reach = 'down';
        return { error: DOWN };
      }
      return { error: 'The station list did not load.' };
    }
  }

  async function requestReset(email) {
    if (!enabled()) return 'Station sign-in is off.';
    try {
      await callFunction('reset', { email: String(email || '').trim().toLowerCase() });
      return '';
    } catch (e) {
      if (transportDown(e)) {
        reach = 'down';
        return DOWN;
      }
      return '';
    }
  }

  async function completeReset(token, password, password2) {
    if (!enabled()) return { error: 'Station sign-in is off.' };
    try {
      var called = await callFunction('reset', { reset: token, password: password, password2: password2 });
      if (called.error) return { error: called.error };
      var data = called.data || {};
      if (!data.token_hash) return { error: '', signedIn: false };
      var sb = await getClient();
      var otp = await sb.auth.verifyOtp({ token_hash: data.token_hash, type: data.type || 'magiclink' });
      if (!otp || otp.error) return { error: '', signedIn: false };
      var err = await loadSession(sb);
      if (err && err !== 'confirm') return { error: err };
      return { error: '', signedIn: true };
    } catch (e) {
      if (transportDown(e)) {
        reach = 'down';
        return { error: DOWN };
      }
      return { error: 'The station could not set the password.' };
    }
  }

  async function confirmEmail(token) {
    if (!enabled()) return 'Station sign-in is off.';
    try {
      var called = await callFunction('join', { confirm: token });
      return called.error || '';
    } catch (e) {
      if (transportDown(e)) {
        reach = 'down';
        return DOWN;
      }
      return 'The station could not confirm the account.';
    }
  }

  async function resendConfirm() {
    if (!enabled()) return 'Station sign-in is off.';
    try {
      var called = await callFunction('join', { resend: true });
      return called.error || '';
    } catch (e) {
      if (transportDown(e)) {
        reach = 'down';
        return DOWN;
      }
      return 'The station could not resend the confirmation.';
    }
  }

  async function listSignups() {
    if (!enabled()) return [];
    var sb = await getClient();
    var res = await sb.from('signup_log').select('id, display_name, email, facility_id, created_at, confirmed_at').order('created_at', { ascending: false });
    if (res.error) throw res.error;
    return res.data || [];
  }

  async function removeSignup(id) {
    var called = await callFunction('signup-admin', { id: id });
    if (called.error) throw new Error(called.error);
  }

  async function previewCode(accessCode) {
    if (!enabled()) return { error: 'Station sign-in is off.' };
    try {
      return await callFunction('join', { preview: true, accessCode: accessCode });
    } catch (e) {
      if (transportDown(e)) {
        reach = 'down';
        return { error: DOWN };
      }
      return { error: 'The station could not read that invite.' };
    }
  }

  async function listMembers() {
    if (!enabled()) return [];
    var sb = await getClient();
    var res = await sb.from('profiles').select('id, username, display_name, role, contact_email, created_at, facility_id').order('created_at', { ascending: false });
    if (res.error) throw res.error;
    return res.data || [];
  }

  async function setMemberRole(id, role) {
    if (role !== 'student' && role !== 'trainer' && role !== 'station_admin') throw new Error('role');
    if (!enabled()) throw new Error('station');
    var sb = await getClient();
    var res = await sb.from('profiles').update({ role: role }).eq('id', id);
    if (res.error) throw res.error;
  }

  async function signInWithPasskey() {
    if (!enabled()) return 'Station sign-in is off.';
    if (!credentialsApi()) return 'This browser cannot use Face ID. The password still works.';
    try {
      var started = await callFunction('passkey', { action: 'login-options' });
      if (started.error) return started.error;
      var cred = await credentialsApi().get(requestOptions(started.data.options));
      if (!cred) return 'Face ID was cancelled. The password still works.';
      var verified = await callFunction('passkey', {
        action: 'login-verify',
        challengeId: started.data.challengeId,
        credential: packCredential(cred)
      });
      if (verified.error) return verified.error;
      var sb = await getClient();
      var otp = await sb.auth.verifyOtp({
        token_hash: verified.data.token_hash,
        type: verified.data.type || 'magiclink'
      });
      if (!otp || otp.error) return 'The station could not start the session.';
      var err = await loadSession(sb);
      if (err) return err;
      await flush();
      return '';
    } catch (e) {
      if (e && (e.name === 'NotAllowedError' || e.name === 'AbortError')) {
        return 'Face ID was cancelled. The password still works.';
      }
      if (transportDown(e)) {
        reach = 'down';
        return DOWN;
      }
      return 'Face ID could not be checked. The password still works.';
    }
  }

  async function registerPasskey() {
    if (!enabled() || !bag.id) return 'Sign in before turning on Face ID.';
    if (!credentialsApi()) return 'This browser cannot use Face ID. The password still works.';
    try {
      var started = await callFunction('passkey', { action: 'register-options' });
      if (started.error) return started.error;
      var cred = await credentialsApi().create(creationOptions(started.data.options));
      if (!cred) return 'Face ID was cancelled. The password still works.';
      var verified = await callFunction('passkey', {
        action: 'register-verify',
        challengeId: started.data.challengeId,
        credential: packCredential(cred)
      });
      return verified.error || '';
    } catch (e) {
      if (e && (e.name === 'NotAllowedError' || e.name === 'AbortError')) {
        return 'Face ID was cancelled. The password still works.';
      }
      return 'Face ID could not be saved. The password still works.';
    }
  }

  async function listCodes() {
    if (!enabled()) return [];
    var sb = await getClient();
    var res = await sb.from('access_codes').select('id, code, role, max_uses, use_count, expires_at, revoked_at').is('revoked_at', null).order('id', { ascending: false });
    if (res.error) throw res.error;
    return res.data || [];
  }

  async function createCode(input) {
    if (!enabled() || !bag.facilityId) throw new Error('station');
    var role = input && (input.role === 'trainer' || input.role === 'station_admin') ? input.role : 'student';
    var body = { facility_id: bag.facilityId, role: role };
    if (input && input.maxUses) body.max_uses = input.maxUses;
    if (input && input.expiresAt) body.expires_at = input.expiresAt;
    var sb = await getClient();
    var res = await sb.from('access_codes').insert(body).select('id, code, role, max_uses, use_count, expires_at, revoked_at');
    if (res.error || !res.data || !res.data[0]) throw res.error || new Error('code');
    return res.data[0];
  }

  async function revokeCode(id) {
    if (!enabled()) throw new Error('station');
    var sb = await getClient();
    var res = await sb.from('access_codes').update({ revoked_at: new Date().toISOString() }).eq('id', id);
    if (res.error) throw res.error;
  }

  root.VATC_DATA = {
    enabled: enabled,
    emailFor: emailFor,
    login: login,
    logout: logout,
    restore: restore,
    probe: probe,
    reachable: function () { return reach === 'up'; },
    unreachable: function () { return reach === 'down'; },
    downMessage: function () { return DOWN; },
    join: join,
    signedUpUsername: function () { return signedUpAs; },
    listStations: listStations,
    confirmEmail: confirmEmail,
    requestReset: requestReset,
    completeReset: completeReset,
    resendConfirm: resendConfirm,
    listSignups: listSignups,
    removeSignup: removeSignup,
    pendingConfirm: function () { return !!bag.pendingConfirm; },
    previewCode: previewCode,
    listMembers: listMembers,
    setMemberRole: setMemberRole,
    signInWithPasskey: signInWithPasskey,
    registerPasskey: registerPasskey,
    listCodes: listCodes,
    createCode: createCode,
    revokeCode: revokeCode,
    base: base,
    roster: roster,
    write: write,
    studyBlock: studyBlock,
    account: account,
    token: token,
    reviewQueue: reviewQueue,
    reviewUpdate: reviewUpdate,
    _setClientForTest: function (next) { client = next; }
  };

})(typeof globalThis !== 'undefined' ? globalThis : this);
if (typeof module !== 'undefined' && module.exports) module.exports = globalThis.VATC_DATA;
