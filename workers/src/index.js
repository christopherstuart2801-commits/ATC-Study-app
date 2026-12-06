import { buildDrafts, parseModelJson } from './drafts.js';
import { chunkText, extractText } from './extract.js';
import { ATTESTATION, DOC_TYPES, acceptedType, blockedMarker, safeName } from './scan.js';
import { buildMessages, chunksForFacility, verifyItem } from './verify.js';
import { sameSecret, welcomeLetter, resetLetter } from './welcome.js';

const MAX_BYTES = 20000000;

function corsHeaders(env, request) {
  const origin = request.headers.get('Origin') || '';
  const allowed = String(env.ALLOWED_ORIGINS || '').split(',').map((s) => s.trim()).filter(Boolean);
  const headers = {
    'Access-Control-Allow-Headers': 'Authorization, Content-Type',
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    Vary: 'Origin'
  };
  if (allowed.includes(origin)) headers['Access-Control-Allow-Origin'] = origin;
  return headers;
}

function json(env, request, status, body) {
  return new Response(JSON.stringify(body), {
    status: status,
    headers: Object.assign({ 'Content-Type': 'application/json; charset=utf-8' }, corsHeaders(env, request))
  });
}

function safeError(err) {
  const msg = String((err && err.message) || 'The job failed.');
  if (msg.length > 240 || /[\r\n]/.test(msg)) return 'The job failed.';
  return msg;
}

async function caller(env, request) {
  const header = request.headers.get('Authorization') || '';
  const jwt = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!jwt || jwt === env.SUPABASE_SERVICE_ROLE_KEY) return null;
  const userRes = await fetch(env.SUPABASE_URL + '/auth/v1/user', {
    headers: { apikey: env.SUPABASE_PUBLISHABLE_KEY, Authorization: 'Bearer ' + jwt }
  });
  if (!userRes.ok) return null;
  const user = await userRes.json();
  const profRes = await fetch(env.SUPABASE_URL + '/rest/v1/profiles?id=eq.' + encodeURIComponent(user.id) + '&select=id,role,facility_id', {
    headers: {
      apikey: env.SUPABASE_PUBLISHABLE_KEY,
      Authorization: 'Bearer ' + jwt,
      Accept: 'application/json'
    }
  });
  if (!profRes.ok) return null;
  const rows = await profRes.json();
  const profile = rows && rows[0];
  if (!profile) return null;
  if (profile.role !== 'station_admin' && profile.role !== 'owner') return null;
  return profile;
}

async function rest(env, path, init) {
  const res = await fetch(env.SUPABASE_URL + '/rest/v1/' + path, {
    method: init && init.method || 'GET',
    body: init && init.body,
    headers: Object.assign({
      apikey: env.SUPABASE_SERVICE_ROLE_KEY,
      Authorization: 'Bearer ' + env.SUPABASE_SERVICE_ROLE_KEY,
      'Content-Type': 'application/json',
      Prefer: 'return=representation',
      Accept: 'application/json'
    }, (init && init.headers) || {})
  });
  const text = await res.text();
  if (!res.ok) throw new Error('The station database rejected the write.');
  return text ? JSON.parse(text) : null;
}

function facilityFor(profile, requested) {
  if (profile.role === 'owner') {
    if (!/^[A-Z0-9]{3,4}$/.test(requested || '')) return '';
    return requested;
  }
  if (requested && requested !== profile.facility_id) return '';
  return profile.facility_id || '';
}

async function rejectUpload(env, profile, facilityId, file, docType, reason) {
  await rest(env, 'station_uploads', {
    method: 'POST',
    body: JSON.stringify({
      facility_id: facilityId,
      uploaded_by: profile.id,
      original_filename: safeName(file.name),
      r2_key: null,
      file_type: 'text/plain',
      byte_size: file.size || 0,
      doc_type: docType,
      attestation_accepted: true,
      attestation_text: ATTESTATION,
      attestation_at: new Date().toISOString(),
      status: 'rejected'
    })
  });
  return reason;
}

async function handleUpload(env, request, profile) {
  const form = await request.formData();
  const attested = String(form.get('attestation') || '');
  const accepted = String(form.get('attestation_accepted') || '');
  if (accepted !== 'true' || attested !== ATTESTATION) {
    return json(env, request, 400, { error: 'The attestation is required before a file can be stored.' });
  }
  const docType = String(form.get('doc_type') || '');
  if (!DOC_TYPES.includes(docType)) return json(env, request, 400, { error: 'Choose a document type.' });
  const facilityId = facilityFor(profile, String(form.get('facility_id') || profile.facility_id || ''));
  if (!facilityId) return json(env, request, 403, { error: 'That station is not yours.' });
  const file = form.get('file');
  if (!file || typeof file.arrayBuffer !== 'function') return json(env, request, 400, { error: 'Choose a file.' });
  if (file.size > MAX_BYTES) return json(env, request, 400, { error: 'That file is over 20 MB.' });
  const bytes = new Uint8Array(await file.arrayBuffer());
  const fileType = acceptedType(file.name, bytes);
  if (!fileType) return json(env, request, 400, { error: 'Upload a text file or a PDF.' });
  const marker = blockedMarker(new TextDecoder('utf-8', { fatal: false }).decode(bytes));
  if (marker) {
    await rejectUpload(env, profile, facilityId, file, docType, 'The file was refused and was not stored.');
    return json(env, request, 422, { error: 'The file was refused and was not stored.' });
  }

  const filename = safeName(file.name);
  const placeholder = await rest(env, 'station_uploads', {
    method: 'POST',
    body: JSON.stringify({
      facility_id: facilityId,
      uploaded_by: profile.id,
      original_filename: filename,
      r2_key: null,
      file_type: fileType,
      byte_size: bytes.byteLength,
      doc_type: docType,
      attestation_accepted: true,
      attestation_text: ATTESTATION,
      attestation_at: new Date().toISOString(),
      status: 'received'
    })
  });
  const upload = placeholder[0];
  const key = 'stations/' + facilityId + '/' + upload.id + '/' + filename;
  await env.STATION_DOCS.put(key, bytes, { httpMetadata: { contentType: fileType } });
  await rest(env, 'station_uploads?id=eq.' + upload.id, {
    method: 'PATCH',
    body: JSON.stringify({ r2_key: key })
  });
  const jobs = await rest(env, 'generation_jobs', {
    method: 'POST',
    body: JSON.stringify({ facility_id: facilityId, status: 'queued', stage: 'extract' })
  });
  const job = jobs[0];
  await rest(env, 'generation_job_uploads', {
    method: 'POST',
    body: JSON.stringify({ job_id: job.id, upload_id: upload.id })
  });
  await env.BUILD_QUEUE.send({ jobId: job.id, facilityId: facilityId });
  return json(env, request, 202, { upload_id: upload.id, job_id: job.id, status: 'queued' });
}

async function grok(env, chunks) {
  if (!env.XAI_API_KEY) throw new Error('XAI_API_KEY is not set.');
  const res = await fetch(env.XAI_API_BASE.replace(/\/$/, '') + '/chat/completions', {
    method: 'POST',
    headers: {
      Authorization: 'Bearer ' + env.XAI_API_KEY,
      'Content-Type': 'application/json'
    },
    body: JSON.stringify({
      model: env.XAI_MODEL || 'grok-4',
      temperature: 0,
      response_format: { type: 'json_object' },
      messages: buildMessages(chunks)
    })
  });
  if (!res.ok) throw new Error('The model request failed.');
  const data = await res.json();
  const text = data && data.choices && data.choices[0] && data.choices[0].message && data.choices[0].message.content;
  return { model: parseModelJson(text), usage: data.usage || {} };
}

async function saveDrafts(env, built, lessonIds) {
  async function insertRows(table, rows) {
    if (!rows.length) return [];
    const payload = rows.map((row) => {
      const copy = Object.assign({}, row);
      delete copy.cites;
      delete copy.position_codes;
      delete copy.lesson_title;
      delete copy.quizlet_title;
      return copy;
    });
    return rest(env, table, { method: 'POST', body: JSON.stringify(payload) });
  }
  const positions = await insertRows('positions', built.drafts.positions);
  const lessons = await insertRows('lessons', built.drafts.lessons);
  built.drafts.acads.forEach((row, index) => {
    const lesson = lessons.find((item) => item.title === row.lesson_title) || lessons[0];
    if (lesson) row.lesson_id = lesson.id;
    else built.drafts.acads[index] = null;
  });
  const acads = await insertRows('acads', built.drafts.acads.filter((row) => row && row.lesson_id));
  const quizlets = await insertRows('quizlets', built.drafts.quizlets.map((row) => {
    const copy = Object.assign({}, row);
    delete copy.position_code;
    return copy;
  }));
  built.drafts.flashcards.forEach((row) => {
    const quiz = quizlets.find((item) => item.title === row.quizlet_title) || quizlets[0];
    if (quiz) row.quizlet_id = quiz.id;
  });
  const cards = await insertRows('flashcards', built.drafts.flashcards.filter((row) => row.prompt && row.answer && row.quizlet_id));
  const saved = [
    ['position', positions, built.drafts.positions],
    ['lesson', lessons, built.drafts.lessons],
    ['acad', acads, built.drafts.acads.filter((row) => row && row.lesson_id)],
    ['quizlet', quizlets, built.drafts.quizlets],
    ['flashcard', cards, built.drafts.flashcards.filter((row) => row.quizlet_id)]
  ];
  const cites = [];
  saved.forEach(([kind, rows, source]) => {
    rows.forEach((row, index) => {
      (source[index].cites || []).forEach((cite) => {
        cites.push({
          facility_id: row.facility_id,
          upload_id: cite.upload_id,
          item_kind: kind,
          item_id: row.id,
          locator: cite.locator,
          quote: cite.quote
        });
      });
    });
  });
  if (cites.length) await rest(env, 'citations', { method: 'POST', body: JSON.stringify(cites) });
  if (lessons.length) {
    const links = [];
    lessons.forEach((lesson, index) => {
      (built.drafts.lessons[index].position_codes || []).forEach((code) => {
        const created = positions.find((row) => row.code === code);
        const positionId = created ? created.id : lessonIds && lessonIds[code];
        if (positionId) links.push({ lesson_id: lesson.id, position_id: positionId });
      });
    });
    if (links.length) await rest(env, 'lesson_positions', { method: 'POST', body: JSON.stringify(links) });
  }
  return saved;
}

export async function runJob(env, jobId) {
  const jobs = await rest(env, 'generation_jobs?id=eq.' + jobId + '&select=*', { method: 'GET' });
  const job = jobs && jobs[0];
  if (!job || job.status === 'succeeded' || job.status === 'failed') return;
  await rest(env, 'generation_jobs?id=eq.' + jobId, {
    method: 'PATCH',
    body: JSON.stringify({ status: 'running', stage: 'extract', started_at: new Date().toISOString() })
  });
  const links = await rest(env, 'generation_job_uploads?job_id=eq.' + jobId + '&select=upload_id', { method: 'GET' });
  const uploadIds = (links || []).map((row) => row.upload_id);
  if (!uploadIds.length) throw new Error('The job has no upload.');
  const uploads = await rest(env, 'station_uploads?id=in.(' + uploadIds.join(',') + ')&facility_id=eq.' + job.facility_id, { method: 'GET' });
  const chunks = [];
  for (const upload of uploads || []) {
    if (!upload.r2_key) continue;
    const object = await env.STATION_DOCS.get(upload.r2_key);
    if (!object) throw new Error('The stored file is missing.');
    const bytes = new Uint8Array(await object.arrayBuffer());
    const decoded = new TextDecoder('utf-8', { fatal: false }).decode(bytes);
    if (blockedMarker(decoded)) {
      await env.STATION_DOCS.delete(upload.r2_key);
      await rest(env, 'station_uploads?id=eq.' + upload.id, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'rejected', r2_key: null })
      });
      throw new Error('A file was refused during reading and was not kept.');
    }
    const text = extractText(bytes, upload.file_type);
    if (blockedMarker(text)) {
      await env.STATION_DOCS.delete(upload.r2_key);
      await rest(env, 'station_uploads?id=eq.' + upload.id, {
        method: 'PATCH',
        body: JSON.stringify({ status: 'rejected', r2_key: null })
      });
      throw new Error('A file was refused during reading and was not kept.');
    }
    if (text.length < 12) throw new Error('Could not read text from the file.');
    chunkText(text).forEach((chunk, index) => {
      chunks.push({
        facility_id: job.facility_id,
        upload_id: upload.id,
        chunk_index: index,
        locator: chunk.locator,
        body: chunk.body
      });
    });
  }
  await rest(env, 'generation_jobs?id=eq.' + jobId, { method: 'PATCH', body: JSON.stringify({ stage: 'chunk' }) });
  if (chunks.length) await rest(env, 'source_chunks', { method: 'POST', body: JSON.stringify(chunks) });
  const scoped = chunksForFacility(chunks, job.facility_id);
  await rest(env, 'generation_jobs?id=eq.' + jobId, { method: 'PATCH', body: JSON.stringify({ stage: 'generate' }) });
  const generated = await grok(env, scoped);
  await rest(env, 'generation_jobs?id=eq.' + jobId, { method: 'PATCH', body: JSON.stringify({ stage: 'verify' }) });
  const facilities = await rest(env, 'facilities?id=eq.' + job.facility_id + '&select=item_prefix', { method: 'GET' });
  const prefix = (facilities && facilities[0] && facilities[0].item_prefix) || job.facility_id;
  const existing = await rest(env, 'positions?facility_id=eq.' + job.facility_id + '&select=id,code', { method: 'GET' });
  const positionsByCode = {};
  (existing || []).forEach((row) => { positionsByCode[row.code] = row.id; });
  const built = buildDrafts({
    model: generated.model,
    chunks: scoped,
    facilityId: job.facility_id,
    prefix: prefix,
    jobId: job.id,
    positionsByCode: positionsByCode
  });
  await saveDrafts(env, built, positionsByCode);
  const note = built.dropped ? 'Dropped ' + built.dropped + ' items that looked like an answer key.' : null;
  await rest(env, 'generation_jobs?id=eq.' + jobId, {
    method: 'PATCH',
    body: JSON.stringify({
      status: 'succeeded',
      stage: 'verify',
      finished_at: new Date().toISOString(),
      note: note,
      model: env.XAI_MODEL || 'grok-4',
      prompt_tokens: generated.usage.prompt_tokens || null,
      completion_tokens: generated.usage.completion_tokens || null
    })
  });
  await rest(env, 'station_uploads?id=in.(' + uploadIds.join(',') + ')', {
    method: 'PATCH',
    body: JSON.stringify({ status: 'processed' })
  });
}

async function handleVerify(env, request, profile) {
  const body = await request.json();
  const kind = String(body.kind || '');
  const id = Number(body.id);
  const table = { lesson: 'lessons', acad: 'acads', quizlet: 'quizlets', flashcard: 'flashcards', position: 'positions' }[kind];
  if (!table || !id) return json(env, request, 400, { error: 'Choose an item to check.' });
  const rows = await rest(env, table + '?id=eq.' + id + '&select=id,facility_id,origin', { method: 'GET' });
  const item = rows && rows[0];
  if (!item) return json(env, request, 404, { error: 'That item was not found.' });
  if (item.origin === 'catalog') return json(env, request, 400, { error: 'Catalog positions are not generated drafts.' });
  if (profile.role !== 'owner' && item.facility_id !== profile.facility_id) {
    return json(env, request, 403, { error: 'That station is not yours.' });
  }
  const cites = await rest(env, 'citations?item_kind=eq.' + kind + '&item_id=eq.' + id, { method: 'GET' });
  const chunks = await rest(env, 'source_chunks?facility_id=eq.' + item.facility_id + '&select=facility_id,upload_id,locator,body', { method: 'GET' });
  const status = verifyItem({ citations: cites || [] }, chunksForFacility(chunks || [], item.facility_id));
  await rest(env, table + '?id=eq.' + id, { method: 'PATCH', body: JSON.stringify({ verify_status: status, state: 'draft', approved_by: null, approved_at: null }) });
  return json(env, request, 200, { id: id, verify_status: status, state: 'draft' });
}

async function handleWelcome(env, request) {
  const header = request.headers.get('Authorization') || '';
  const token = header.startsWith('Bearer ') ? header.slice(7).trim() : '';
  if (!sameSecret(token, env.WELCOME_HOOK_SECRET)) {
    return json(env, request, 401, { error: 'Not signed.' });
  }
  if (!env.EMAIL || typeof env.EMAIL.send !== 'function') {
    return json(env, request, 503, { error: 'Mail is not configured.' });
  }
  let body = {};
  try { body = await request.json(); } catch (e) { return json(env, request, 400, { error: 'That note could not be read.' }); }
  const to = String(body.to || '').trim();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(to)) return json(env, request, 400, { error: 'That email address is not usable.' });
  const letter = body.kind === 'reset' ? resetLetter(body) : welcomeLetter(body);
  if (!letter) return json(env, request, 400, { error: 'That note could not be read.' });
  try {
    await env.EMAIL.send({
      to: to,
      from: letter.from,
      subject: letter.subject,
      text: letter.text,
      html: letter.html
    });
  } catch (err) {
    // Log the reason, never the address. A plan limit shows up here.
    console.error('mail send failed:', String(err && err.code || ''), String(err && err.message || err).slice(0, 200));
    return json(env, request, 502, { error: 'The note could not be sent.', code: String(err && err.code || 'send_failed') });
  }
  return json(env, request, 200, { ok: true });
}

export default {
  async fetch(request, env) {
    if (request.method === 'OPTIONS') return new Response(null, { status: 204, headers: corsHeaders(env, request) });
    const url = new URL(request.url);
    try {
      if (request.method === 'POST' && url.pathname === '/api/welcome') return handleWelcome(env, request);
      const profile = await caller(env, request);
      if (!profile) return json(env, request, 401, { error: 'Sign in as a station admin.' });
      if (request.method === 'POST' && url.pathname === '/api/uploads') return handleUpload(env, request, profile);
      if (request.method === 'POST' && url.pathname === '/api/verify') return handleVerify(env, request, profile);
      return json(env, request, 404, { error: 'Not found.' });
    } catch (err) {
      return json(env, request, 500, { error: safeError(err) });
    }
  },
  async queue(batch, env) {
    for (const message of batch.messages) {
      const jobId = message.body && message.body.jobId;
      try {
        await runJob(env, jobId);
        message.ack();
      } catch (err) {
        try {
          await rest(env, 'generation_jobs?id=eq.' + jobId, {
            method: 'PATCH',
            body: JSON.stringify({ status: 'failed', error: safeError(err), finished_at: new Date().toISOString() })
          });
        } catch (e) { /* the queue retry is the record if the status write also fails */ }
        message.retry();
      }
    }
  }
};
