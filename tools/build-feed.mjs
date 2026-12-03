// Builds the Roku schedule feed.
// sync: true (default) = runs the website's own schedule engine, so the Roku airs exactly what evilfrank.com airs (same channel numbers too).
// sync: false = a Roku-only schedule (streamlined playlists of each channel's best tapes; channels with a "rules" entry in config.json get hand-made rules, e.g. Nirvanna = episodes + movies only, in order).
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
import { fileURLToPath, pathToFileURL } from 'node:url';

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

// ---- sync mode: run the website's own schedule engine so the Roku shows exactly what the site shows ----
const SYNC = CONF.sync !== false;
const POOLCFG = {}; for (const c of lineup.channels) POOLCFG[c.k] = c; for (const p of lineup.pools || []) POOLCFG[p.k] = p;
let EF = null, E = null;
if (SYNC) {
  let txt = null;
  for (const base of [SITE, ...BASES]) { try { const r = await fetch(base + '/assets/engine.js', { headers: HEAD }); if (r.ok) { txt = await r.text(); break; } } catch {} }
  if (!txt) { console.error('Could not read assets/engine.js from the site, so sync mode cannot run. Set "sync": false in config.json for the Roku-only schedule.'); process.exit(1); }
  const ef = path.join(ROOT, 'tools', '.site-engine.mjs'); fs.writeFileSync(ef, txt);
  await import(pathToFileURL(ef).href); EF = globalThis.EFEngine; E = EF.create(lineup);
  console.log('Sync mode: using the website schedule engine');
}
const CAT = {}, PD = {};
const catOf = async k => k in CAT ? CAT[k] : (CAT[k] = index.pools[k] ? await get('/catalog/' + encodeURIComponent(k) + '.json') : null);
async function sitePool(k) {              // same filters as public/assets/app.js loadPool
  if (k in PD) return PD[k];
  const cat = await catOf(k); if (!cat || !cat.items) return PD[k] = null;
  const cfg = POOLCFG[k], strict = LIVEJUNK && !(cfg && cfg.lj === false);
  const raw = cat.items.filter(x => !JUNK.test(x[0] + ' ' + x[1])).map(x => ({ id: x[0], orig: x[1], title: prettyTitle(x[1]).replace(/\s*[-(]*\s*FULL MOVIE\s*\)?$/i, ""), file: x[2], len: x[3], dl: x[4] || 0 }));
  const items = strict ? raw.filter(x => !LIVEJUNK.test(x.id + ' ' + x.orig) && !BARE.test(String(x.orig).trim()) && x.len <= 10800 && x.len >= 240)
    : raw.filter(x => x.len <= 14400 && (x.len >= 240 || (cfg && cfg.lj === false && x.len >= 0)));
  return PD[k] = EF.prepPool(items, ((cfg && cfg.max) || 150) * 60);
}
const poolsFor = c => { const s = new Set([c.k]); for (const b of lineup.blocks.concat(lineup.events)) if ([].concat(b.ch).includes(c.k) && b.pool) s.add(b.pool); return [...s]; };
async function siteSchedule(c) {
  for (const k of poolsFor(c)) await sitePool(k);
  if (!PD[c.k] || !PD[c.k].items.length) return null;
  return E.programs(c, a * 1000, b * 1000, k => PD[k] || null).map(p => p.kind === 'show'
    ? [Math.round(p.start / 1000), Math.round(p.end / 1000), p.title, dl(p.id, p.file), p.off || 0, Math.round(p.len / 1000)]
    : [Math.round(p.start / 1000), Math.round(p.end / 1000), p.title || 'Station break', '', 0, 0]);
}

// ---- titles: a multi-video upload shares one title, so name each tape after its own file ----
function fileTitle(file, itemTitle) {
  let t = String(file || '').split('/').pop().replace(/\.(mp4|m4v|mkv)$/i, '').replace(/\.ia$/i, '');
  if (!/\s/.test(t) && /\./.test(t)) t = t.replace(/\./g, ' ');
  t = t.replace(/_/g, ' ').replace(/\[[^\]]*\]/g, ' ').replace(/\b(480p|720p|1080p|2160p|HDTV|WEBRip|WEB-DL|BluRay|x26[45]|AAC\d?[\d.]*|10bit|EAC3|FLEET|W4F|CAFFEiNE)\b.*$/i, ' ');
  t = t.replace(/\s+/g, ' ').trim();
  t = t.replace(/\s*\(+\s*$/, '').replace(/\s+FULL MOVIE$/i, '').trim();
  return t.length >= 3 ? prettyTitle(t) : prettyTitle(itemTitle);
}
const norm = t => String(t).toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
const rx = (s, f = 'i') => (s ? new RegExp(s, f) : null);
const ST = CONF.streamline || {}, RULES = CONF.rules || {};
const EXCL = rx(ST.exclude);
const BADTITLE = /^(disc|vts|vol(ume)?|tape|part|side|reel|untitled|video|vhs|dvd)[ _-]*\d*[ _-]*\d*$|^\d{4}-\d\d-\d\d|^\d+$/i;   // titles that say nothing

// Pick what a channel airs (own-schedule mode). A channel with a rule in config.json uses that; everything else is "streamlined".
function pick(c, all, movie) {
  const R = RULES[c.k];
  const hay = x => x.id + ' ' + x.file + ' ' + x.orig;
  let items;
  if (R) {
    const inc = rx(R.include), exc = rx(R.exclude);
    items = all.filter(x => x.len >= (R.minMinutes || 5) * 60 && x.len <= (R.maxMinutes || 240) * 60 && (!inc || inc.test(hay(x))) && !(exc && exc.test(hay(x))));
    if (R.episodes) {                     // the same episode is uploaded several times: keep one copy (clean file name, mp4, most views)
      const key = x => { let m = x.file.match(/S(\d{1,2})E(\d{1,3})/i); if (m) return 'S' + +m[1] + 'E' + +m[2]; m = x.file.match(/\bE(\d{2})\b/i); if (m) return 'W' + +m[1]; return null; };
      const score = x => (/\b(720p|1080p|HDTV|WEBRip)\b/i.test(x.file) ? 1 : 0) * 1e9 - x.dl + (/\.mp4$/i.test(x.file) ? 0 : 5e8);
      const best = new Map(), rest = [];
      for (const x of items) { const k = key(x); if (!k) { rest.push(x); continue; } const o = best.get(k); if (!o || score(x) < score(o)) best.set(k, x); }
      items = [...best.values(), ...rest];
    }
    if (R.ordered) {                      // web series first, then the TV show in order, then the movies
      const rank = x => { let m = x.file.match(/S(\d{1,2})E(\d{1,3})/i); if (m) return [1, +m[1], +m[2]]; m = x.file.match(/\bE(\d{2})\b/i); if (m) return [0, 0, +m[1]]; return [2, 0, 0]; };
      items.sort((p, q) => { const a1 = rank(p), b1 = rank(q); return a1[0] - b1[0] || a1[1] - b1[1] || a1[2] - b1[2] || (p.title < q.title ? -1 : 1); });
    }
    return { items, ordered: !!R.ordered };
  }
  const lo = (movie ? ST.movieMinMinutes || 60 : ST.minMinutes || 8) * 60, hi = (movie ? ST.movieMaxMinutes || 240 : ST.maxMinutes || 120) * 60;
  const strict = LIVEJUNK && c.lj !== false && !movie;
  items = all.filter(x => x.len >= lo && x.len <= hi && !(EXCL && EXCL.test(hay(x))) && !BADTITLE.test(x.title.trim()) && (!strict || (!LIVEJUNK.test(x.id + ' ' + x.orig) && !BARE.test(String(x.orig).trim()))));
  items.sort((p, q) => q.dl - p.dl || (p.id < q.id ? -1 : 1));
  const seenT = new Set(), perItem = {}, keep = [];
  for (const x of items) {                // same title once; no single upload supplies more than perItem tapes
    const n = norm(x.title); if (seenT.has(n)) continue;
    perItem[x.id] = (perItem[x.id] || 0) + 1; if (perItem[x.id] > (ST.perItem || 8)) continue;
    seenT.add(n); keep.push(x);
  }
  keep.length = Math.min(keep.length, movie ? CONF.bestMovies || 50 : CONF.best || 60);
  keep.sort((p, q) => (p.id + p.file < q.id + q.file ? -1 : 1));
  return { items: keep, ordered: false };
}

const list = []; let num = 0, programs = 0;
for (const c of chans) {
  const cat = await catOf(c.k); if (!cat || !cat.items) continue;
  const movie = wantMov.has(c.k);
  const per = {}; for (const x of cat.items) per[x[0]] = (per[x[0]] || 0) + 1;
  const seen = new Set();
  const all = cat.items.filter(x => !JUNK.test(x[0] + ' ' + x[1])).map(x => ({ id: x[0], orig: x[1], title: per[x[0]] > 1 ? fileTitle(x[2], x[1]) : prettyTitle(x[1]).replace(/\s*[-(]*\s*FULL MOVIE\s*\)?$/i, ""), file: x[2], len: +x[3] || 0, dl: x[4] || 0 }))
    .filter(x => { const u = x.id + '|' + x.file; if (seen.has(u)) return false; seen.add(u); return /\.(mp4|m4v|mkv)$/i.test(x.file || ''); });   // Roku plays these; .ogv/.webm/.avi/.mpg tapes would just fail
  let e = null, odSrc = all;
  if (SYNC) e = await siteSchedule(c);
  else {
    const { items, ordered } = pick(c, all, movie);
    if (RULES[c.k]) odSrc = items;
    if (items.length >= 3 || (ordered && items.length)) {
      const slots = items.map(it => Math.ceil((it.len + 45) / SLOT) * SLOT);
      const L = slots.reduce((s, x) => s + x, 0);
      e = []; let cyc = Math.floor((a - EPOCH) / L);
      for (; EPOCH + cyc * L < b; cyc++) {
        const order = ordered ? items.map((_, i) => i) : shuffle(items.map((_, i) => i), hash(c.k + '|' + cyc)); let t = EPOCH + cyc * L;
        for (const i of order) {
          const end = t + slots[i];
          if (end > a && t < b) e.push([t, end, items[i].title, dl(items[i].id, items[i].file), 0, items[i].len]);
          t = end; if (t >= b) break;
        }
      }
    }
  }
  if (!e || !e.length) continue;
  num++; programs += e.length;
  fs.writeFileSync(path.join(out, c.k + '.json'), JSON.stringify({ k: c.k, lo: a, hi: b, e }));
  // On Demand: a longer list than the live schedule: the most-watched tapes, same-name copies collapsed
  const nseen = new Set(), od = odSrc.filter(x => x.len >= 120 && x.len <= 14400 && !ODJUNK.test(x.title) && (RULES[c.k] || !(EXCL && EXCL.test(x.id + ' ' + x.file + ' ' + x.orig)))).sort((p, q) => q.dl - p.dl)
    .filter(x => { const n = norm(x.title); if (nseen.has(n)) return false; nseen.add(n); return true; }).slice(0, CONF.onDemand || 250);
  if (RULES[c.k] && RULES[c.k].ordered) od.sort((p, q) => odSrc.indexOf(p) - odSrc.indexOf(q));
  fs.writeFileSync(path.join(out, 'od', c.k + '.json'), JSON.stringify({ k: c.k, e: od.map(x => [x.title, dl(x.id, x.file), x.len]) }));
  list.push({ n: SYNC ? c.n : num, k: c.k, name: nm(c), group: c.group, ok: true });
}
fs.writeFileSync(path.join(out, 'channels.json'), JSON.stringify({ built: now, lo: a, hi: b, channels: list }));
console.log('Roku feed: ' + list.length + ' channels, ' + programs + ' programs, next ' + HOURS + 'h, tapes from ' + SITE);
