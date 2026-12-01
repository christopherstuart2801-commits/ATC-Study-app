#!/usr/bin/env node
/* Position notes: validation, days, corrupt storage, backup round-trip. No network. */
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const assert = require('assert/strict');

const site = path.join(__dirname, '..');
const recSrc = fs.readFileSync(path.join(site, 'offline', 'position-records.js'), 'utf8');
const backupSrc = fs.readFileSync(path.join(site, 'offline', 'backup.js'), 'utf8');
const html = fs.readFileSync(path.join(site, 'index.html'), 'utf8');
assert.equal(html, fs.readFileSync(path.join(site, '..', 'index.html'), 'utf8'), 'root/site mirror');
assert(html.includes('src="offline/position-records.js"'));
assert(!/certified by VECTOR/i.test(recSrc + html.slice(html.indexOf('function posRecHTML'), html.indexOf('function homeView') + 20)));

const sandbox = { globalThis: {}, module: { exports: {} }, console };
sandbox.globalThis = sandbox;
vm.createContext(sandbox);
vm.runInContext(recSrc, sandbox);
vm.runInContext(backupSrc, sandbox);
const R = sandbox.VATC_POSREC;
const B = sandbox.VATC_BACKUP;
const TODAY = '2020-12-01';

function mem() {
  const m = new Map();
  return {
    getItem(k) { return m.has(k) ? m.get(k) : null; },
    setItem(k, v) { m.set(k, String(v)); },
    removeItem(k) { m.delete(k); },
    key(i) { return [...m.keys()][i] || null; },
    get length() { return m.size; }
  };
}

let n = 0;
function ok(name, cond) {
  assert(cond, name);
  n++;
  console.log('PASS ' + name);
}

ok('Nov 1 to Nov 28 is 27 days', R.daysBetween('2020-11-01', '2020-11-28') === 27);
ok('same day is 0 days', R.daysBetween('2020-11-01', '2020-11-01') === 0);

const qual = R.validate({ status: 'qualified', started: '2020-11-01', qualified: '2020-11-28' }, TODAY);
ok('recorded qualified accepts ordered past dates', qual.ok && qual.days === 27 && qual.clean.status === 'qualified');

const early = R.validate({ status: 'qualified', started: '2020-11-28', qualified: '2020-11-01' }, TODAY);
ok('qualified date before start is rejected', !early.ok && /before the started date/.test(early.errors.join(' ')));

const futureQ = R.validate({ status: 'qualified', started: '2020-11-01', qualified: '2020-12-15' }, TODAY);
ok('future qualified date is rejected', !futureQ.ok && /cannot be in the future/.test(futureQ.errors.join(' ')));

const futureS = R.validate({ status: 'training', started: '2020-12-20', qualified: '' }, TODAY);
ok('future started date is rejected', !futureS.ok);

const training = R.validate({ status: 'training', started: '2020-11-01', qualified: '' }, TODAY);
ok('in training does not invent a qualified date', training.ok && training.clean.qualified === '' && training.days == null);

const stray = R.validate({ status: 'training', started: '2020-11-01', qualified: '2020-11-02' }, TODAY);
ok('qualified date without recorded status is rejected', !stray.ok);

const missing = R.validate({ status: 'qualified', started: '', qualified: '' }, TODAY);
ok('recorded qualified requires both dates', !missing.ok);

const cleared = R.validate({ status: 'none', started: '2020-11-01', qualified: '2020-11-28' }, TODAY);
ok('no record clears dates', cleared.ok && cleared.clean.started === '' && cleared.clean.qualified === '');

const store = R.emptyStore();
store.items['KNFG:cd'] = qual.clean;
const disk = mem();
ok('save writes the versioned key', R.save(disk, store).ok && disk.getItem(R.KEY).includes('KNFG:cd'));
ok('load returns the saved row', R.load(disk).items['KNFG:cd'].started === '2020-11-01');

disk.setItem = () => { throw new Error('denied'); };
const kept = { status: 'training', started: '2020-11-01', qualified: '' };
const denied = R.validate(kept, TODAY);
ok('denied storage does not report success', !R.save(disk, store).ok && denied.ok && denied.clean.started === '2020-11-01');

const badDisk = mem();
badDisk.setItem(R.KEY, '{');
ok('corrupt storage loads as empty', Object.keys(R.load(badDisk).items).length === 0);

const weird = mem();
weird.setItem(R.KEY, JSON.stringify({ v: 1, items: { 'KNFG:cd': { status: 'qualified', started: '2020-11-28', qualified: '2020-11-01' } } }));
ok('invalid stored row is hidden', !R.load(weird).items['KNFG:cd']);

ok('study percent is not a status input', !('percent' in qual.clean));
const sumT = R.summary({ status: 'training', started: '2020-11-01', qualified: '' });
ok('in training summary is only the status', sumT.headline === 'In training' && sumT.lines.length === 0 && sumT.note === '' && !/qualified/i.test(sumT.headline));
const sumQ = R.summary(qual.clean);
ok('qualified summary is only the status', sumQ.headline === 'Qualified' && sumQ.lines.length === 0 && sumQ.note === '');
const withHours = R.validate({ status: 'training', started: '2020-11-01', qualified: '', monthHours: '12.5' }, TODAY);
ok('monthly hours are kept on the record', withHours.ok && withHours.clean.monthHours === 12.5);
const badHours = R.validate({ status: 'training', started: '2020-11-01', qualified: '', monthHours: '-2' }, TODAY);
ok('negative monthly hours are rejected', !badHours.ok && /Monthly hours/.test(badHours.errors.join(' ')));
const panel = html.slice(html.indexOf('function posRecHTML'), html.indexOf('const PROF_SESS'));
ok('position entry drops the long notes and keeps the three fields', !/Official signoffs stay/.test(panel) && !/Dates cannot be in the future/.test(panel) && !/confirm in training records/.test(panel) && /Started date/.test(panel) && /Qualified date/.test(panel) && /Monthly hours/.test(panel));
ok('empty summary offers a record', R.summary(null).headline === 'No record' && R.summary(null).add === true);

const raw = {
  'vector_progress_ver': JSON.stringify('2026-10-21'),
  'vatc.fcStats': JSON.stringify({ card: { status: 'KNOWN' } }),
  [R.KEY]: JSON.stringify(store)
};
const built = B.build(raw, { appVersion: '0.8.37', exportedAt: '2020-12-01T00:00:00.000Z', progressVer: '2026-10-21' });
ok('backup build includes position records', built.ok && built.backup.keys[R.KEY].items['KNFG:cd'].qualified === '2020-11-28', built.errors && built.errors.join(';'));

const round = mem();
round.setItem('vatc.fcStats', JSON.stringify({ other: { status: 'NEW' } }));
const applied = B.apply(round, built.backup, { progressVer: '2026-10-21' });
ok('import restores position records and study stats', applied.ok && JSON.parse(round.getItem(R.KEY)).items['KNFG:cd'].started === '2020-11-01' && round.getItem('vatc.fcStats').includes('card'));

round.setItem(R.KEY, JSON.stringify(store));
const wiped = B.build({ 'vector_progress_ver': '2026-10-21', 'vatc.fcStats': round.getItem('vatc.fcStats') }, { progressVer: '2026-10-21' });
const again = B.apply(round, wiped.backup, { progressVer: '2026-10-21' });
ok('backup without the record removes it and keeps other keys', again.ok && round.getItem(R.KEY) == null && round.getItem('vatc.fcStats').includes('card'));

const poisoned = JSON.parse(JSON.stringify(built.backup));
poisoned.keys[R.KEY].items['KNFG:cd'].qualified = '2020-11-01';
poisoned.keys[R.KEY].items['KNFG:cd'].started = '2020-11-28';
const rejected = B.parse(JSON.stringify(poisoned));
ok('import rejects a qualified date before the start', !rejected.ok);

assert(!/fetch\(|XMLHttpRequest|supabase/i.test(recSrc), 'no network in position records');

function ymd(d, utc) {
  const p = (x) => (x < 10 ? '0' + x : String(x));
  if (utc) return d.getUTCFullYear() + '-' + p(d.getUTCMonth() + 1) + '-' + p(d.getUTCDate());
  return d.getFullYear() + '-' + p(d.getMonth() + 1) + '-' + p(d.getDate());
}
const pstEvening = new Date('2026-11-06T06:27:00.000Z');
ok('today() follows the runtime local calendar', R.today() === ymd(new Date()) && R.today(pstEvening) === ymd(pstEvening));
ok('PST evening is local Nov 5 while UTC is Nov 6', R.today(pstEvening, 'America/Los_Angeles') === '2026-11-05' && R.today(pstEvening, 'UTC') === '2026-11-06');
ok('Honolulu stays on the previous local date', R.today(new Date('2026-11-06T08:00:00.000Z'), 'Pacific/Honolulu') === '2026-11-05');
const tokyoMorning = new Date('2026-11-05T16:00:00.000Z');
ok('Tokyo morning is the next local date', R.today(tokyoMorning, 'Asia/Tokyo') === '2026-11-06' && R.today(tokyoMorning, 'UTC') === '2026-11-05');
ok('Kiritimati crosses ahead of UTC', R.today(new Date('2026-11-05T10:30:00.000Z'), 'Pacific/Kiritimati') === '2026-11-06');
ok('Los Angeles keeps the local date across the fall-back hour',
  R.today(new Date('2026-11-01T06:59:00.000Z'), 'America/Los_Angeles') === '2026-10-31' &&
  R.today(new Date('2026-11-01T07:01:00.000Z'), 'America/Los_Angeles') === '2026-11-01' &&
  R.today(new Date('2026-11-01T09:30:00.000Z'), 'America/Los_Angeles') === '2026-11-01');
ok('calendar days stay exact across the March short day', R.daysBetween('2026-03-07', '2026-03-09') === 2);

const nov5 = R.validate({ status: 'qualified', started: '2026-11-01', qualified: '2026-11-05' }, '2026-11-05');
ok('Nov 1 to Nov 5 is 4 days when today is Nov 5', nov5.ok && nov5.days === 4);
const nov6 = R.validate({ status: 'qualified', started: '2026-11-01', qualified: '2026-11-06' }, '2026-11-05');
ok('Nov 6 is future when local today is Nov 5', !nov6.ok && /cannot be in the future/.test(nov6.errors.join(' ')));
const nov28 = R.validate({ status: 'qualified', started: '2026-11-01', qualified: '2026-11-28' }, '2026-11-28');
ok('Nov 1 to Nov 28 is 27 days with today 2026-11-28', nov28.ok && nov28.days === 27);
const tokyoOk = R.validate({ status: 'qualified', started: '2026-11-01', qualified: '2026-11-06' }, R.today(tokyoMorning, 'Asia/Tokyo'));
ok('Tokyo local today is accepted', tokyoOk.ok && tokyoOk.days === 5);
const utcNo = R.validate({ status: 'qualified', started: '2026-11-01', qualified: '2026-11-06' }, R.today(tokyoMorning, 'UTC'));
ok('the same Tokyo date is still future on the UTC calendar', !utcNo.ok);

console.log(n + ' position-record checks passed');
