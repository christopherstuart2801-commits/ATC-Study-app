import test from 'node:test';
import assert from 'node:assert/strict';
import { buildDrafts } from '../src/drafts.js';
import { chunkText, extractText } from '../src/extract.js';
import { ATTESTATION, blockedMarker } from '../src/scan.js';
import { buildMessages, chunksForFacility, quoteFound, verifyItem } from '../src/verify.js';

const SOURCE = 'Ground Control coordinates runway crossings with Local Control before the aircraft moves.';

test('attestation text is the required sentence', () => {
  assert.equal(ATTESTATION, 'unclassified, not Distribution C, not NATOPS');
});

test('controlled markers and the personnel-identifier word are refused', () => {
  assert.equal(blockedMarker(SOURCE), '');
  assert.ok(blockedMarker('DISTRIBUTION STATEMENT C'));
  assert.ok(blockedMarker('This file is NATOPS'));
  assert.ok(blockedMarker('EDIPI 0000000000'));
  assert.equal(blockedMarker('Runway 21 is in use'), '');
});

test('a quote must be present in that station source', () => {
  const chunks = [
    { facility_id: 'KNFG', upload_id: 1, locator: 'p.1', body: SOURCE },
    { facility_id: 'KNYL', upload_id: 2, locator: 'p.1', body: 'Yuma only: this sentence is not for Pendleton.' }
  ];
  const own = chunksForFacility(chunks, 'KNFG');
  assert.equal(quoteFound('Ground Control coordinates runway crossings', own), true);
  assert.equal(quoteFound('Yuma only: this sentence', own), false);
  assert.equal(quoteFound('too short', own), false);
  assert.equal(verifyItem({
    citations: [{ upload_id: 1, locator: 'p.1', quote: 'Ground Control coordinates runway crossings' }]
  }, own), 'passed');
  assert.equal(verifyItem({
    citations: [{ upload_id: 2, locator: 'p.1', quote: 'Yuma only: this sentence is not for Pendleton.' }]
  }, own), 'failed');
});

test('the prompt contains only the chunks it was given', () => {
  const messages = buildMessages([{ upload_id: 1, locator: 'p.1', body: SOURCE }]);
  const user = messages[1].content;
  assert.equal(user.includes(SOURCE), true);
  assert.equal(user.includes('Yuma only'), false);
  assert.equal(messages[0].content.includes('answer key'), true);
  assert.equal(messages[0].content.includes('only the chunks'), true);
});

test('drafts stay drafts and answer keys are dropped', () => {
  const chunks = [{ facility_id: 'KNFG', upload_id: 4, locator: 'p.1', body: SOURCE }];
  const built = buildDrafts({
    facilityId: 'KNFG',
    prefix: 'NFG',
    jobId: 9,
    chunks: chunks,
    positionsByCode: { gnd: 3 },
    model: {
      positions: [{ code: 'gnd', name: 'Ground', area: 'Tower', citations: [] }],
      lessons: [{
        title: 'Crossings',
        position_codes: ['gnd'],
        citations: [{ quote: 'Ground Control coordinates runway crossings', locator: 'p.1' }]
      }],
      acads: [],
      quizlets: [],
      flashcards: [{
        quizlet_title: 'Set',
        prompt: 'Who coordinates the crossing?',
        answer: 'Ground Control',
        citations: [{ quote: SOURCE, locator: 'p.1' }]
      }, {
        prompt: 'Official exam',
        answer: 'Answer key: 1A 2C',
        citations: [{ quote: SOURCE }]
      }]
    }
  });
  assert.equal(built.dropped, 1);
  assert.equal(built.drafts.positions.length, 0);
  assert.equal(built.drafts.lessons[0].state, 'draft');
  assert.equal(built.drafts.lessons[0].verify_status, 'passed');
  assert.equal(built.drafts.lessons[0].public_id.startsWith('NFG DRAFT LESSON '), true);
  assert.equal(built.drafts.flashcards.length, 1);
  assert.equal(built.drafts.flashcards[0].state, 'draft');
  const all = built.drafts.lessons.concat(built.drafts.flashcards);
  assert.equal(all.some((row) => row.state === 'approved'), false);
});

test('text and a simple pdf yield the quoted line', () => {
  const text = new TextEncoder().encode(SOURCE);
  assert.equal(extractText(text, 'text/plain'), SOURCE);
  const pdf = `%PDF-1.1
1 0 obj<</Length 80>>stream
BT (${SOURCE}) Tj ET
endstream
endobj
%%EOF`;
  const found = extractText(new TextEncoder().encode(pdf), 'application/pdf');
  assert.equal(found.includes('Ground Control coordinates'), true);
  const chunks = chunkText(found);
  assert.equal(chunks.length >= 1, true);
  assert.equal(chunks[0].body.includes('Ground Control coordinates'), true);
});
