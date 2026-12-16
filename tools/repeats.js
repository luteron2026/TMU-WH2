#!/usr/bin/env node
/* Finds questions that repeat each other, so a practice build does not reuse the same facts, wordings and comparisons.

     node tools/repeats.js                 check questions.js
     node tools/repeats.js other.js        check another questions file (for example the World History 1 one)
     node tools/repeats.js --strict        exit with an error if anything is reported

   It reports (maps are left out):
     - identical questions (same options, or same wording and answer for a fill-in);
     - an answer choice or True / False clause that appears in more than MAX_TEXT questions;
     - a left term of a "left -- right" pair that is used in more than MAX_LEFT questions;
     - a wrong pair or wrong choice built the same way twice (same wrong right side, same two terms swapped);
     - a run of 7 words that appears in more than MAX_PHRASE questions;
     - a timeline fill-in on the same event used more than MAX_FILL times.
   A report is a prompt to rewrite or drop a question, not always a mistake. It never changes a file. */
const fs = require('fs'), path = require('path');
const args = process.argv.slice(2), strict = args.includes('--strict');
const file = args.filter(a => a.indexOf('--') !== 0)[0] || path.join(__dirname, '..', 'questions.js');
const MAX_TEXT = 2, MAX_LEFT = 3, MAX_PHRASE = 3, MAX_FILL = 2, RUN = 7;

const src = fs.readFileSync(file, 'utf8');
const DATA = new Function(src + '; return DATA;')();
const norm = t => String(t).toLowerCase().replace(/<[^>]*>/g, ' ').replace(/&amp;/g, '&')
  .replace(/[‘’ʼ]/g, "'").replace(/[“”]/g, '"').replace(/'s\b/g, '').replace(/[^a-z0-9&]+/g, ' ').trim();
const boiler = /^(all of the|none of the|there is no correct)/;

const qs = [];
DATA.forEach(s => (s.qs || []).forEach((q, i) => { if (!q.img) qs.push({ set: s.title, n: i + 1, q }); }));
const where = w => w.set + ' #' + w.n;
const out = [];
const bucket = (title, map, max, show) => {
  const rows = Object.entries(map).filter(([k, v]) => v.length > max).sort((a, b) => b[1].length - a[1].length);
  if (!rows.length) return;
  out.push('\n' + title + ' (' + rows.length + ')');
  rows.slice(0, 40).forEach(([k, v]) => out.push('  ' + v.length + 'x  ' + show(k) + '   [' + [...new Set(v.map(where))].slice(0, 4).join('; ') + (v.length > 4 ? '; …' : '') + ']'));
  if (rows.length > 40) out.push('  … and ' + (rows.length - 40) + ' more');
};
const add = (m, k, w) => { (m[k] = m[k] || []).push(w); };

const same = {}, text = {}, left = {}, wrongRight = {}, swaps = {}, phrase = {}, fills = {};
qs.forEach(w => {
  const q = w.q;
  if (q.t === 'fill') {
    add(fills, norm(q.q.replace(/_+/g, '')) , w);
    add(same, 'fill|' + norm(q.q) + '|' + (q.acc || []).join(','), w);
    return;
  }
  if (q.items) { add(same, 'match|' + q.items.map(norm).join('|'), w); return; }
  const opts = q.t === 'mc' && q.o ? q.o.filter(o => !boiler.test(norm(o))) : [];
  add(same, q.t + '|' + (q.t === 'mc' && q.o ? q.o.map(norm).sort().join('|') : norm(q.q)), w);
  const clauses = q.t === 'tf' ? q.q.split(/; moreover,|; in addition,|, while|, and | because /) : opts;
  clauses.forEach(c => add(text, norm(c), w));
  opts.forEach(o => { const p = o.split(' -- '); if (p.length > 1) add(left, norm(p[0]), w); });
  /* wrong pairs, from the note: A goes with "x", not "y" */
  if (q.t === 'mc' && q.why) {
    const re = /“([^”]+)” goes with “([^”]+)”, not “([^”]+)”/g; let m;
    while ((m = re.exec(q.why))) { add(wrongRight, norm(m[3]), w); add(swaps, [norm(m[2]), norm(m[3])].sort().join('  <->  '), w); }
  }
  const t = norm(q.t === 'mc' ? opts.join(' . ') : q.q).split(' '), seen = new Set();
  for (let i = 0; i + RUN <= t.length; i++) { const g = t.slice(i, i + RUN).join(' '); if (!seen.has(g) && !/ \. /.test(g)) { seen.add(g); add(phrase, g, w); } }
});
const dup = {}; Object.entries(same).forEach(([k, v]) => { if (v.length > 1 && !k.startsWith('fill|')) dup[k] = v; });
bucket('Identical questions', dup, 1, k => k.split('|').slice(1, 3).join(' | ').slice(0, 110));
bucket('Same timeline event asked in more than ' + MAX_FILL + ' fill-ins', fills, MAX_FILL, k => k.slice(0, 110));
bucket('Choice or clause used in more than ' + MAX_TEXT + ' questions', text, MAX_TEXT, k => k.slice(0, 110));
bucket('Pair left term used in more than ' + MAX_LEFT + ' questions', left, MAX_LEFT, k => k);
bucket('Same wrong right side used twice', wrongRight, 1, k => k.slice(0, 110));
bucket('Same two terms swapped twice', swaps, 1, k => k.slice(0, 120));
const ph = {}; Object.entries(phrase).forEach(([g, v]) => { if (v.length > MAX_PHRASE) ph[g] = v; });
/* keep only the longest runs: drop a run that sits inside another reported run with the same questions */
const keys = Object.keys(ph).sort((a, b) => ph[b].length - ph[a].length); const kept = [];
keys.forEach(g => { if (!kept.some(h => ph[h].length === ph[g].length && (h.includes(g.split(' ').slice(1).join(' ')) || h.includes(g.split(' ').slice(0, -1).join(' '))))) kept.push(g); });
const phKept = {}; kept.forEach(g => phKept[g] = ph[g]);
bucket('Phrase of ' + RUN + ' words in more than ' + MAX_PHRASE + ' questions', phKept, MAX_PHRASE, k => k);
console.log(qs.length + ' questions checked in ' + path.basename(file) + ' (maps left out).');
console.log(out.length ? out.join('\n') + '\n\nRewrite or drop repeats until each fact, pair, wording and swap is used the fewest times the coverage rule allows.' : 'No repeats found.');
if (strict && out.length) process.exit(1);
