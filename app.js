/* Next Up: personal TV & film release tracker. Data from TMDB. */
(() => {
'use strict';
const API = 'https://api.themoviedb.org/3';
const IMG = 'https://image.tmdb.org/t/p/';
const REGION = 'GB';
const view = document.getElementById('view');
const ttl = document.getElementById('ttl');
const backBtn = document.getElementById('back');

/* ---------- storage ---------- */
const store = {
  get(k, d) { try { const v = localStorage.getItem('nu.' + k); return v == null ? d : JSON.parse(v); } catch { return d; } },
  set(k, v) { try { localStorage.setItem('nu.' + k, JSON.stringify(v)); } catch {} },
  del(k) { try { localStorage.removeItem('nu.' + k); } catch {} }
};
const getKey = () => store.get('key', '');
const favs = () => store.get('favs', []);
const isFav = (type, id) => favs().some(f => f.type === type && f.id === id);
function toggleFav(item) {
  let f = favs();
  if (f.some(x => x.type === item.type && x.id === item.id)) f = f.filter(x => !(x.type === item.type && x.id === item.id));
  else f.unshift({ type: item.type, id: item.id, title: item.title, poster: item.poster || null, year: item.year || '', added: Date.now() });
  store.set('favs', f);
  return isFav(item.type, item.id);
}
const watched = id => new Set(store.get('w.' + id, []));
function setWatched(id, set) { store.set('w.' + id, [...set]); }

/* ---------- helpers ---------- */
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const img = (path, size) => path ? (/^https?:/.test(path) ? path : IMG + size + path) : '';
const pDate = s => { if (!s) return null; const [y, m, d] = s.slice(0, 10).split('-').map(Number); return y ? new Date(y, (m || 1) - 1, d || 1) : null; };
const today = () => { const n = new Date(); return new Date(n.getFullYear(), n.getMonth(), n.getDate()); };
const daysTo = d => Math.round((d - today()) / 864e5);
const fmt = (d, opt) => d ? d.toLocaleDateString('en-GB', opt || { weekday: 'short', day: 'numeric', month: 'short', year: 'numeric' }) : '';
const fmtMY = d => d ? d.toLocaleDateString('en-GB', { month: 'long', year: 'numeric' }) : '';
function rel(d) {
  const n = daysTo(d);
  if (n === 0) return 'Today';
  if (n === 1) return 'Tomorrow';
  if (n === -1) return 'Yesterday';
  if (n > 1 && n < 7) return 'in ' + n + ' days';
  if (n >= 7 && n < 60) { const w = Math.round(n / 7); return 'in ' + w + (w === 1 ? ' week' : ' weeks'); }
  if (n >= 60) return 'in ' + Math.round(n / 30.4) + ' months';
  if (n < -1 && n > -30) return Math.abs(n) + ' days ago';
  return '';
}
const year = s => (s || '').slice(0, 4);
const heartSvg = '<svg viewBox="0 0 24 24"><path d="M12 20s-7.5-4.6-7.5-10A4.3 4.3 0 0112 7.4 4.3 4.3 0 0119.5 10c0 5.4-7.5 10-7.5 10z" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
const spinner = '<div class="spin" role="status" aria-label="Loading"></div>';

/* ---------- TMDB ---------- */
const mem = new Map();
async function tmdb(path, params = {}) {
  const key = getKey();
  const q = new URLSearchParams({ language: 'en-GB', ...params });
  const headers = { accept: 'application/json' };
  if (key.startsWith('eyJ')) headers.Authorization = 'Bearer ' + key; else q.set('api_key', key);
  const url = API + path + '?' + q;
  if (mem.has(url)) return mem.get(url);
  const p = fetch(url, { headers }).then(async r => {
    if (r.status === 401) throw new Error('KEY');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  });
  mem.set(url, p);
  p.catch(() => mem.delete(url));
  return p;
}
const getMovie = id => tmdb('/movie/' + id, { append_to_response: 'release_dates,credits,videos,watch/providers' });
const getTv = id => tmdb('/tv/' + id, { append_to_response: 'aggregate_credits,videos,watch/providers' });

/* ---------- Audiobooks: Apple Books (iTunes Search API, no key, JSONP) ---------- */
function jsonp(url) {
  if (mem.has(url)) return mem.get(url);
  const p = new Promise((res, rej) => {
    const cb = 'nu_cb_' + Math.random().toString(36).slice(2);
    const s = document.createElement('script');
    const done = () => { delete window[cb]; s.remove(); clearTimeout(t); };
    const t = setTimeout(() => { done(); rej(new Error('timeout')); }, 15000);
    window[cb] = d => { done(); res(d); };
    s.onerror = () => { done(); rej(new Error('net')); };
    s.src = url + (url.includes('?') ? '&' : '?') + 'callback=' + cb;
    document.head.appendChild(s);
  });
  mem.set(url, p); p.catch(() => mem.delete(url));
  return p;
}
const itunes = (path, params, cc = REGION) => jsonp('https://itunes.apple.com/' + path + '?' + new URLSearchParams({ country: cc.toLowerCase(), ...params }));
const art = (u, n) => u ? u.replace(/\/\d+x\d+(bb)?\.(jpg|png|webp)$/i, `/${n}x${n}bb.jpg`) : '';
const bookItem = r => ({ type: 'book', id: r.collectionId, title: r.collectionName, poster: art(r.artworkUrl100, 300), year: year(r.releaseDate), sub: r.artistName, date: pDate(r.releaseDate), raw: r });
/* Search the UK and US stores; a US-only book is still shown. */
async function searchBooks(term) {
  const q = { term, media: 'audiobook', entity: 'audiobook', limit: 50 };
  const [uk, us] = await Promise.all([itunes('search', q).catch(() => ({ results: [] })), itunes('search', q, 'US').catch(() => ({ results: [] }))]);
  const seen = new Set();
  const out = [];
  for (const r of [...(uk.results || []), ...(us.results || []).map(r => ({ ...r, usOnly: true }))]) {
    if (!r.collectionId || seen.has(r.collectionId)) continue;
    seen.add(r.collectionId);
    const it = bookItem(r);
    if (r.usOnly) it.sub = (it.sub ? it.sub + ' · ' : '') + 'US only';
    out.push(it);
  }
  return out;
}
/* Returns the UK listing (or US if not sold in the UK), with the other store's date attached. */
async function getBook(id) {
  const [uk, us] = await Promise.all([itunes('lookup', { id }).catch(() => ({ results: [] })), itunes('lookup', { id }, 'US').catch(() => ({ results: [] }))]);
  const a = (uk.results || [])[0], b = (us.results || [])[0];
  const r = a || b;
  if (!r) throw new Error('HTTP 404');
  return { ...r, ukDate: a ? pDate(a.releaseDate) : null, usDate: b ? pDate(b.releaseDate) : null, usUrl: b?.collectionViewUrl };
}
async function authorBooks(id) {
  let d = await itunes('lookup', { id, entity: 'audiobook', limit: 200 }).catch(() => ({ results: [] }));
  let artist = (d.results || []).find(r => r.wrapperType === 'artist');
  let books = (d.results || []).filter(r => r.collectionId && r.wrapperType !== 'artist');
  const name = artist?.artistName || store.get('an.' + id, '');
  if (books.length < 2 && name) {
    const s = await itunes('search', { term: name, media: 'audiobook', entity: 'audiobook', attribute: 'authorTerm', limit: 200 }).catch(() => ({ results: [] }));
    const more = (s.results || []).filter(r => r.collectionId && (r.artistId === +id || r.artistName === name));
    const seen = new Set(books.map(b => b.collectionId));
    books = books.concat(more.filter(b => !seen.has(b.collectionId)));
  }
  books.sort((a, b) => (pDate(b.releaseDate) || 0) - (pDate(a.releaseDate) || 0));
  return { name: name || books[0]?.artistName || 'Author', books };
}
function plain(html) {
  if (!html) return '';
  const h = String(html).replace(/<br\s*\/?>/gi, '\n').replace(/<\/p>/gi, '\n\n');
  return (new DOMParser().parseFromString(h, 'text/html').body.textContent || '').replace(/\n{3,}/g, '\n\n').trim();
}

/* ---------- Podcasts: Apple Podcasts (iTunes Search API) plus the show's own RSS feed ---------- */
const localDay = v => { const d = v ? new Date(v) : null; return d && !isNaN(d) ? new Date(d.getFullYear(), d.getMonth(), d.getDate()) : null; };
const dayGap = (a, b) => Math.round((b - a) / 864e5);
const plusDays = (d, n) => new Date(d.getFullYear(), d.getMonth(), d.getDate() + n);
const median = a => { const b = [...a].sort((x, y) => x - y), m = b.length >> 1; return b.length % 2 ? b[m] : (b[m - 1] + b[m]) / 2; };
const podItem = r => ({ type: 'podcast', id: r.collectionId, title: r.collectionName, poster: art(r.artworkUrl100, 300), year: r.primaryGenreName || 'Podcast', sub: r.artistName });
async function searchPodcasts(term) {
  const d = await itunes('search', { term, media: 'podcast', entity: 'podcast', limit: 40 });
  return (d.results || []).filter(r => r.collectionId).map(podItem);
}
async function getPodcast(id) {
  const d = await itunes('lookup', { id, media: 'podcast', entity: 'podcastEpisode', limit: 200 });
  const all = d.results || [];
  const show = all.find(r => r.kind === 'podcast' || r.wrapperType === 'track');
  if (!show) throw new Error('HTTP 404');
  const eps = all.filter(r => r.wrapperType === 'podcastEpisode' || r.kind === 'podcast-episode')
    .map(r => ({ title: r.trackName, d: localDay(r.releaseDate), mins: Math.round((r.trackTimeMillis || 0) / 6e4), text: r.description || r.shortDescription || '', url: r.trackViewUrl }))
    .filter(e => e.d).sort((a, b) => b.d - a.d);
  return { show, eps };
}
/* The feed has the synopsis and season numbers Apple's API leaves out. Some hosts block browsers from reading it, so null is normal. */
async function podFeed(url) {
  if (!url) return null;
  const ctl = new AbortController(), t = setTimeout(() => ctl.abort(), 20000);
  try {
    const res = await fetch(url.replace(/^http:/, 'https:'), { signal: ctl.signal });
    if (!res.ok) return null;
    const ch = new DOMParser().parseFromString(await res.text(), 'text/xml').querySelector('channel');
    if (!ch) return null;
    const kid = (el, name) => { const c = [...el.children].find(x => x.nodeName.toLowerCase() === name); return c ? c.textContent.trim() : ''; };
    const eps = [...ch.children].filter(x => x.nodeName === 'item').map(i => ({ title: kid(i, 'title'), d: localDay(kid(i, 'pubdate')), season: parseInt(kid(i, 'itunes:season'), 10) || 0, kind: kid(i, 'itunes:episodetype').toLowerCase() }))
      .filter(e => e.d).sort((a, b) => b.d - a.d);
    return { about: plain(kid(ch, 'description') || kid(ch, 'itunes:summary')), complete: /^yes$/i.test(kid(ch, 'itunes:complete')), eps };
  } catch { return null; } finally { clearTimeout(t); }
}
/* Number of seasons: from the feed, else from titles such as "S2 E4" when most episodes are named that way. */
function podSeasons(eps, feed) {
  const count = list => { const u = new Set(list.filter(n => n > 0)); const max = Math.max(0, ...u); return max < 100 ? max : u.size; };
  if (feed) { const n = count(feed.eps.map(e => e.season)); if (n) return n; }
  const nums = eps.map(e => { const m = String(e.title).match(/\bS(\d{1,2})\s*[:,.\-]?\s*E(?:p|pisode)?\.?\s*\d+/i) || String(e.title).match(/\b(?:season|series)\s+(\d{1,2})\b/i); return m ? +m[1] : 0; });
  return nums.filter(Boolean).length >= Math.max(2, eps.length / 2) ? count(nums) : 0;
}
const WD = ['Sundays', 'Mondays', 'Tuesdays', 'Wednesdays', 'Thursdays', 'Fridays', 'Saturdays'];
const listAnd = a => a.length > 1 ? a.slice(0, -1).join(', ') + ' and ' + a[a.length - 1] : a[0] || '';
/* Podcasts rarely publish future dates, so work out the usual pattern from recent releases. */
function podPattern(eps) {
  const t = today();
  const main = eps.filter(e => e.d <= t && !/\b(trailer|bonus|teaser)\b/i.test(e.title));
  const days = [...new Set(main.map(e => +e.d))].sort((a, b) => b - a).slice(0, 60).map(n => new Date(n));
  if (days.length < 4) return { kind: 'unknown' };
  const last = days[0], since = dayGap(last, t);
  const gaps = days.slice(0, 11).slice(0, -1).map((d, i) => dayGap(days[i + 1], d));
  const med = median(gaps);
  if (since > Math.max(21, med * 2.5)) return { kind: 'break', last };
  if (med <= 8) {
    const span = Math.min(8, Math.floor(dayGap(days[days.length - 1], last) / 7) + 1);
    const n = Array(7).fill(0);
    for (const d of days) if (dayGap(d, last) < span * 7) n[d.getDay()]++;
    const usual = [1, 2, 3, 4, 5, 6, 0].filter(w => n[w] / span >= 0.6);
    // Some daily shows take older episodes down after a few days, leaving a listing that looks weekly: trust the past week instead.
    const recent = days.filter(d => dayGap(d, last) < 7).length;
    if (recent >= 5 && usual.length < recent - 1) { const next = plusDays(last, 1); return { kind: 'est', next: next < t ? t : next, often: 'Most days', last }; }
    if (!usual.length) return { kind: 'irregular', last };
    let next = plusDays(last, 1);
    if (next < t) next = t;
    while (!usual.includes(next.getDay())) next = plusDays(next, 1);
    const often = usual.length === 7 ? 'Every day' : usual.length === 5 && !usual.includes(0) && !usual.includes(6) ? 'Every weekday' : usual.length === 1 ? 'Weekly, on ' + WD[usual[0]] : listAnd(usual.map(w => WD[w]));
    return { kind: 'est', next, often, last };
  }
  if (med > 45 || median(gaps.map(g => Math.abs(g - med))) > med * 0.3) return { kind: 'irregular', last };
  const often = med >= 12 && med <= 16 ? 'Every two weeks' : med >= 26 && med <= 33 ? 'Monthly' : `About every ${Math.round(med)} days`;
  const next = plusDays(last, Math.round(med));
  return next < t ? { kind: 'due', often, last } : { kind: 'est', next, often, last };
}
/* Rough guess for the next season, from how far apart past seasons started. */
function podNextSeason(feed) {
  if (!feed) return null;
  const start = new Map();
  for (const e of feed.eps) if (e.season > 0 && e.season < 100 && e.kind !== 'trailer' && e.kind !== 'bonus') if (!start.has(e.season) || e.d < start.get(e.season)) start.set(e.season, e.d);
  const s = [...start].sort((a, b) => a[0] - b[0]);
  if (s.length < 2) return null;
  const g = s.slice(-4), avg = dayGap(g[0][1], g[g.length - 1][1]) / (g.length - 1);
  if (avg < 30) return null;
  const guess = plusDays(g[g.length - 1][1], Math.round(avg));
  return { season: s[s.length - 1][0] + 1, months: Math.round(avg / 30.4), guess, late: guess < today() };
}
/* One summary shared by the podcast page and the Upcoming list. */
function podState(p, feed) {
  const eps = p.eps.length ? p.eps : feed?.eps || [];
  const latest = eps.find(e => e.d <= today()) || null;
  const known = store.get('pod.' + p.show.collectionId, {});
  const saved = !feed && known.sched ? [{ title: known.sched.title, d: new Date(known.sched.d) }] : [];
  const sched = [...eps, ...(feed?.eps || []), ...saved].filter(e => e.d > today()).sort((a, b) => a.d - b.d)[0];
  if (sched) return { kind: 'next', d: sched.d, latest, line: sched.title };
  if (feed ? feed.complete : known.complete) return { kind: 'ended', latest };
  const pat = podPattern(eps);
  return { ...pat, d: pat.next || null, latest };
}

/* ---------- Games: RAWG (free key) ---------- */
const getRawgKey = () => store.get('rawg', '');
const PLAT = '4,1,186'; // PC, Xbox One, Xbox Series X|S
const PLAT_NAME = { pc: 'PC', 'xbox-one': 'Xbox One', 'xbox-series-x': 'Xbox Series X|S', 'xbox360': 'Xbox 360' };
async function rawg(path, params = {}) {
  const url = 'https://api.rawg.io/api' + path + '?' + new URLSearchParams({ key: getRawgKey(), ...params });
  if (mem.has(url)) return mem.get(url);
  const p = fetch(url).then(async r => {
    if (r.status === 401 || r.status === 403) throw new Error('RAWGKEY');
    if (!r.ok) throw new Error('HTTP ' + r.status);
    return r.json();
  });
  mem.set(url, p); p.catch(() => mem.delete(url));
  return p;
}
const rimg = (u, w) => u ? u.replace('/media/', `/media/resize/${w}/-/`) : '';
const platsOf = g => (g.platforms || []).map(p => p.platform);
const myPlats = g => platsOf(g).filter(p => PLAT_NAME[p.slug]).map(p => PLAT_NAME[p.slug]);
const gameItem = g => ({ type: 'game', id: g.id, title: g.name, poster: rimg(g.background_image, 420), year: g.tba ? 'TBA' : year(g.released), sub: myPlats(g).join(', '), date: g.tba ? null : pDate(g.released) });
const ymd = d => d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0') + '-' + String(d.getDate()).padStart(2, '0');
async function searchGames(term) {
  const d = await rawg('/games', { search: term, platforms: PLAT, page_size: 30, search_precise: 'true' });
  return (d.results || []).map(gameItem);
}
async function upcomingGames() {
  const t = today(), e = new Date(t); e.setFullYear(e.getFullYear() + 1);
  const d = await rawg('/games', { dates: ymd(t) + ',' + ymd(e), platforms: PLAT, ordering: '-added', page_size: 30 });
  return (d.results || []).map(gameItem).sort((a, b) => (a.date || 9e15) - (b.date || 9e15));
}

/* ---------- Series: Audible catalogue (books), TMDB collections (films), RAWG game series ---------- */
const norm = s => String(s || '').toLowerCase().replace(/\(.*?\)|\[.*?\]/g, ' ').replace(/&/g, ' and ').replace(/[’']/g, '').replace(/^(the|a|an) /, '').replace(/[^a-z0-9]+/g, ' ').replace(/^(the|a|an) /, '').trim();
const mainTitle = s => String(s || '').replace(/\s*[\(\[].*?[\)\]]/g, '').split(/:| - /)[0].trim();
const sameTitle = (a, b) => { const x = norm(mainTitle(a)), y = norm(mainTitle(b)); return !!x && x === y; };
const sameAuthor = (a, b) => { const x = norm(a), y = norm(b); return !!x && !!y && (x.includes(y) || y.includes(x) || x.split(' ').pop() === y.split(' ').pop()); };
/* Book series come from Wikidata (free, works from a phone browser). */
function wikidata(query) {
  const url = 'https://query.wikidata.org/sparql?format=json&query=' + encodeURIComponent(query);
  if (mem.has(url)) return mem.get(url);
  const p = fetch(url, { headers: { accept: 'application/sparql-results+json' } }).then(r => { if (!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
  mem.set(url, p); p.catch(() => mem.delete(url));
  return p;
}
async function wikidataSeries(title, author, artistId) {
  const t = mainTitle(title).replace(/["\\]/g, '');
  if (!t) return null;
  const d = await wikidata(`SELECT ?b ?bLabel ?authorLabel ?series ?seriesLabel ?book ?bookLabel ?ord ?date WHERE {
    SERVICE wikibase:mwapi { bd:serviceParam wikibase:endpoint "www.wikidata.org"; wikibase:api "EntitySearch"; mwapi:search "${t}"; mwapi:language "en". ?b wikibase:apiOutputItem mwapi:item. }
    ?b wdt:P50 ?author; wdt:P179 ?series.
    ?book wdt:P179 ?series.
    OPTIONAL { ?book p:P179 ?st. ?st ps:P179 ?series; pq:P1545 ?ord. }
    OPTIONAL { ?book wdt:P577 ?date. }
    SERVICE wikibase:label { bd:serviceParam wikibase:language "en". }
  } LIMIT 400`);
  const rows = (d.results?.bindings || []).filter(r => sameTitle(r.bLabel?.value, title) && (!author || sameAuthor(r.authorLabel?.value, author)));
  if (!rows.length) return null;
  const isNum = o => /^\d+(\.\d+)?$/.test(o);
  // A book can sit in more than one series (e.g. a trilogy inside a saga): use the longest.
  const bySeries = new Map();
  for (const r of rows) {
    const k = r.series.value;
    if (!bySeries.has(k)) bySeries.set(k, { name: r.seriesLabel.value, items: new Map() });
    const it = bySeries.get(k).items;
    const id = r.book.value, ord = r.ord?.value || '', date = r.date?.value || '';
    const cur = it.get(id);
    if (!cur) it.set(id, { title: r.bookLabel.value, ord, date });
    else { if (!cur.ord && ord) cur.ord = ord; if (date && (!cur.date || date < cur.date)) cur.date = date; }
  }
  const pick = [...bySeries.values()].map(sr => {
    let items = [...sr.items.values()].filter(x => !/^Q\d+$/.test(x.title) && !(norm(x.title) === norm(sr.name) && !isNum(x.ord)));
    const numbered = items.filter(x => isNum(x.ord));
    // One entry per book number; anything without a number (novellas, extras) goes at the end by date.
    const seen = new Map();
    for (const x of numbered.sort((a, b) => (a.date || '9') < (b.date || '9') ? -1 : 1)) if (!seen.has(x.ord)) seen.set(x.ord, x);
    const main = [...seen.values()].sort((a, b) => parseFloat(a.ord) - parseFloat(b.ord));
    const extra = items.filter(x => !isNum(x.ord) && !main.some(m => norm(m.title) === norm(x.title))).sort((a, b) => (a.date || '9') < (b.date || '9') ? -1 : 1);
    return { name: sr.name.replace(/ series$/i, ''), books: main.length >= 2 ? [...main, ...extra.map(x => ({ ...x, ord: '' }))] : items.sort((a, b) => (a.date || '9') < (b.date || '9') ? -1 : 1).map(x => ({ ...x, ord: '' })), n: main.length };
  }).filter(x => x.books.length >= 2).sort((a, b) => b.n - a.n || b.books.length - a.books.length)[0];
  if (!pick) return null;
  // Match each book to its audiobook from the author's Apple Books list for covers, dates and links.
  const ab = artistId ? await authorBooks(artistId).catch(() => ({ books: [] })) : { books: [] };
  for (const b of pick.books) {
    const m = ab.books.filter(x => sameTitle(x.collectionName, b.title) && !/box set|books \d|omnibus|collection/i.test(x.collectionName))
      .sort((x, y) => (pDate(x.releaseDate) || 0) - (pDate(y.releaseDate) || 0))[0];
    b.pub = b.date ? pDate(b.date) : null;
    if (m) { b.id = m.collectionId; b.img = art(m.artworkUrl100, 200); b.adate = pDate(m.releaseDate); }
  }
  return pick;
}
/* Apple Books often names the series in brackets, e.g. "Chilling Reflections (Villains' Code)". */
const EDITION = /^(unabridged|abridged|original recording|dramati[sz]ed|unabridged selections|narración.*|.*edition)$/i;
function appleSeries(name) {
  let t = String(name || '').trim(), series = '', num = '';
  const drama = /dramati[sz]ed|narración|full[- ]cast/i.test(t);
  for (let i = 0; i < 3; i++) { const m = t.match(/\s*\(([^()]+)\)\s*$/); if (!m) break; if (EDITION.test(m[1].trim())) { t = t.slice(0, m.index); continue; } if (!series) { series = m[1].trim(); t = t.slice(0, m.index); } break; }
  t = t.replace(/\s*\[[^\]]*\]\s*/g, ' ').trim();
  let m = t.match(/^(.*?)\s*:\s*(.+?),?\s+(?:Book|Volume|Vol\.?|Part)\s+(\d+(?:\.\d+)?)$/i);
  if (m) { t = m[1]; series = series || m[2]; num = m[3]; }
  else if ((m = t.match(/^(.+?),?\s+(?:Book|Volume)\s+(\d+(?:\.\d+)?)\s*:\s*(.+)$/i))) { series = series || m[1]; num = m[2]; t = m[3]; }
  else if ((m = t.match(/^(.*?)\s*:\s*(.+?)\s+(\d+(?:\.\d+)?)$/)) && series && norm(m[2]) === norm(series)) { t = m[1]; num = m[3]; }
  series = series.replace(/\s+spin-?off$/i, '').trim();
  return { title: t.replace(/\s*:\s*$/, '').trim(), series, key: norm(series), num, drama };
}
async function appleBookSeries(title, artistId) {
  const me = appleSeries(title);
  if (!me.key || !artistId) return null;
  const ab = await authorBooks(artistId);
  const nums = new Map(), books = new Map();
  for (const r of ab.books) {
    const x = appleSeries(r.collectionName);
    if (x.key !== me.key) continue;
    const k = norm(x.title);
    if (x.num && !nums.has(k)) nums.set(k, x.num);
    if (x.drama) continue;
    const d = pDate(r.releaseDate), cur = books.get(k);
    if (!cur || (d && cur.adate && d < cur.adate)) books.set(k, { title: x.title, ord: '', id: r.collectionId, img: art(r.artworkUrl100, 200), adate: d, date: '', pub: null });
  }
  if (books.size < 2) return null;
  const list = [...books.values()];
  for (const b of list) b.ord = nums.get(norm(b.title)) || '';
  if (list.some(b => b.ord)) { // fill an obvious gap, e.g. book 1 listed without its number
    list.sort((a, b) => (a.adate || 9e15) - (b.adate || 9e15));
    const has = n => list.some(b => +b.ord === n);
    list.forEach((b, i) => {
      if (b.ord || /vignette|volume|collection|novella|short stor|anthology/i.test(b.title)) return;
      const nx = list[i + 1]?.ord, pv = list[i - 1]?.ord;
      if (nx && +nx > 1 && !has(+nx - 1)) b.ord = String(+nx - 1);
      else if (pv && !has(+pv + 1)) b.ord = String(+pv + 1);
    });
  }
  const allNum = list.every(b => b.ord);
  list.sort((a, b) => allNum ? parseFloat(a.ord) - parseFloat(b.ord) : (a.adate || 9e15) - (b.adate || 9e15));
  return { name: me.series, books: list, byDate: !allNum };
}
async function bookSeries(title, author, artistId) {
  const w = await wikidataSeries(title, author, artistId).catch(() => null);
  if (w) return w;
  return appleBookSeries(title, artistId).catch(() => null);
}
function bookSeriesHtml(s, curTitle) {
  const t = today();
  const short = d => fmt(d, { day: 'numeric', month: 'short', year: 'numeric' });
  const rows = s.books.map(b => {
    const cur = sameTitle(b.title, curTitle);
    let when;
    if (b.adate && b.adate > t) when = `<div class="d when">Audiobook out ${esc(short(b.adate))} · ${esc(rel(b.adate))}</div>`;
    else if (b.adate) when = `<div class="s">Audiobook ${esc(short(b.adate))}</div>`;
    else if (b.pub && b.pub > t) when = `<div class="d when">Book out ${esc(short(b.pub))}</div><div class="s">No audiobook listed yet</div>`;
    else if (b.pub) when = `<div class="s">Published ${esc(year(b.date))} · no audiobook found</div>`;
    else when = '<div class="d nodate">Not out yet · no date announced</div>';
    const go = cur ? '' : b.id ? ` data-go="#/book/${b.id}"` : ` data-find='${esc(JSON.stringify(b.title))}'`;
    return `<div class="row ser${cur ? ' cur' : ''}"${go}>
      ${b.img ? `<img class="po" loading="lazy" alt="" src="${esc(b.img)}">` : '<div class="po"></div>'}
      <div class="tx"><div class="num">${[b.ord ? 'Book ' + esc(b.ord) : s.byDate ? '' : 'Extra', cur ? '<b>This book</b>' : ''].filter(Boolean).join(' · ')}</div><div class="t">${esc(b.title)}</div>${when}</div></div>`;
  });
  const n = s.books.length, show = 12;
  const curIdx = Math.max(0, s.books.findIndex(b => sameTitle(b.title, curTitle)));
  const start = n > show ? Math.max(0, Math.min(curIdx - 2, n - show)) : 0;
  const hidden = n > show;
  return `<h2>${esc(s.name)}${/saga|series|trilogy|cycle|chronicles|sequence|quartet|duology/i.test(s.name) ? '' : ' series'} <small>${n} books</small></h2><div id="serlist">${rows.map((r, i) => hidden && (i < start || i >= start + show) ? r.replace('class="row ser', 'hidden class="row ser') : r).join('')}</div>
    ${hidden ? `<button class="more" id="serall">Show all ${n} books in order</button>` : ''}<p class="note">${s.byDate ? 'Shown in order of release. Series from Apple Books.' : 'Series order from Wikidata; audiobook dates from Apple Books.'}</p>`;
}
function wireSeries() {
  const b = document.getElementById('serall');
  if (b) b.addEventListener('click', () => { document.querySelectorAll('#serlist [hidden]').forEach(x => x.hidden = false); b.remove(); });
}
/* Fill a placeholder once the slower series lookup comes back, if the person is still on that page. */
function fillLater(promise, html, wire) {
  const h = location.hash;
  promise.then(v => {
    const el = document.getElementById('series');
    if (!el || location.hash !== h) return;
    el.innerHTML = v ? html(v) : '';
    if (v && wire) wire();
  }).catch(() => { const el = document.getElementById('series'); if (el && location.hash === h) el.innerHTML = ''; });
}
const seriesSlot = '<div id="series"><h2>Series</h2><div class="spin sm" role="status" aria-label="Loading series"></div></div>';
function filmSeriesHtml(c, curId) {
  const parts = (c.parts || []).slice().sort((a, b) => (pDate(a.release_date) || 9e15) - (pDate(b.release_date) || 9e15));
  const t = today();
  return `<h2>${esc(c.name)} <small>${parts.length} films</small></h2><div class="scr">${parts.map((p, i) => {
    const d = pDate(p.release_date);
    const sub = (i + 1) + ' · ' + (d ? (d > t ? 'Out ' + fmt(d, { day: 'numeric', month: 'short', year: 'numeric' }) : year(p.release_date)) : 'Date TBA');
    return p.id === curId ? posterCard({ type: 'movie', id: p.id, title: p.title, poster: p.poster_path, sub: sub + ' · This film' }).replace('class="pcard"', 'class="pcard cur"') : posterCard({ type: 'movie', id: p.id, title: p.title, poster: p.poster_path, sub });
  }).join('')}</div>`;
}
async function gameSeries(g) {
  const d = await rawg('/games/' + g.id + '/game-series', { page_size: 40 });
  const list = [{ id: g.id, name: g.name, released: g.released, tba: g.tba, background_image: g.background_image }, ...(d.results || []).filter(x => x.id !== g.id)];
  if (list.length < 2) return null;
  return list.sort((a, b) => ((a.tba || !a.released) ? 9e15 : pDate(a.released)) - ((b.tba || !b.released) ? 9e15 : pDate(b.released)));
}
function gameSeriesHtml(list, curId) {
  const t = today();
  return `<h2>In the same series <small>${list.length} games</small></h2><div class="scr">${list.map(x => {
    const d = x.tba ? null : pDate(x.released);
    const sub = d ? (d > t ? 'Out ' + fmt(d, { day: 'numeric', month: 'short', year: 'numeric' }) : year(x.released)) : 'Date TBA';
    const c = posterCard({ type: 'game', id: x.id, title: x.name, poster: rimg(x.background_image, 420), sub: x.id === curId ? sub + ' · This game' : sub });
    return x.id === curId ? c.replace('class="pcard"', 'class="pcard cur wide"') : c.replace('class="pcard"', 'class="pcard wide"');
  }).join('')}</div>`;
}

/* ---------- date logic ---------- */
const RTYPE = { 1: 'Premiere', 2: 'Limited cinema release', 3: 'In cinemas', 4: 'Digital release', 5: 'DVD & Blu-ray', 6: 'On TV' };
const CC = { GB: 'UK', US: 'US' };
function tvCountry(tv) {
  const c = tv.origin_country?.[0] || tv.networks?.[0]?.origin_country;
  if (!c) return '';
  if (CC[c]) return CC[c];
  try { return new Intl.DisplayNames(['en-GB'], { type: 'region' }).of(c); } catch { return c; }
}
function filmDates(m, cc = REGION) {
  const r = (m.release_dates?.results || []).find(x => x.iso_3166_1 === cc);
  const list = (r?.release_dates || []).map(x => ({ type: x.type, d: pDate(x.release_date), note: x.note })).filter(x => x.d).sort((a, b) => a.d - b.d);
  const cinema = list.find(x => x.type === 3) || list.find(x => x.type === 2);
  const digital = list.find(x => x.type === 4);
  return { list, cinema, digital, has: !!r && list.length > 0, primary: pDate(m.release_date) };
}
/* Next date in one country: next upcoming release, else the main past one. */
function regionNext(m, cc) {
  const f = filmDates(m, cc);
  if (!f.has) return null;
  const t = today();
  const up = f.list.filter(r => r.d >= t && r.type !== 1);
  if (up.length) return { d: up[0].d, label: RTYPE[up[0].type] || 'Release', future: true, cc };
  const main = f.cinema || f.digital || f.list.find(r => r.type !== 1) || f.list[0];
  return { d: main.d, label: RTYPE[main.type] || 'Released', future: false, cc };
}
/* Best single date for lists: UK first, then US, then TMDB's main date. */
function filmNext(m) {
  const uk = regionNext(m, 'GB'), us = regionNext(m, 'US');
  const t = today();
  let n = uk || us;
  if (!n && m.release_date) { const d = pDate(m.release_date); n = { d, label: d >= t ? 'Release' : 'Released', future: d >= t, cc: '' }; }
  if (!n) return null;
  n.uk = uk; n.us = us;
  return n;
}
function seasonGap(tv) {
  const prem = (tv.seasons || []).filter(s => s.season_number > 0 && s.air_date).map(s => pDate(s.air_date)).sort((a, b) => a - b);
  if (prem.length < 2) return null;
  const gaps = [];
  for (let i = 1; i < prem.length; i++) gaps.push((prem[i] - prem[i - 1]) / 864e5);
  const last3 = gaps.slice(-3);
  const avg = last3.reduce((a, b) => a + b, 0) / last3.length;
  return { avgDays: avg, lastPremiere: prem[prem.length - 1] };
}
/* Summarise a show's state for the key card and the upcoming list. */
function tvState(tv) {
  const next = tv.next_episode_to_air;
  const last = tv.last_episode_to_air;
  const st = tv.status;
  const lastSeason = last?.season_number || (tv.seasons || []).filter(s => s.season_number > 0).length;
  if (next && next.air_date) {
    const d = pDate(next.air_date);
    const prem = next.episode_number === 1;
    return { kind: 'next', d, ep: next, prem, colour: 'gold',
      label: prem ? 'New season starts' : 'Next episode',
      line: `S${next.season_number} E${next.episode_number}${next.name && !/^Episode \d+$/.test(next.name) ? ' · ' + next.name : ''}` };
  }
  if (st === 'Ended') return { kind: 'ended', colour: 'grey', label: 'Status', big: 'Ended', line: last ? `Final episode aired ${fmt(pDate(last.air_date))}` : '' };
  if (st === 'Canceled') return { kind: 'cancelled', colour: 'red', label: 'Status', big: 'Cancelled', line: last ? `Last episode aired ${fmt(pDate(last.air_date))}` : '' };
  if (st === 'In Production' || st === 'Planned' || st === 'Pilot') {
    const g = seasonGap(tv);
    return { kind: 'renewed', colour: 'green', label: 'Renewal', big: tv.number_of_episodes ? `Season ${lastSeason + 1} in production` : 'In production', line: 'No air date announced yet.', est: estimate(tv, g, lastSeason) };
  }
  // Returning Series without a next episode date
  const g = seasonGap(tv);
  const midSeason = last && (tv.seasons || []).some(s => s.season_number === last.season_number && s.episode_count > last.episode_number);
  if (midSeason) return { kind: 'midseason', colour: 'blue', label: 'Next episode', big: 'Date not confirmed', line: `Season ${last.season_number} is still airing; the next episode date hasn't been announced.` };
  return { kind: 'returning', colour: 'blue', label: 'Renewal', big: tv.in_production ? `Season ${lastSeason + 1} confirmed` : 'Not cancelled · awaiting news',
    line: tv.in_production ? 'No air date announced yet.' : `Season ${lastSeason} has finished. The show is listed as returning, but season ${lastSeason + 1} has no date yet.`,
    est: estimate(tv, g, lastSeason) };
}
function estimate(tv, g, lastSeason) {
  if (!g) return null;
  const months = Math.round(g.avgDays / 30.4);
  let guess = new Date(g.lastPremiere.getTime() + g.avgDays * 864e5);
  const late = guess < today();
  return { months, guess, late, season: lastSeason + 1 };
}
/* One sortable date per favourite for the Upcoming list. */
async function favInfo(f) {
  const cacheKey = 'c.' + f.type + '.' + f.id;
  const c = store.get(cacheKey, null);
  if (c && Date.now() - c.t < 6 * 3600e3) return { ...c.v, d: c.v.d ? new Date(c.v.d) : null, est: c.v.est ? new Date(c.v.est) : null };
  let v;
  if (f.type === 'movie') {
    const m = await getMovie(f.id);
    const n = filmNext(m);
    let line = n ? n.label + (n.cc ? ' (' + CC[n.cc] + ')' : '') : 'No date yet';
    if (n && n.uk && n.us && n.us.future && +n.us.d !== +n.uk.d) line += ' · US ' + fmt(n.us.d, { day: 'numeric', month: 'short', year: 'numeric' });
    else if (n && !n.uk && n.us) line += ' · no UK date yet';
    v = { d: n?.future ? n.d : null, line, out: n && !n.future, title: m.title, poster: m.poster_path };
  } else if (f.type === 'book') {
    const r = await getBook(f.id);
    const d = r.ukDate || r.usDate, fut = d && d >= today();
    let line = (fut ? 'Audiobook out' : 'Audiobook') + (r.ukDate ? '' : ' (US)') + ' · ' + r.artistName;
    if (r.ukDate && r.usDate && +r.ukDate !== +r.usDate && r.usDate >= today()) line += ' · US ' + fmt(r.usDate, { day: 'numeric', month: 'short', year: 'numeric' });
    v = { d: fut ? d : null, line, out: !fut, title: r.collectionName, poster: art(r.artworkUrl100, 300) };
  } else if (f.type === 'podcast') {
    const p = await getPodcast(f.id), s = podState(p, null);
    const lt = s.latest ? 'Latest: ' + s.latest.title + ' (' + fmt(s.latest.d, { day: 'numeric', month: 'short' }) + ')' : 'No episodes listed';
    const line = s.kind === 'next' ? 'Next episode: ' + s.line : s.kind === 'est' ? 'Estimate · ' + s.often : s.kind === 'due' ? 'New episode due any day (estimate)' : s.kind === 'ended' ? 'Finished' : s.kind === 'break' ? 'No recent episodes · next date not announced' : 'No fixed release day';
    v = { d: s.d, line, line2: lt, guess: s.kind === 'est', kind: s.kind === 'ended' ? 'ended' : 'tba', title: p.show.collectionName, poster: art(p.show.artworkUrl100, 300) };
  } else if (f.type === 'author') {
    const a = await authorBooks(f.id);
    const t = today();
    const up = a.books.filter(b => pDate(b.releaseDate) >= t).sort((x, y) => pDate(x.releaseDate) - pDate(y.releaseDate));
    const latest = a.books[0];
    v = up.length ? { d: pDate(up[0].releaseDate), line: 'New audiobook: ' + up[0].collectionName, title: a.name }
      : { d: null, out: true, line: latest ? 'Latest: ' + latest.collectionName + ' (' + fmt(pDate(latest.releaseDate), { month: 'short', year: 'numeric' }) + ')' : 'No audiobooks found', title: a.name };
  } else if (f.type === 'game') {
    if (!getRawgKey()) throw new Error('RAWGKEY');
    const g = await rawg('/games/' + f.id);
    const d = g.tba ? null : pDate(g.released), fut = d && d >= today();
    v = { d: fut ? d : null, kind: g.tba || !d ? 'tba' : '', out: d && !fut, line: (g.tba || !d ? 'Date to be announced' : fut ? 'Game out' : 'Released ' + fmt(d)) + (myPlats(g).length ? ' · ' + myPlats(g).join(', ') : ''), title: g.name, poster: rimg(g.background_image, 420) };
  } else {
    const tv = await getTv(f.id);
    const s = tvState(tv);
    v = { d: s.d || null, line: s.kind === 'next' ? s.label + ' · ' + s.line : s.big, kind: s.kind, est: s.est && !s.est.late ? s.est.guess : null, title: tv.name, poster: tv.poster_path };
  }
  store.set(cacheKey, { t: Date.now(), v: { ...v, d: v.d ? v.d.getTime() : null, est: v.est ? v.est.getTime() : null } });
  return v;
}

/* ---------- calendar reminder (.ics) ---------- */
const p2 = n => String(n).padStart(2, '0');
const dstr = d => d.getFullYear() + p2(d.getMonth() + 1) + p2(d.getDate());
function icsText(title, d, desc) {
  const ds = dstr(d), de = dstr(new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1));
  const clean = s => String(s).replace(/[\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//NextUp//EN', 'METHOD:PUBLISH', 'BEGIN:VEVENT',
    'UID:' + ds + '-' + Math.random().toString(36).slice(2) + '@nextup', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z',
    'DTSTART;VALUE=DATE:' + ds, 'DTEND;VALUE=DATE:' + de, 'SUMMARY:' + clean(title), 'DESCRIPTION:' + clean(desc || ''),
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + clean(title), 'TRIGGER:PT9H', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
}
function googleCal(title, d, desc) {
  const de = new Date(d.getFullYear(), d.getMonth(), d.getDate() + 1);
  return 'https://calendar.google.com/calendar/render?' + new URLSearchParams({ action: 'TEMPLATE', text: title, dates: dstr(d) + '/' + dstr(de), details: (desc || '') + ' (from Next Up)' });
}
const bell = '<svg viewBox="0 0 24 24"><path d="M12 3a6 6 0 00-6 6v4l-2 3h16l-2-3V9a6 6 0 00-6-6zM10 19a2 2 0 004 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>';
const calBtn = (title, d, desc) => `<button class="btn" data-cal='${esc(JSON.stringify({ title, d: dstr(d), desc }))}'>${bell}Remind me</button>`;
function calSheet(btn) {
  const old = document.getElementById('calsheet');
  if (old) { old.remove(); return; }
  const c = JSON.parse(btn.dataset.cal);
  const d = new Date(+c.d.slice(0, 4), +c.d.slice(4, 6) - 1, +c.d.slice(6, 8));
  const el = document.createElement('div');
  el.id = 'calsheet'; el.className = 'card';
  el.innerHTML = `<p><b>Add a reminder for ${esc(fmt(d))}</b></p><p class="small">The event is all day, with an alert at 9am.</p>
    <div class="acts" style="padding:0"><a class="btn pri" target="_blank" rel="noopener" href="${esc(googleCal(c.title, d, c.desc))}">Google Calendar</a><button class="btn" id="calios">iPhone Calendar</button></div>
    <p class="small" style="margin-top:12px">If iPhone shows “Save to Files” instead: save it, open the Files app, tap the file, then tap “Add to Calendar”.</p>`;
  btn.closest('.acts').after(el);
  el.querySelector('#calios').addEventListener('click', () => {
    const url = URL.createObjectURL(new Blob([icsText(c.title, d, c.desc)], { type: 'text/calendar' }));
    location.href = url;
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  });
}

/* ---------- rendering pieces ---------- */
const BADGE = { tv: ['tv', 'TV'], movie: ['film', 'FILM'], book: ['book', 'AUDIOBOOK'], author: ['book', 'AUTHOR'], game: ['game', 'GAME'], podcast: ['pod', 'PODCAST'] };
function rowHtml(it, extra) {
  const fav = isFav(it.type, it.id);
  return `<div class="row${it.type === 'podcast' ? ' sq' : ''}" data-go="#/${it.type}/${it.id}">
    ${it.poster ? `<img class="po" loading="lazy" alt="" src="${img(it.poster, 'w154')}">` : '<div class="po"></div>'}
    <div class="tx"><div class="t">${esc(it.title)}</div>
      <div class="s"><span class="badge ${BADGE[it.type][0]}">${BADGE[it.type][1]}</span>${esc(it.year || 'Year unknown')}${it.sub ? ' · ' + esc(it.sub) : ''}</div>
      ${extra || ''}</div>
    <button class="heart${fav ? ' on' : ''}" aria-label="${fav ? 'Remove from' : 'Add to'} favourites" data-fav='${esc(JSON.stringify({ type: it.type, id: it.id, title: it.title, poster: it.poster, year: it.year }))}'>${heartSvg}</button>
  </div>`;
}
function fromResult(r) {
  const type = r.media_type || (r.title ? 'movie' : 'tv');
  return { type, id: r.id, title: r.title || r.name, poster: r.poster_path, year: year(r.release_date || r.first_air_date),
    sub: r.overview ? '' : '' };
}
function needKey() {
  if (getKey()) return false;
  location.hash = '#/settings';
  return true;
}
function showErr(e) {
  if (e && e.message === 'KEY') view.innerHTML = `<div class="empty"><b>Your TMDB key isn't working</b>Check it in <a href="#/settings" style="color:var(--acc)">Settings</a>.</div>`;
  else view.innerHTML = `<div class="empty"><b>Couldn't load that</b>Check your internet connection and try again.<br><br><button class="btn" onclick="location.reload()">Try again</button></div>`;
}

/* ---------- views ---------- */
const SEGS = { all: 'All', movie: 'Films', tv: 'TV shows', book: 'Audiobooks', podcast: 'Podcasts', game: 'Games' };
const rawgNote = '<p class="note">Game data from <a href="https://rawg.io" target="_blank" rel="noopener" style="text-decoration:underline">RAWG</a>.</p>';
let searchState = { q: '', filter: 'all', results: null };
async function searchAll(term) {
  const tasks = [
    Promise.all([tmdb('/search/multi', { query: term, include_adult: 'false', region: REGION }),
      tmdb('/search/multi', { query: term, include_adult: 'false', region: REGION, page: 2 }).catch(() => ({ results: [] }))])
      .then(([a, b]) => [...a.results, ...(a.total_pages > 1 ? b.results : [])].filter(r => r.media_type === 'movie' || r.media_type === 'tv').map(fromResult)),
    searchBooks(term).catch(() => []),
    searchPodcasts(term).catch(() => []),
    getRawgKey() ? searchGames(term).catch(e => { if (e.message === 'RAWGKEY') return [{ type: 'gamekeyerr' }]; return []; }) : Promise.resolve([])
  ];
  const [screen, books, pods, games] = await Promise.all(tasks);
  return [...screen, ...books, ...pods, ...games];
}
async function vSearch() {
  if (needKey()) return;
  setTitle('Search', 'search');
  view.innerHTML = `<form class="searchbar" id="sf" role="search"><input id="q" type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" placeholder="Films, TV, audiobooks, podcasts, games" value="${esc(searchState.q)}"></form>
    <div class="seg" id="seg">${Object.keys(SEGS).map(f => `<button data-f="${f}" class="${searchState.filter === f ? 'on' : ''}">${SEGS[f]}</button>`).join('')}</div>
    <div id="res"></div>`;
  const q = document.getElementById('q');
  const res = document.getElementById('res');
  let timer, seq = 0;
  const noGames = `<div class="card"><p><b>Games need one more free key</b></p><p class="small">Game dates come from RAWG, a free games database. Add your RAWG key in Settings to search games.</p><a class="btn" href="#/settings">Open Settings</a></div>`;
  const badGames = `<div class="card"><p class="err" style="margin:0">Your RAWG key isn't working. Check it in <a href="#/settings" style="color:var(--acc)">Settings</a>.</p></div>`;
  const draw = () => {
    if (!searchState.q) return;
    const all = searchState.results || [];
    const keyErr = all.some(r => r.type === 'gamekeyerr');
    const list = all.filter(r => r.type !== 'gamekeyerr');
    const f = searchState.filter;
    if (f === 'all') {
      const screen = list.filter(r => r.type === 'movie' || r.type === 'tv'), books = list.filter(r => r.type === 'book'), pods = list.filter(r => r.type === 'podcast'), games = list.filter(r => r.type === 'game');
      const grp = (lab, arr, key) => { const n = key ? 5 : arr.length; return arr.length ? `<h2>${lab} <small>${arr.length}</small></h2>` + arr.slice(0, n).map(it => rowHtml(it)).join('') + (arr.length > n ? `<button class="more" data-seemore="${key}">See all ${arr.length} ${lab.toLowerCase()}</button>` : '') : ''; };
      const html = grp('Films & TV', screen, '') + grp('Audiobooks', books, 'book') + grp('Podcasts', pods, 'podcast') + grp('Games', games, 'game') + (games.length ? rawgNote : '');
      res.innerHTML = html || `<div class="empty"><b>Nothing found</b>Try a different spelling or fewer words.</div>`;
      if (!games.length && keyErr) res.insertAdjacentHTML('beforeend', badGames);
      return;
    }
    if (f === 'game' && !getRawgKey()) { res.innerHTML = noGames; return; }
    if (f === 'game' && keyErr) { res.innerHTML = badGames; return; }
    const sub = list.filter(r => r.type === f);
    res.innerHTML = sub.length ? sub.map(it => rowHtml(it)).join('') + (f === 'game' ? rawgNote : '') : `<div class="empty"><b>Nothing found</b>Try a different spelling or fewer words.</div>`;
  };
  const run = async () => {
    const term = q.value.trim();
    searchState.q = term;
    if (!term) { searchState.results = null; return popular(res); }
    const my = ++seq;
    res.innerHTML = spinner;
    try {
      const r = await searchAll(term);
      if (my !== seq) return;
      searchState.results = r;
      draw();
    } catch (e) { if (my === seq) { if (e.message === 'KEY') showErr(e); else res.innerHTML = `<div class="empty"><b>Search failed</b>Check your connection.</div>`; } }
  };
  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 400); });
  document.getElementById('sf').addEventListener('submit', e => { e.preventDefault(); clearTimeout(timer); q.blur(); run(); });
  const pick = f => { searchState.filter = f; document.querySelectorAll('#seg button').forEach(x => x.classList.toggle('on', x.dataset.f === f)); if (searchState.q) draw(); else popular(res); };
  document.getElementById('seg').addEventListener('click', e => { const b = e.target.closest('button'); if (b) pick(b.dataset.f); });
  res.addEventListener('click', e => { const m = e.target.closest('[data-seemore]'); if (m) { pick(m.dataset.seemore); window.scrollTo(0, 0); } });
  if (searchState.q && searchState.results) draw(); else if (searchState.q) run(); else popular(res);
}
async function popular(res) {
  res.innerHTML = spinner;
  const f = searchState.filter;
  try {
    if (f === 'book') {
      res.innerHTML = `<div class="empty"><b>Search audiobooks</b>Type a title or an author above. On an audiobook's page you can follow its author to see their new and upcoming audiobooks in Upcoming.</div>`;
    } else if (f === 'podcast') {
      res.innerHTML = `<div class="empty"><b>Search podcasts</b>Type a podcast's name or its presenter above. Save it to see when its next episode is expected in Upcoming.</div>`;
    } else if (f === 'game') {
      if (!getRawgKey()) { res.innerHTML = `<div class="card"><p><b>Games need one more free key</b></p><p class="small">Game dates come from RAWG, a free games database. Add your RAWG key in Settings.</p><a class="btn" href="#/settings">Open Settings</a></div>`; return; }
      const g = await upcomingGames();
      res.innerHTML = `<h2>Coming soon to PC and Xbox</h2>` + g.map(it => rowHtml(it, `<div class="d when">${esc(it.date ? fmt(it.date) : 'Date to be announced')}</div>`)).join('') + rawgNote;
    } else {
      const t = await tmdb('/trending/all/week');
      res.innerHTML = `<h2>Trending this week</h2>` + t.results.filter(r => (r.media_type === 'movie' || r.media_type === 'tv') && (f === 'all' || r.media_type === f)).map(r => rowHtml(fromResult(r))).join('');
    }
  } catch (e) { e.message === 'KEY' ? showErr(e) : (res.innerHTML = '<p class="msg">Couldn’t load suggestions. Type above to search.</p>'); }
}

async function vSaved() {
  if (needKey()) return;
  setTitle('Favourites', 'saved');
  const f = favs();
  if (!f.length) { view.innerHTML = `<div class="empty"><b>No favourites yet</b>Search for a film, show, audiobook, podcast or game and tap the heart to save it here.<br><br><a class="btn pri" href="#/search">Search now</a></div>`; return; }
  const groups = [['tv', 'TV shows'], ['movie', 'Films'], ['book', 'Audiobooks'], ['author', 'Authors you follow'], ['podcast', 'Podcasts'], ['game', 'Games']];
  view.innerHTML = groups.map(([t, lab]) => { const g = f.filter(x => x.type === t); return g.length ? `<h2>${lab} <small>${g.length}</small></h2>` + g.map(it => rowHtml(it)).join('') : ''; }).join('');
}

async function vUpcoming() {
  if (needKey()) return;
  setTitle('Upcoming', 'upcoming');
  const f = favs();
  view.innerHTML = spinner;
  const infos = await Promise.all(f.map(x => favInfo(x).then(v => ({ ...x, ...v, title: v.title || x.title, poster: v.poster || x.poster })).catch(() => ({ ...x, line: 'Couldn’t load', err: true }))));
  const t = today();
  const dated = infos.filter(i => i.d && i.d >= t).sort((a, b) => a.d - b.d);
  const waiting = infos.filter(i => !dated.includes(i) && (i.kind === 'returning' || i.kind === 'renewed' || i.kind === 'midseason' || (i.type === 'movie' && !i.out && !i.d) || i.kind === 'tba'))
    .sort((a, b) => (a.est || 9e15) - (b.est || 9e15));
  const rest = infos.filter(i => !dated.includes(i) && !waiting.includes(i));
  const when = i => `<div class="d when${daysTo(i.d) === 0 ? ' today' : ''}">${i.guess ? 'Expected ' : ''}${esc(i.guess && daysTo(i.d) < 2 ? rel(i.d).toLowerCase() : rel(i.d) || fmt(i.d))}${rel(i.d) ? ' · ' + esc(fmt(i.d, { weekday: 'short', day: 'numeric', month: 'short' })) : ''}</div><div class="s">${esc(i.line)}</div>${i.line2 ? `<div class="s">${esc(i.line2)}</div>` : ''}`;
  const todayList = dated.filter(i => daysTo(i.d) === 0 && !i.guess);
  let html = '';
  if (todayList.length) html += `<div class="card" style="border-left:4px solid var(--good)"><p><b>Out today:</b> ${todayList.map(i => esc(i.title)).join(', ')}</p></div>`;
  html += `<h2>Coming up</h2>` + (dated.length ? dated.map(i => rowHtml(i, when(i))).join('') : `<p class="msg" style="padding:10px 24px">${f.length ? 'None of your favourites have a confirmed date yet.' : 'Add favourites (films, shows, audiobooks, authors, podcasts or games) and their dates will show here, soonest first.'}</p>`);
  if (waiting.length) html += `<h2>Waiting for a date</h2>` + waiting.map(i => rowHtml(i, `<div class="d nodate">${esc(i.line)}</div>${i.est ? `<div class="s">Best guess: ${esc(fmtMY(i.est))}</div>` : ''}${i.line2 ? `<div class="s">${esc(i.line2)}</div>` : ''}`)).join('');
  if (rest.length) html += `<h2>Out now, finished or no news</h2>` + rest.map(i => rowHtml(i, `<div class="s">${esc(i.line)}</div>${i.line2 ? `<div class="s">${esc(i.line2)}</div>` : ''}`)).join('');
  view.innerHTML = html;
  // UK cinema releases teaser
  try {
    const up = await tmdb('/movie/upcoming', { region: REGION });
    const list = up.results.filter(m => pDate(m.release_date) >= t).sort((a, b) => pDate(a.release_date) - pDate(b.release_date)).slice(0, 15);
    if (list.length && lastHash.startsWith('#/upcoming')) view.insertAdjacentHTML('beforeend', `<h2>Coming soon to UK cinemas</h2><div class="scr">${list.map(m => posterCard({ type: 'movie', id: m.id, title: m.title, poster: m.poster_path, sub: fmt(pDate(m.release_date), { day: 'numeric', month: 'short' }) })).join('')}</div>`);
  } catch {}
  if (getRawgKey()) try {
    const g = (await upcomingGames()).filter(x => x.date).slice(0, 15);
    if (g.length && lastHash.startsWith('#/upcoming')) view.insertAdjacentHTML('beforeend', `<h2>Coming soon to PC and Xbox</h2><div class="scr">${g.map(x => posterCard({ ...x, sub: fmt(x.date, { day: 'numeric', month: 'short' }) })).join('')}</div><p class="note">Game data from <a href="https://rawg.io" target="_blank" rel="noopener" style="text-decoration:underline">RAWG</a>.</p>`);
  } catch {}
}
const posterCard = it => `<a class="pcard" href="#/${it.type}/${it.id}">${it.poster ? `<img loading="lazy" alt="" src="${img(it.poster, 'w185')}">` : '<div class="ph"></div>'}<b>${esc(it.title)}</b><span>${esc(it.sub || '')}</span></a>`;

function favBtn(item, onL = 'Saved', offL = 'Save to favourites') {
  const on = isFav(item.type, item.id);
  return `<button class="btn fav${on ? ' on' : ''}" data-on="${esc(onL)}" data-off="${esc(offL)}" data-favbtn='${esc(JSON.stringify(item))}'>${heartSvg}<span>${esc(on ? onL : offL)}</span></button>`;
}
function headHtml(o) {
  return `<div class="hero" style="background-image:url('${img(o.backdrop, 'w780')}')"></div>
  <div class="head">${o.poster ? `<img alt="" src="${img(o.poster, 'w342')}">` : '<img alt="">'}<div><h1>${esc(o.title)}</h1><div class="s">${o.meta.filter(Boolean).map(esc).join(' · ')}</div></div></div>`;
}
function overview(text) {
  if (!text) return '';
  return `<h2>Summary</h2><p class="ov clamp" id="ov">${esc(text)}</p>${text.length > 280 ? '<button class="more" id="ovm">Read more</button>' : ''}`;
}
function providers(wp, title) {
  const gb = wp?.results?.[REGION];
  if (!gb) return `<h2>Where to watch</h2><p class="pad small">No UK streaming info yet.</p>`;
  const groups = [['flatrate', 'Stream'], ['free', 'Free'], ['ads', 'Free with ads'], ['rent', 'Rent'], ['buy', 'Buy']];
  let h = '<h2>Where to watch in the UK</h2>';
  for (const [k, lab] of groups) if (gb[k]?.length) h += `<div class="provlab">${lab}</div><div class="prov">${gb[k].map(p => `<div><img alt="" src="${img(p.logo_path, 'w92')}">${esc(p.provider_name)}</div>`).join('')}</div>`;
  if (gb.link) h += `<div class="pad" style="margin-top:12px"><a class="btn" href="${esc(gb.link)}" target="_blank" rel="noopener">See all options</a></div>`;
  return h + '<p class="note">Streaming data from JustWatch.</p>';
}
function trailer(videos) {
  const v = (videos?.results || []).filter(x => x.site === 'YouTube');
  const t = v.find(x => x.type === 'Trailer' && x.official) || v.find(x => x.type === 'Trailer') || v.find(x => x.type === 'Teaser');
  if (!t) return '';
  return `<h2>Trailer</h2><a class="trailer" href="https://www.youtube.com/watch?v=${encodeURIComponent(t.key)}" target="_blank" rel="noopener" style="background-image:url('https://i.ytimg.com/vi/${encodeURIComponent(t.key)}/hqdefault.jpg')"><span>${esc(t.name)}</span></a>`;
}
function castRow(cast, roleOf) {
  if (!cast?.length) return '';
  return `<h2>Cast</h2><div class="scr">${cast.slice(0, 20).map(c => `<a class="cast" href="#/person/${c.id}">${c.profile_path ? `<img loading="lazy" alt="" src="${img(c.profile_path, 'w185')}">` : '<div class="ph"></div>'}<b>${esc(c.name)}</b><span>${esc(roleOf(c))}</span></a>`).join('')}</div>`;
}
function newsLink(q) { return 'https://www.google.com/search?tbm=nws&q=' + encodeURIComponent(q); }

async function vMovie(id) {
  if (needKey()) return;
  setTitle('', null, true);
  view.innerHTML = spinner;
  let m; try { m = await getMovie(id); } catch (e) { return showErr(e); }
  setTitle(m.title, null, true);
  const n = filmNext(m);
  const item = { type: 'movie', id: m.id, title: m.title, poster: m.poster_path, year: year(m.release_date) };
  const runtime = m.runtime ? Math.floor(m.runtime / 60) + 'h ' + (m.runtime % 60) + 'm' : '';
  const box = x => `<div><div class="lab">${CC[x.cc]} · ${esc(x.future ? x.label : 'Released')}</div><div class="big">${esc(fmt(x.d))}</div><div class="sm">${esc(x.future ? rel(x.d) : (x.label !== 'Released' ? x.label : ''))}</div></div>`;
  let key;
  if (n && n.uk && n.us && +n.uk.d === +n.us.d && n.uk.label === n.us.label) key = `<div class="key${n.future ? '' : ' grey'}"><div class="lab">${esc(n.future ? n.label : 'Released')} · UK and US</div><div class="big">${esc(fmt(n.d))}</div><div class="sm">${esc(n.future ? rel(n.d) : '')}</div></div>`;
  else if (n && (n.uk || n.us)) key = `<div class="key${n.future || n.us?.future ? '' : ' grey'}"><div class="two">${[n.uk, n.us].filter(Boolean).map(box).join('')}</div>${!n.uk ? '<div class="sm" style="margin-top:8px">No UK date announced yet.</div>' : ''}${!n.us ? '<div class="sm" style="margin-top:8px">No US date listed.</div>' : ''}</div>`;
  else if (n) key = `<div class="key${n.future ? '' : ' grey'}"><div class="lab">${n.future ? 'Release date (worldwide)' : 'Released'}</div><div class="big">${esc(fmt(n.d))}</div><div class="sm">${esc(n.future ? rel(n.d) : '')}</div></div>`;
  else key = `<div class="key grey"><div class="lab">Release date</div><div class="big">Not announced yet</div></div>`;
  const listFor = cc => { const l = filmDates(m, cc).list.filter(r => r.type !== 1); return l.length ? `<h2>${CC[cc]} release dates</h2><div class="facts">${l.map(r => `<div><span>${esc(RTYPE[r.type] || 'Release')}</span><b>${esc(fmt(r.d))}</b></div>`).join('')}</div>` : ''; };
  const dateList = listFor('GB') + listFor('US');
  view.innerHTML = headHtml({ title: m.title, backdrop: m.backdrop_path, poster: m.poster_path, meta: ['Film', year(m.release_date), runtime, (m.genres || []).slice(0, 2).map(g => g.name).join(', '), m.vote_average ? '★ ' + m.vote_average.toFixed(1) : ''] }) +
    `<div class="acts">${favBtn(item)}${n?.future ? calBtn(m.title + ' – ' + n.label, n.d, (n.cc ? CC[n.cc] + ' ' : '') + n.label.toLowerCase()) : ''}</div>` + key + overview(m.overview) + dateList +
    (m.belongs_to_collection ? seriesSlot : '') + providers(m['watch/providers'], m.title) + trailer(m.videos) +
    castRow(m.credits?.cast, c => c.character || '') + `<p class="note">Data from TMDB.</p>`;
  wireDetail();
  if (m.belongs_to_collection) fillLater(tmdb('/collection/' + m.belongs_to_collection.id).then(c => (c.parts || []).length > 1 ? c : null), c => filmSeriesHtml(c, m.id));
}

async function vTv(id) {
  if (needKey()) return;
  setTitle('', null, true);
  view.innerHTML = spinner;
  let tv; try { tv = await getTv(id); } catch (e) { return showErr(e); }
  setTitle(tv.name, null, true);
  const s = tvState(tv);
  const item = { type: 'tv', id: tv.id, title: tv.name, poster: tv.poster_path, year: year(tv.first_air_date) };
  let key, extraBtn = '';
  if (s.kind === 'next') {
    key = `<div class="key"><div class="lab">${esc(s.label)}</div><div class="big">${esc(fmt(s.d))}</div><div class="sm"><b>${esc(rel(s.d))}</b>${rel(s.d) ? ' · ' : ''}${esc(s.line)}</div>${tv.networks?.[0] ? `<div class="sm">On ${esc(tv.networks[0].name)}${tvCountry(tv) ? ' · ' + esc(tvCountry(tv)) + ' air date' : ''}</div>` : ''}</div>`;
    extraBtn = calBtn(tv.name + ' ' + s.line.split(' · ')[0], s.d, s.label);
  } else {
    let est = '';
    if (s.est) {
      est = s.est.late
        ? `<div class="sm" style="margin-top:8px">Past seasons came about <b>${s.est.months} months</b> apart, so season ${s.est.season} is running later than usual.</div>`
        : `<div class="sm" style="margin-top:8px">Past seasons came about <b>${s.est.months} months</b> apart. Best guess for season ${s.est.season}: <b>${esc(fmtMY(s.est.guess))}</b>.</div>`;
    }
    const news = (s.kind === 'returning' || s.kind === 'renewed') ? `<a class="lnk" href="${newsLink(tv.name + ' season ' + (s.est?.season || '') + ' renewed release date')}" target="_blank" rel="noopener">Latest renewal news ›</a>` : '';
    key = `<div class="key ${s.colour}"><div class="lab">${esc(s.label)}</div><div class="big">${esc(s.big)}</div><div class="sm">${esc(s.line)}</div>${est}${news}</div>`;
  }
  const last = tv.last_episode_to_air;
  const facts = [['Seasons', tv.number_of_seasons], ['Episodes', tv.number_of_episodes], ['Channel', tv.networks?.map(n => n.name).join(', ')],
    ['Country', tvCountry(tv)], ['Last aired', last ? `S${last.season_number} E${last.episode_number} · ${fmt(pDate(last.air_date), { day: 'numeric', month: 'short', year: 'numeric' })}` : ''], ['Status', tv.status === 'Canceled' ? 'Cancelled' : tv.status]].filter(x => x[1]);
  const seasons = (tv.seasons || []).filter(x => x.season_number > 0 && (x.episode_count > 0 || x.air_date));
  const w = watched(tv.id);
  const total = seasons.reduce((a, x) => a + (x.episode_count || 0), 0);
  const startSeason = s.kind === 'next' ? s.ep.season_number : (last?.season_number || seasons[seasons.length - 1]?.season_number);
  view.innerHTML = headHtml({ title: tv.name, backdrop: tv.backdrop_path, poster: tv.poster_path, meta: ['TV', year(tv.first_air_date) + (tv.status === 'Ended' || tv.status === 'Canceled' ? '–' + year(tv.last_air_date) : '–'), (tv.genres || []).slice(0, 2).map(g => g.name).join(', '), tv.vote_average ? '★ ' + tv.vote_average.toFixed(1) : ''] }) +
    `<div class="acts">${favBtn(item)}${extraBtn}</div>` + key + overview(tv.overview) +
    `<h2>Details</h2><div class="facts">${facts.map(([a, b]) => `<div><span>${a}</span><b>${esc(b)}</b></div>`).join('')}</div>` +
    (seasons.length ? `<h2>Episodes <small id="wc">${w.size} of ${total} watched</small></h2><div class="progress"><i id="wbar" style="width:${total ? Math.min(100, w.size / total * 100) : 0}%"></i></div>
      <div class="seasons" id="sb">${seasons.map(x => `<button data-s="${x.season_number}" class="${x.season_number === startSeason ? 'on' : ''}">${esc(x.name && /^Season \d+$/.test(x.name) ? 'Season ' + x.season_number : (x.name || 'Season ' + x.season_number))}</button>`).join('')}</div><div id="eps"></div>` : '') +
    providers(tv['watch/providers'], tv.name) + trailer(tv.videos) +
    castRow(tv.aggregate_credits?.cast, c => (c.roles?.[0]?.character || '') + (c.total_episode_count ? ` (${c.total_episode_count} ep)` : '')) + `<p class="note">Data from TMDB.</p>`;
  wireDetail();
  if (!seasons.length) return;
  const sb = document.getElementById('sb'), eps = document.getElementById('eps');
  const showSeason = async n => {
    eps.innerHTML = spinner;
    try {
      const se = await tmdb('/tv/' + tv.id + '/season/' + n);
      const t = today();
      const ws = watched(tv.id);
      const list = se.episodes || [];
      eps.innerHTML = (list.length > 1 ? `<div class="pad" style="padding-top:10px"><button class="btn" id="allw">Mark season ${n} as watched</button></div>` : '') + list.map(e => {
        const d = pDate(e.air_date), fut = !d || d > t, k = n + 'x' + e.episode_number;
        return `<div class="ep${fut ? ' future' : ''}"><div class="n">${e.episode_number}</div><div class="tx"><div class="t">${esc(e.name || 'Episode ' + e.episode_number)}</div><div class="s">${d ? esc(fmt(d)) + (fut ? ' · ' + esc(rel(d) || 'upcoming') : '') : 'Date not announced'}${e.runtime ? ' · ' + e.runtime + 'm' : ''}</div></div>
          <button class="chk${ws.has(k) ? ' on' : ''}" data-k="${k}" ${fut ? 'disabled' : ''} aria-label="Watched"><i></i></button></div>`;
      }).join('') || '<p class="msg">No episodes listed yet.</p>';
      const upd = () => { const c = watched(tv.id).size; document.getElementById('wc').textContent = `${c} of ${total} watched`; document.getElementById('wbar').style.width = (total ? Math.min(100, c / total * 100) : 0) + '%'; };
      eps.onclick = ev => {
        const b = ev.target.closest('.chk');
        if (b && !b.disabled) { const ws2 = watched(tv.id); const k = b.dataset.k; ws2.has(k) ? ws2.delete(k) : ws2.add(k); setWatched(tv.id, ws2); b.classList.toggle('on', ws2.has(k)); upd(); }
        if (ev.target.id === 'allw') { const ws2 = watched(tv.id); eps.querySelectorAll('.chk:not([disabled])').forEach(c => { ws2.add(c.dataset.k); c.classList.add('on'); }); setWatched(tv.id, ws2); upd(); }
      };
    } catch { eps.innerHTML = '<p class="msg">Couldn’t load episodes.</p>'; }
  };
  sb.addEventListener('click', e => { const b = e.target.closest('button'); if (!b) return; sb.querySelectorAll('button').forEach(x => x.classList.toggle('on', x === b)); showSeason(+b.dataset.s); });
  const on = sb.querySelector('.on') || sb.lastElementChild;
  on.classList.add('on'); on.scrollIntoView({ inline: 'center', block: 'nearest' });
  showSeason(+on.dataset.s);
}

async function vPerson(id) {
  if (needKey()) return;
  setTitle('', null, true);
  view.innerHTML = spinner;
  let p; try { p = await tmdb('/person/' + id, { append_to_response: 'combined_credits' }); } catch (e) { return showErr(e); }
  setTitle(p.name, null, true);
  const seen = new Map();
  for (const c of p.combined_credits?.cast || []) {
    if (c.media_type === 'tv' && /^(Self|Himself|Herself)$/i.test(c.character || '')) continue;
    const k = c.media_type + c.id;
    if (!seen.has(k)) seen.set(k, c);
  }
  const credits = [...seen.values()];
  const known = [...credits].sort((a, b) => (b.vote_count || 0) - (a.vote_count || 0)).slice(0, 12);
  const byDate = [...credits].sort((a, b) => (pDate(b.release_date || b.first_air_date) || 9e15) - (pDate(a.release_date || a.first_air_date) || 9e15));
  const age = p.birthday ? Math.floor((((pDate(p.deathday) || today()) - pDate(p.birthday)) / 864e5) / 365.25) : null;
  view.innerHTML = `<div class="person">${p.profile_path ? `<img alt="" src="${img(p.profile_path, 'w342')}">` : '<div class="ph"></div>'}<div><h1>${esc(p.name)}</h1>
    <div class="s">${esc(p.known_for_department || '')}</div>${p.birthday ? `<div class="s">Born ${esc(fmt(pDate(p.birthday), { day: 'numeric', month: 'long', year: 'numeric' }))}${!p.deathday && age ? ' (age ' + age + ')' : ''}</div>` : ''}${p.deathday ? `<div class="s">Died ${esc(fmt(pDate(p.deathday), { day: 'numeric', month: 'long', year: 'numeric' }))}</div>` : ''}${p.place_of_birth ? `<div class="s">${esc(p.place_of_birth)}</div>` : ''}</div></div>` +
    (p.biography ? overview(p.biography).replace('<h2>Summary</h2>', '<h2>Biography</h2>') : '') +
    (known.length ? `<h2>Known for</h2><div class="scr">${known.map(c => posterCard({ type: c.media_type, id: c.id, title: c.title || c.name, poster: c.poster_path, sub: year(c.release_date || c.first_air_date) })).join('')}</div>` : '') +
    (byDate.length ? `<h2>All shows and films <small>${byDate.length}</small></h2>` + byDate.map(c => rowHtml({ type: c.media_type, id: c.id, title: c.title || c.name, poster: c.poster_path, year: year(c.release_date || c.first_air_date) || 'Upcoming', sub: c.character || '' })).join('') : '');
  wireDetail();
}

/* ---------- audiobook, author and game pages ---------- */
async function vBook(id) {
  if (needKey()) return;
  setTitle('', null, true);
  view.innerHTML = spinner;
  let r; try { r = await getBook(id); } catch (e) { return showErr(e); }
  setTitle(r.collectionName, null, true);
  store.set('an.' + r.artistId, r.artistName);
  const d = r.ukDate || r.usDate, fut = d && d > today();
  const item = { type: 'book', id: r.collectionId, title: r.collectionName, poster: art(r.artworkUrl100, 300), year: year(r.releaseDate) };
  const author = r.artistId ? { type: 'author', id: r.artistId, title: r.artistName, poster: art(r.artworkUrl100, 300), year: 'Audiobooks' } : null;
  const bx = (cc, x) => { const f = x > today(); return `<div><div class="lab">${cc} · ${f ? 'Audiobook out' : 'Released'}</div><div class="big">${esc(fmt(x))}</div><div class="sm">${esc(f ? rel(x) : '')}</div></div>`; };
  let key;
  if (r.ukDate && r.usDate && +r.ukDate !== +r.usDate) key = `<div class="key${fut || r.usDate > today() ? '' : ' grey'}"><div class="two">${bx('UK', r.ukDate)}${bx('US', r.usDate)}</div></div>`;
  else if (d) key = `<div class="key${fut ? '' : ' grey'}"><div class="lab">${fut ? 'Audiobook out' : 'Released'} · ${r.ukDate && r.usDate ? 'UK and US' : r.ukDate ? 'UK (not listed in US store)' : 'US only, not in UK store yet'}</div><div class="big">${esc(fmt(d))}</div>${fut ? `<div class="sm"><b>${esc(rel(d))}</b> · available to pre-order</div>` : ''}</div>`;
  else key = `<div class="key grey"><div class="lab">Release date</div><div class="big">Not listed</div></div>`;
  const audible = 'https://www.audible.co.uk/search?keywords=' + encodeURIComponent(r.collectionName + ' ' + r.artistName);
  view.innerHTML = `<div class="hero" style="background-image:url('${esc(art(r.artworkUrl100, 600))}');filter:blur(0)"></div>
    <div class="head"><img alt="" src="${esc(art(r.artworkUrl100, 300))}" style="height:104px"><div><h1>${esc(r.collectionName)}</h1><div class="s">${r.artistId ? `<a href="#/author/${r.artistId}" style="color:var(--acc);font-weight:700">${esc(r.artistName)}</a>` : esc(r.artistName)}</div><div class="s">${['Audiobook', r.primaryGenreName, year(r.releaseDate)].filter(Boolean).map(esc).join(' · ')}</div></div></div>
    <div class="acts">${favBtn(item)}${fut ? calBtn(r.collectionName + ' audiobook', d, 'Audiobook by ' + r.artistName) : ''}</div>${key}
    ${author ? `<div class="acts">${favBtn(author, 'Following ' + r.artistName, 'Follow ' + r.artistName)}</div><p class="note">Following an author shows their new and upcoming audiobooks in Upcoming.</p>` : ''}
    ${r.description ? `<h2>Summary</h2><p class="ov clamp desc" id="ov">${esc(plain(r.description))}</p>${plain(r.description).length > 280 ? '<button class="more" id="ovm">Read more</button>' : ''}` : ''}
    ${seriesSlot}
    <h2>Listen</h2><div class="acts" style="padding-top:0">${r.collectionViewUrl ? `<a class="btn" href="${esc(r.collectionViewUrl)}" target="_blank" rel="noopener">Apple Books</a>` : ''}<a class="btn" href="${esc(audible)}" target="_blank" rel="noopener">Audible UK</a><a class="btn" href="${esc(audible.replace('audible.co.uk', 'audible.com'))}" target="_blank" rel="noopener">Audible US</a></div>
    ${r.artistId ? `<div class="pad" style="margin-top:16px"><a class="btn" href="#/author/${r.artistId}">More audiobooks by ${esc(r.artistName)}</a></div>` : ''}
    <p class="note">Audiobook data from Apple Books (UK and US stores). Dates can differ slightly on Audible.</p>`;
  wireDetail();
  fillLater(bookSeries(r.collectionName, r.artistName, r.artistId), sr => bookSeriesHtml(sr, r.collectionName), wireSeries);
}

async function vAuthor(id) {
  if (needKey()) return;
  setTitle('', null, true);
  view.innerHTML = spinner;
  let a; try { a = await authorBooks(id); } catch (e) { return showErr(e); }
  setTitle(a.name, null, true);
  const t = today();
  const up = a.books.filter(b => pDate(b.releaseDate) > t).sort((x, y) => pDate(x.releaseDate) - pDate(y.releaseDate));
  const past = a.books.filter(b => !up.includes(b));
  const item = { type: 'author', id: +id, title: a.name, poster: art(a.books[0]?.artworkUrl100, 300), year: 'Audiobooks' };
  const row = b => rowHtml({ ...bookItem(b), year: fmt(pDate(b.releaseDate), { day: 'numeric', month: 'short', year: 'numeric' }), sub: '' });
  view.innerHTML = `<div class="person"><div><h1>${esc(a.name)}</h1><div class="s">Audiobook author · ${a.books.length} audiobooks</div></div></div>
    <div class="acts" style="padding-top:0">${favBtn(item, 'Following', 'Follow author')}</div>
    <h2>Coming soon</h2>${up.length ? up.map(b => rowHtml({ ...bookItem(b), year: '', sub: '' }, `<div class="d when">${esc(rel(pDate(b.releaseDate)))} · ${esc(fmt(pDate(b.releaseDate)))}</div>`)).join('') : '<p class="pad small">No upcoming audiobooks listed yet.</p>'}
    ${past.length ? `<h2>Out now <small>${past.length}</small></h2>` + past.map(row).join('') : ''}
    <p class="note">Audiobook data from Apple Books (UK store).</p>`;
}

/* ---------- podcast page ---------- */
async function vPodcast(id) {
  if (needKey()) return;
  setTitle('', null, true);
  view.innerHTML = spinner;
  const h = location.hash;
  let p; try { p = await getPodcast(id); } catch (e) { return showErr(e); }
  if (location.hash !== h) return;
  const r = p.show, name = r.collectionName;
  setTitle(name, null, true);
  const short = d => fmt(d, { day: 'numeric', month: 'short', year: 'numeric' });
  const len = m => m >= 60 ? Math.floor(m / 60) + 'h' + (m % 60 ? ' ' + m % 60 + 'm' : '') : m + 'm';
  const keyHtml = (s, feed) => {
    const box = (c, lab, big, sm) => `<div class="key ${c}"><div class="lab">${esc(lab)}</div><div class="big">${esc(big)}</div>${sm}</div>`;
    const sm = x => `<div class="sm">${x}</div>`;
    if (s.kind === 'next') return box('', 'Next episode', fmt(s.d), sm(`<b>${esc(rel(s.d))}</b>${rel(s.d) ? ' · ' : ''}${esc(s.line)}`));
    if (s.kind === 'est') return box('blue', 'Next episode · estimate', fmt(s.d), sm(`<b>${esc(rel(s.d))}</b>`) + sm(`Based on its usual pattern: ${esc(/^(Every|Weekly|Monthly|About|Most)/.test(s.often) ? s.often.charAt(0).toLowerCase() + s.often.slice(1) : s.often)}. The podcast hasn’t announced a date.`));
    if (s.kind === 'due') return box('blue', 'Next episode · estimate', 'Due any day', sm(`Usual pattern: ${esc(s.often.toLowerCase())}. The podcast hasn’t announced a date.`));
    if (s.kind === 'ended') return box('grey', 'Status', 'Finished', sm('The makers have marked this podcast as complete.'));
    if (s.kind === 'break') {
      const g = podNextSeason(feed);
      const est = !g ? '' : g.late ? sm(`Past seasons started about <b>${g.months} months</b> apart, so season ${g.season} is running later than usual.`) : sm(`Past seasons started about <b>${g.months} months</b> apart. Best guess for season ${g.season}: <b>${esc(fmtMY(g.guess))}</b>.`);
      return box('grey', 'Next episode', 'No date announced', sm(`Nothing new since ${esc(short(s.last))}. It may be between seasons or have stopped.`) + est + `<a class="lnk" href="${newsLink(name + ' podcast new season')}" target="_blank" rel="noopener">Latest news ›</a>`);
    }
    return box('grey', 'Next episode', 'No date announced', sm(s.kind === 'irregular' ? 'Episodes don’t come out on a regular day, so there’s no reliable estimate.' : 'There aren’t enough episodes yet to estimate the next one.'));
  };
  const synHtml = feed => {
    const about = feed?.about;
    const text = about || plain(p.eps[0]?.text);
    if (!text) return '';
    return `<h2>${about ? 'Summary' : 'About the latest episode'}</h2><p class="ov clamp desc" id="ov">${esc(text)}</p>${text.length > 280 ? '<button class="more" id="ovm">Read more</button>' : ''}`;
  };
  const factsHtml = (s, feed, loading) => {
    const n = podSeasons(p.eps, feed), mins = p.eps.slice(0, 20).map(e => e.mins).filter(Boolean);
    const facts = [['Seasons', n || (loading ? 'Checking…' : feed ? 'Not split into seasons' : 'Not listed')], ['Episodes', Math.max(r.trackCount || 0, feed?.eps.length || 0)], ['How often', s.often || (s.kind === 'irregular' ? 'No fixed day' : '')],
      ['Usual length', mins.length ? len(Math.round(median(mins))) : ''], ['Latest episode', s.latest ? short(s.latest.d) : ''], ['Genre', r.primaryGenreName]].filter(x => x[1]);
    return `<h2>Details</h2><div class="facts">${facts.map(([a, b]) => `<div><span>${a}</span><b>${esc(b)}</b></div>`).join('')}</div>`;
  };
  const remind = s => s.d && s.d > today() ? calBtn(name + (s.kind === 'est' ? ': new episode expected' : ': new episode'), s.d, s.kind === 'est' ? 'Estimated from the podcast’s usual release pattern' : s.line) : '';
  const past = p.eps.filter(e => e.d <= today()), SHOW = 10;
  const ep = (e, i) => `<div class="ep"${i >= SHOW ? ' hidden' : ''}><div class="tx"><div class="t">${/^https?:/.test(e.url || '') ? `<a href="${esc(e.url)}" target="_blank" rel="noopener">${esc(e.title)}</a>` : esc(e.title)}</div><div class="s">${esc(fmt(e.d))}${e.mins ? ' · ' + len(e.mins) : ''}</div></div></div>`;
  const s0 = podState(p, null);
  view.innerHTML = `<div class="hero" style="background-image:url('${esc(art(r.artworkUrl100, 600))}')"></div>
    <div class="head"><img alt="" src="${esc(art(r.artworkUrl100, 300))}" style="height:104px"><div><h1>${esc(name)}</h1><div class="s">${esc(r.artistName)}</div><div class="s">${['Podcast', r.primaryGenreName].filter(Boolean).map(esc).join(' · ')}</div></div></div>
    <div class="acts">${favBtn(podItem(r))}<span id="podrem">${remind(s0)}</span></div>
    <div id="podkey">${keyHtml(s0, null)}</div><div id="podsyn">${r.feedUrl ? '<h2>Summary</h2><div class="spin sm" role="status" aria-label="Loading summary"></div>' : synHtml(null)}</div><div id="podfacts">${factsHtml(s0, null, !!r.feedUrl)}</div>
    ${past.length ? `<h2>Latest episodes</h2><div id="podeps">${past.slice(0, 50).map(ep).join('')}</div>${past.length > SHOW ? '<button class="more" id="podall">Show more episodes</button>' : ''}` : ''}
    <h2>Listen</h2><div class="acts" style="padding-top:0">${r.collectionViewUrl ? `<a class="btn" href="${esc(r.collectionViewUrl)}" target="_blank" rel="noopener">Apple Podcasts</a>` : ''}<a class="btn" href="https://open.spotify.com/search/${encodeURIComponent(name)}/shows" target="_blank" rel="noopener">Spotify</a></div>
    <p class="note">Podcast data from Apple Podcasts and the podcast’s own feed.</p>`;
  document.getElementById('podall')?.addEventListener('click', e => { document.querySelectorAll('#podeps [hidden]').forEach(x => x.hidden = false); e.target.remove(); });
  if (!r.feedUrl) return wireDetail();
  const feed = await podFeed(r.feedUrl);
  if (location.hash !== h || !document.getElementById('podkey')) return;
  const s = podState(p, feed);
  // Remember what only the feed knows, so the Upcoming list (which doesn't download feeds) agrees with this page.
  if (feed) { store.set('pod.' + r.collectionId, { complete: feed.complete, sched: s.kind === 'next' ? { d: +s.d, title: s.line } : null }); store.del('c.podcast.' + r.collectionId); }
  document.getElementById('podkey').innerHTML = keyHtml(s, feed);
  document.getElementById('podsyn').innerHTML = synHtml(feed);
  document.getElementById('podfacts').innerHTML = factsHtml(s, feed, false);
  document.getElementById('podrem').innerHTML = remind(s);
  wireDetail();
}

async function vGame(id) {
  if (needKey()) return;
  setTitle('', null, true);
  if (!getRawgKey()) { view.innerHTML = `<div class="empty"><b>Games need a RAWG key</b>Add it in <a href="#/settings" style="color:var(--acc)">Settings</a>.</div>`; return; }
  view.innerHTML = spinner;
  let g; try { g = await rawg('/games/' + id); } catch (e) { return e.message === 'RAWGKEY' ? (view.innerHTML = `<div class="empty"><b>Your RAWG key isn't working</b>Check it in <a href="#/settings" style="color:var(--acc)">Settings</a>.</div>`) : showErr(e); }
  setTitle(g.name, null, true);
  const [shots, stores] = await Promise.all([rawg('/games/' + id + '/screenshots').catch(() => ({ results: [] })), rawg('/games/' + id + '/stores').catch(() => ({ results: [] }))]);
  const d = g.tba ? null : pDate(g.released), fut = d && d > today();
  const item = { type: 'game', id: g.id, title: g.name, poster: rimg(g.background_image, 420), year: g.tba ? 'TBA' : year(g.released) };
  const mine = myPlats(g), others = platsOf(g).filter(p => !PLAT_NAME[p.slug]).map(p => p.name);
  const key = d ? `<div class="key${fut ? '' : ' grey'}"><div class="lab">${fut ? 'Release date' : 'Released'}</div><div class="big">${esc(fmt(d))}</div>${fut ? `<div class="sm"><b>${esc(rel(d))}</b></div>` : ''}${mine.length ? `<div class="sm">On ${esc(mine.join(', '))}</div>` : '<div class="sm">Not listed for PC or Xbox</div>'}</div>`
    : `<div class="key blue"><div class="lab">Release date</div><div class="big">To be announced</div>${mine.length ? `<div class="sm">Coming to ${esc(mine.join(', '))}</div>` : ''}<a class="lnk" href="${newsLink(g.name + ' release date')}" target="_blank" rel="noopener">Latest release news ›</a></div>`;
  const storeName = Object.fromEntries((g.stores || []).map(s => [s.store.id, s.store.name]));
  const want = { 1: 1, 2: 1, 11: 1, 5: 1, 7: 1 };
  const links = (stores.results || []).filter(s => want[s.store_id] && storeName[s.store_id] && /^https?:/.test(s.url));
  const facts = [['Platforms', [...mine, ...others].join(', ')], ['Developer', (g.developers || []).map(x => x.name).join(', ')], ['Publisher', (g.publishers || []).map(x => x.name).join(', ')],
    ['Genre', (g.genres || []).map(x => x.name).join(', ')], ['Metacritic', g.metacritic], ['Age rating', g.esrb_rating?.name]].filter(x => x[1]);
  view.innerHTML = `<div class="hero" style="background-image:url('${esc(rimg(g.background_image, 1280))}')"></div>
    <div class="head"><div><h1>${esc(g.name)}</h1><div class="s">${['Game', g.tba ? 'TBA' : year(g.released), (g.genres || []).slice(0, 2).map(x => x.name).join(', ')].filter(Boolean).map(esc).join(' · ')}</div></div></div>
    <div class="acts">${favBtn(item)}${fut ? calBtn(g.name + ' out', d, 'Game release') : ''}</div>${key}
    ${g.description_raw ? `<h2>Summary</h2><p class="ov clamp desc" id="ov">${esc(g.description_raw)}</p>${g.description_raw.length > 280 ? '<button class="more" id="ovm">Read more</button>' : ''}` : ''}
    <h2>Details</h2><div class="facts">${facts.map(([a, b]) => `<div><span>${a}</span><b>${esc(b)}</b></div>`).join('')}</div>
    ${seriesSlot}
    ${shots.results?.length ? `<h2>Screenshots</h2><div class="scr shots">${shots.results.slice(0, 10).map(s => `<div><img loading="lazy" alt="" src="${esc(rimg(s.image, 640))}"></div>`).join('')}</div>` : ''}
    <h2>Watch and buy</h2><div class="acts" style="padding-top:0"><a class="btn" href="https://www.youtube.com/results?search_query=${encodeURIComponent(g.name + ' trailer')}" target="_blank" rel="noopener">Trailers on YouTube</a>${links.map(s => `<a class="btn" href="${esc(s.url)}" target="_blank" rel="noopener">${esc(storeName[s.store_id])}</a>`).join('')}</div>
    <p class="note">Game data from <a href="https://rawg.io/games/${esc(g.slug)}" target="_blank" rel="noopener" style="text-decoration:underline">RAWG</a>. Dates are worldwide release dates.</p>`;
  wireDetail();
  fillLater(gameSeries(g), list => gameSeriesHtml(list, g.id));
}

function vSettings() {
  setTitle('Settings', null, !!getKey());
  const has = !!getKey();
  view.innerHTML = `${has ? '' : `<div class="card"><p><b>Welcome to Next Up.</b></p><p>One quick job before it works: the app gets its film and TV information from TMDB, a free movie database. You need a free key from them, like a password for the app. It takes about 5 minutes and you only do it once.</p></div>`}
  <div class="card"><p><b>How to get your free TMDB key</b></p><ol class="steps">
    <li>Tap <a href="https://www.themoviedb.org/signup" target="_blank" rel="noopener">Sign up to TMDB</a> and create a free account. Confirm it from the email they send you.</li>
    <li>Then tap <a href="https://www.themoviedb.org/settings/api" target="_blank" rel="noopener">TMDB API settings</a> and choose <b>Create</b> (or “Request an API key”), then <b>Developer</b>, and accept the terms.</li>
    <li>Fill in the form. For type of use pick <b>Personal</b>; for the app name put <b>Next Up</b>; for the URL put <b>${esc(location.origin + location.pathname)}</b>; for the summary put <b>Personal app to track release dates</b>. Your own name and address go in the rest.</li>
    <li>Once submitted, you'll see <b>API Key</b> (a short code of letters and numbers). Press and hold it, copy it, and paste it below.</li>
  </ol></div>
  <form class="form" id="kf"><label for="k">Your TMDB API key</label><input id="k" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Paste your key here" value="${esc(getKey())}">
  <div style="margin-top:14px"><button class="btn pri" type="submit">Save and check</button></div><div id="km"></div></form>
  ${has ? `<div class="card"><p><b>Games (optional): free RAWG key</b></p><p class="small">Game release dates for PC and Xbox come from RAWG, a free games database. Audiobooks and podcasts need no key.</p><ol class="steps">
    <li>Tap <a href="https://rawg.io/signup" target="_blank" rel="noopener">Sign up to RAWG</a> and create a free account.</li>
    <li>Then tap <a href="https://rawg.io/login/?forward=developer" target="_blank" rel="noopener">RAWG API key page</a>, fill in the short form (put <b>Next Up</b> as the app name and <b>Personal use</b> as the description), and submit.</li>
    <li>Copy the <b>API key</b> it shows and paste it below.</li></ol>
    <form id="rf"><input id="rk" autocomplete="off" autocapitalize="off" autocorrect="off" spellcheck="false" placeholder="Paste your RAWG key here" value="${esc(getRawgKey())}" style="width:100%;font:inherit;font-size:16px;padding:12px;border-radius:10px;border:1px solid var(--line);background:var(--card2);color:var(--ink)">
    <div style="margin-top:12px"><button class="btn pri" type="submit">Save games key</button></div><div id="rm"></div></form></div>` : ''}
  ${has ? `<div class="card"><p><b>Your saved data</b></p><p class="small">Favourites, followed authors and watched episodes are kept on this phone only. ${favs().length} favourites saved.</p><button class="btn" id="cc">Refresh all dates now</button> <span id="ccm" class="small"></span></div>` : ''}
  <div class="card small"><p>This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming data from JustWatch. Audiobook data from Apple Books. Podcast data from Apple Podcasts. Book series from Wikidata. Game data from RAWG. Film and audiobook dates show the UK and US where known; TV shows use their home country’s air dates.</p><p>Tip: to put Next Up on your home screen, open it in Safari, tap the Share button, then “Add to Home Screen”.</p></div>`;
  document.getElementById('kf').addEventListener('submit', async e => {
    e.preventDefault();
    const v = document.getElementById('k').value.trim().replace(/\s+/g, '');
    const km = document.getElementById('km');
    if (!v) { km.innerHTML = '<p class="err">Please paste your key first.</p>'; return; }
    const old = getKey();
    store.set('key', v); mem.clear();
    km.innerHTML = '<p class="small">Checking…</p>';
    try { await tmdb('/configuration'); km.innerHTML = '<p class="ok">That works. You’re all set.</p>'; setTimeout(() => { location.hash = favs().length ? '#/upcoming' : '#/search'; }, 900); }
    catch (err) { if (old) store.set('key', old); else store.del('key'); mem.clear(); km.innerHTML = `<p class="err">${err.message === 'KEY' ? 'TMDB didn’t accept that key. Check you copied the “API Key” (not the long “Read Access Token”, though that works too if pasted in full).' : 'Couldn’t reach TMDB. Check your internet connection.'}</p>`; }
  });
  const rf = document.getElementById('rf');
  if (rf) rf.addEventListener('submit', async e => {
    e.preventDefault();
    const v = document.getElementById('rk').value.trim().replace(/\s+/g, '');
    const rm = document.getElementById('rm');
    const old = getRawgKey();
    if (!v) { store.del('rawg'); rm.innerHTML = '<p class="small">Games key removed.</p>'; return; }
    store.set('rawg', v); mem.clear();
    rm.innerHTML = '<p class="small">Checking…</p>';
    try { await rawg('/games', { page_size: 1 }); rm.innerHTML = '<p class="ok">That works. Games are switched on.</p>'; }
    catch (err) { if (old) store.set('rawg', old); else store.del('rawg'); mem.clear(); rm.innerHTML = `<p class="err">${err.message === 'RAWGKEY' ? 'RAWG didn’t accept that key. Check you copied all of it.' : 'Couldn’t reach RAWG. Check your internet connection.'}</p>`; }
  });
  const cc = document.getElementById('cc');
  if (cc) cc.addEventListener('click', () => { favs().forEach(f => store.del('c.' + f.type + '.' + f.id)); mem.clear(); document.getElementById('ccm').textContent = 'Done.'; });
}

/* ---------- wiring ---------- */
function wireDetail() {
  const ovm = document.getElementById('ovm');
  if (ovm) ovm.addEventListener('click', () => { document.getElementById('ov').classList.remove('clamp'); ovm.remove(); });
}
view.addEventListener('click', e => {
  const cb = e.target.closest('[data-cal]');
  if (cb) { calSheet(cb); return; }
  const h = e.target.closest('[data-fav]');
  if (h) { e.stopPropagation(); const it = JSON.parse(h.dataset.fav); const on = toggleFav(it); h.classList.toggle('on', on); h.setAttribute('aria-label', (on ? 'Remove from' : 'Add to') + ' favourites'); return; }
  const fb = e.target.closest('[data-favbtn]');
  if (fb) { const it = JSON.parse(fb.dataset.favbtn); const on = toggleFav(it); fb.classList.toggle('on', on); fb.querySelector('span').textContent = on ? fb.dataset.on : fb.dataset.off; return; }
  const sf = e.target.closest('[data-find]');
  if (sf) { searchState = { q: JSON.parse(sf.dataset.find), filter: 'book', results: null }; location.hash = '#/search'; return; }
  const r = e.target.closest('[data-go]');
  if (r && !e.target.closest('a,button')) location.hash = r.dataset.go;
});
const stack = [];
backBtn.addEventListener('click', () => { if (stack.length > 1) history.back(); else location.hash = getKey() ? '#/upcoming' : '#/settings'; });
function setTitle(t, tab, back) {
  ttl.textContent = t || '';
  document.title = t ? t + ' · Next Up' : 'Next Up';
  backBtn.hidden = !back;
  document.querySelectorAll('#tabs a').forEach(a => a.classList.toggle('on', a.dataset.tab === tab));
}
const scrollPos = {};
let lastHash = '';
function route() {
  const h = location.hash || (getKey() ? (favs().length ? '#/upcoming' : '#/search') : '#/settings');
  if (lastHash) scrollPos[lastHash] = window.scrollY;
  const [, a, b] = h.split('/');
  if (stack.length > 1 && stack[stack.length - 2] === h) stack.pop(); else stack.push(h);
  lastHash = h;
  ({ upcoming: vUpcoming, search: vSearch, saved: vSaved, settings: vSettings, movie: () => vMovie(+b), book: () => vBook(+b), author: () => vAuthor(+b), game: () => vGame(+b), podcast: () => vPodcast(+b), tv: () => vTv(+b), person: () => vPerson(+b) }[a] || vUpcoming)();
  requestAnimationFrame(() => window.scrollTo(0, scrollPos[h] || 0));
}
window.addEventListener('hashchange', route);
route();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
