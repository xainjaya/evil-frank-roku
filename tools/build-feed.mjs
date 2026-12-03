// Builds this Roku app's OWN schedule. Nothing here is shared with the website's schedule.
// It borrows only the tape lists (the public catalog at evilfrank.com/catalog) and the channel names,
// then runs every channel as a plain back-to-back shuffled playlist on its own clock.
//
// Tape lists come from config.json "sources" (the website's GitHub repo first, then evilfrank.com).
//   feed/channels.json   channel list (numbered here, not copied from the site)
//   feed/<k>.json        what airs on channel k for the next `hours` hours
//   feed/od/<k>.json     On Demand: the channel's most-watched tapes, same-name copies collapsed
//
// Run:  node tools/build-feed.mjs      (Node 18+).  SITE=http://localhost:8098 to test against a local copy.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CONF = JSON.parse(fs.readFileSync(path.join(ROOT, 'config.json'), 'utf8'));
const BASES = (process.env.SITE ? [process.env.SITE] : (CONF.sources || [CONF.site || 'https://evilfrank.com'])).map(x => x.replace(/\/$/, ''));
const HEAD = { 'user-agent': 'Mozilla/5.0 (compatible; evil-frank-roku-feed)', accept: 'application/json,*/*' };
const HOURS = CONF.hours || 36;
let SITE = null;                       // the first source that answers is used for everything
const get = async p => {
  for (let i = 0; i < 2; i++) for (const base of (SITE ? [SITE] : BASES)) {
    try { const r = await fetch(base + p, { headers: HEAD }); if (r.ok) { const j = await r.json(); SITE = base; return j; } console.log('  ' + base + p + ' -> HTTP ' + r.status); }
    catch (e) { console.log('  ' + base + p + ' -> ' + (e.cause && e.cause.code || e.message)); }
    await new Promise(r => setTimeout(r, 1000));
  }
  return null;
};

const lineup = await get('/lineup.json'); if (!lineup) { console.error('Could not read lineup.json from any source: ' + BASES.join(', ')); process.exit(1); }
const index = await get('/catalog/index.json'); if (!index || !index.pools) { console.error('The site has no catalog yet (' + SITE + '/catalog/index.json). Run its Build catalog workflow first.'); process.exit(1); }

const JUNK = new RegExp(lineup.junk, 'i');
const LIVEJUNK = lineup.liveJunk ? new RegExp(lineup.liveJunk, 'i') : null;
const BARE = /^\W*(?:\d{1,4}|(?:season|series|tape|volume|vol|part|disc|episode|ep|hp)\.? ?#?\d+|[a-z]{1,3} ?\d{0,2}|anime|romance|station breaks?|untitled|unknown|french|spanish|german|english)\W*$|brand new copy|\(\d{4}\)\s*vhs\b|^(?:youtube|vimeo)\s*:/i;
const TAGS = 'high quality|hq|hd|true hq|iso hq|60fps|remastered|restored|restoration|full episode|complete|full broadcast|vhs[- ]?rip|vhs rip|tv rip|tvrip|woc|dvd rip|upscaled|720p|1080p|incomplete|partial|poor quality|low quality|reupload|re-upload';
function prettyTitle(t) {
  let x = String(t || '').replace(/\.(mp4|mkv|avi|ogv|mpg|m4v)$/i, '').replace(/_/g, ' ');
  x = x.replace(/^(youtube|vimeo)\s*:\s*[\w-]{6,}\s*-\s*/i, '').replace(/^\[(vintage )?vhs\]\s*/i, '').replace(/^vhs (tape|recording)\s*[-:]\s*(\d{4}\s*-\s*)?/i, '').replace(/^tape\s*#?\d+\s*[-:]\s*/i, '');
  x = x.replace(new RegExp('\\s*[\\(\\[]\\s*(?:' + TAGS + ')(?:\\s*[,;&]\\s*(?:' + TAGS + '))*\\s*[\\)\\]]', 'gi'), '');
  x = x.replace(/\s+/g, ' ').replace(/[\s\-:,|]+$/, '').trim();
  if (x.length > 6 && !/[a-z]/.test(x) && /[A-Z]/.test(x)) x = x.toLowerCase().replace(/(^|[\s(\[\-:"'])([a-z])/g, (m, a, b) => a + b.toUpperCase());
  return x.length >= 3 ? x : String(t || '');
}
// titles never worth a card in On Demand
const ODJUNK = /^\W*(?:\d{1,4}|(?:season|series|tape|volume|vol|part|disc|episode|ep)\.? ?#?\d+|[a-z]{1,2} ?\d{0,2}|anime|romance|station break|untitled|unknown)\W*$|^[a-z0-9_-]{20,}$|youtube (?:collection|account)|\bplaylist\b|\bencodes?\b|cutscenes?/i;
const nm = c => { const n = c.name.replace(/^The /, ''); return /^evil\b/i.test(n) ? n : 'Evil ' + n; };
const dl = (id, name) => 'https://archive.org/download/' + encodeURIComponent(id) + '/' + name.split('/').map(encodeURIComponent).join('/');
// tiny seeded shuffle
const hash = s => { let h = 2166136261; for (const c of String(s)) { h ^= c.charCodeAt(0); h = Math.imul(h, 16777619); } return h >>> 0; };
const rng = seed => () => { seed = seed + 0x6D2B79F5 | 0; let t = Math.imul(seed ^ seed >>> 15, 1 | seed); t = t + Math.imul(t ^ t >>> 7, 61 | t) ^ t; return ((t ^ t >>> 14) >>> 0) / 4294967296; };
const shuffle = (a, seed) => { const r = rng(seed); for (let i = a.length - 1; i > 0; i--) { const j = r() * (i + 1) | 0; [a[i], a[j]] = [a[j], a[i]]; } return a; };

const EPOCH = Date.UTC(2026, 11, 1, 6, 0, 0) / 1000;           // Dec 1 2026, midnight in Edmonton
const SLOT = 300;                                              // programs start on 5-minute marks
const now = Math.floor(Date.now() / 1000), a = now - 3600, b = now + HOURS * 3600;

const wantTv = new Set(CONF.tv || []), wantMov = new Set(CONF.movies || []);
const chans = lineup.channels.filter(c => !c.od && index.pools[c.k] && (wantTv.has(c.k) || wantMov.has(c.k)));
const out = path.join(ROOT, 'feed'); fs.rmSync(out, { recursive: true, force: true }); fs.mkdirSync(path.join(out, 'od'), { recursive: true });

const list = []; let num = 0, programs = 0;
for (const c of chans) {
  const cat = await get('/catalog/' + encodeURIComponent(c.k) + '.json'); if (!cat || !cat.items) continue;
  const movie = wantMov.has(c.k), strict = LIVEJUNK && c.lj !== false && !movie;
  const MIN = (movie ? CONF.movieMinMinutes || 40 : CONF.minMinutes || 4) * 60, MAX = (movie ? CONF.movieMaxMinutes || 240 : CONF.maxMinutes || 180) * 60;
  const seen = new Set();
  const all = cat.items.filter(x => !JUNK.test(x[0] + ' ' + x[1])).map(x => ({ id: x[0], orig: x[1], title: prettyTitle(x[1]), file: x[2], len: +x[3] || 0, dl: x[4] || 0 }))
    .filter(x => { const u = x.id + '|' + x.file; if (seen.has(u)) return false; seen.add(u); return /\.(mp4|m4v|mkv)$/i.test(x.file || ''); });   // Roku plays these; .ogv/.webm/.avi/.mpg tapes would just fail
  const items = all.filter(x => x.len >= MIN && x.len <= MAX && (!strict || (!LIVEJUNK.test(x.id + ' ' + x.orig) && !BARE.test(String(x.orig).trim()))));
  if (items.length < 3) continue;
  // only the best: keep this channel's most-watched tapes, then put them in a stable order for the schedule
  items.sort((p, q) => q.dl - p.dl || (p.id < q.id ? -1 : 1));
  items.length = Math.min(items.length, movie ? CONF.bestMovies || 70 : CONF.best || 80);
  items.sort((p, q) => (p.id < q.id ? -1 : 1));
  const slots = items.map(it => Math.ceil((it.len + 45) / SLOT) * SLOT);
  const L = slots.reduce((s, x) => s + x, 0);
  // walk the cycles that overlap [a, b]; each cycle plays every tape once in its own shuffled order
  const e = []; let cyc = Math.floor((a - EPOCH) / L);
  for (; EPOCH + cyc * L < b; cyc++) {
    const order = shuffle(items.map((_, i) => i), hash(c.k + '|' + cyc)); let t = EPOCH + cyc * L;
    for (const i of order) {
      const end = t + slots[i];
      if (end > a && t < b) e.push([t, end, items[i].title, dl(items[i].id, items[i].file), 0, items[i].len]);
      t = end; if (t >= b) break;
    }
  }
  num++; programs += e.length;
  fs.writeFileSync(path.join(out, c.k + '.json'), JSON.stringify({ k: c.k, lo: a, hi: b, e }));
  // On Demand: a longer list than the live schedule: the most-watched tapes, same-name copies collapsed
  const nseen = new Set(), od = all.filter(x => x.len >= 120 && x.len <= 14400 && !ODJUNK.test(x.title)).sort((p, q) => q.dl - p.dl)
    .filter(x => { const n = x.title.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim(); if (nseen.has(n)) return false; nseen.add(n); return true; }).slice(0, CONF.onDemand || 250);
  fs.writeFileSync(path.join(out, 'od', c.k + '.json'), JSON.stringify({ k: c.k, e: od.map(x => [x.title, dl(x.id, x.file), x.len]) }));
  list.push({ n: num, k: c.k, name: nm(c), group: c.group, ok: true });
}
fs.writeFileSync(path.join(out, 'channels.json'), JSON.stringify({ built: now, lo: a, hi: b, channels: list }));
console.log('Roku feed: ' + list.length + ' channels, ' + programs + ' programs, next ' + HOURS + 'h, tapes from ' + SITE);
