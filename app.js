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
const img = (path, size) => path ? IMG + size + path : '';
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

/* ---------- date logic ---------- */
const RTYPE = { 1: 'Premiere', 2: 'Limited cinema release', 3: 'In cinemas', 4: 'Digital release', 5: 'DVD & Blu-ray', 6: 'On TV' };
function filmDates(m) {
  const gb = (m.release_dates?.results || []).find(r => r.iso_3166_1 === REGION);
  const list = (gb?.release_dates || []).map(r => ({ type: r.type, d: pDate(r.release_date), note: r.note })).filter(r => r.d).sort((a, b) => a.d - b.d);
  const cinema = list.find(r => r.type === 3) || list.find(r => r.type === 2);
  const digital = list.find(r => r.type === 4);
  return { list, cinema, digital, uk: !!gb, primary: pDate(m.release_date) };
}
/* Best "next" date for a film: next upcoming UK date, else the main UK/primary date. */
function filmNext(m) {
  const f = filmDates(m);
  const t = today();
  const up = f.list.filter(r => r.d >= t && r.type !== 1);
  if (up.length) return { d: up[0].d, label: RTYPE[up[0].type] || 'Release', future: true };
  if (!f.uk && f.primary && f.primary >= t) return { d: f.primary, label: 'Release (worldwide date)', future: true };
  const main = f.cinema || f.digital || (f.primary ? { d: f.primary, type: 0 } : null);
  return main ? { d: main.d, label: main.type ? RTYPE[main.type] : 'Released', future: false } : null;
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
    v = { d: n?.future ? n.d : null, line: n ? n.label : 'No date yet', out: n && !n.future, title: m.title, poster: m.poster_path };
  } else {
    const tv = await getTv(f.id);
    const s = tvState(tv);
    v = { d: s.d || null, line: s.kind === 'next' ? s.label + ' · ' + s.line : s.big, kind: s.kind, est: s.est && !s.est.late ? s.est.guess : null, title: tv.name, poster: tv.poster_path };
  }
  store.set(cacheKey, { t: Date.now(), v: { ...v, d: v.d ? v.d.getTime() : null, est: v.est ? v.est.getTime() : null } });
  return v;
}

/* ---------- calendar reminder (.ics) ---------- */
function icsLink(title, d, desc) {
  const p = n => String(n).padStart(2, '0');
  const ds = d.getFullYear() + p(d.getMonth() + 1) + p(d.getDate());
  const e = new Date(d.getTime() + 864e5);
  const de = e.getFullYear() + p(e.getMonth() + 1) + p(e.getDate());
  const clean = s => String(s).replace(/[\\;,]/g, m => '\\' + m).replace(/\n/g, '\\n');
  const ics = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//NextUp//EN', 'BEGIN:VEVENT',
    'UID:' + ds + '-' + Math.random().toString(36).slice(2) + '@nextup', 'DTSTAMP:' + new Date().toISOString().replace(/[-:]/g, '').slice(0, 15) + 'Z',
    'DTSTART;VALUE=DATE:' + ds, 'DTEND;VALUE=DATE:' + de, 'SUMMARY:' + clean(title), 'DESCRIPTION:' + clean(desc || ''),
    'BEGIN:VALARM', 'ACTION:DISPLAY', 'DESCRIPTION:' + clean(title), 'TRIGGER:PT9H', 'END:VALARM', 'END:VEVENT', 'END:VCALENDAR'].join('\r\n');
  return 'data:text/calendar;charset=utf-8,' + encodeURIComponent(ics);
}
const calBtn = (title, d, desc) => `<a class="btn" href="${icsLink(title, d, desc)}" download="reminder.ics"><svg viewBox="0 0 24 24"><path d="M12 3a6 6 0 00-6 6v4l-2 3h16l-2-3V9a6 6 0 00-6-6zM10 19a2 2 0 004 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linejoin="round"/></svg>Remind me</a>`;

/* ---------- rendering pieces ---------- */
function rowHtml(it, extra) {
  const fav = isFav(it.type, it.id);
  return `<div class="row" data-go="#/${it.type}/${it.id}">
    ${it.poster ? `<img class="po" loading="lazy" alt="" src="${img(it.poster, 'w154')}">` : '<div class="po"></div>'}
    <div class="tx"><div class="t">${esc(it.title)}</div>
      <div class="s"><span class="badge ${it.type === 'tv' ? 'tv' : 'film'}">${it.type === 'tv' ? 'TV' : 'FILM'}</span>${esc(it.year || 'Year unknown')}${it.sub ? ' · ' + esc(it.sub) : ''}</div>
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
let searchState = { q: '', filter: 'all', results: null };
async function vSearch() {
  if (needKey()) return;
  setTitle('Search', 'search');
  view.innerHTML = `<form class="searchbar" id="sf" role="search"><input id="q" type="search" enterkeyhint="search" autocomplete="off" autocorrect="off" placeholder="Search films and TV shows" value="${esc(searchState.q)}"></form>
    <div class="seg" id="seg">${['all', 'movie', 'tv'].map(f => `<button data-f="${f}" class="${searchState.filter === f ? 'on' : ''}">${{ all: 'All', movie: 'Films', tv: 'TV shows' }[f]}</button>`).join('')}</div>
    <div id="res"></div>`;
  const q = document.getElementById('q');
  const res = document.getElementById('res');
  let timer, seq = 0;
  const draw = () => {
    const list = (searchState.results || []).filter(r => searchState.filter === 'all' || r.type === searchState.filter);
    if (!searchState.q) return;
    res.innerHTML = list.length ? list.map(it => rowHtml(it)).join('') : `<div class="empty"><b>Nothing found</b>Try a different spelling or fewer words.</div>`;
  };
  const run = async () => {
    const term = q.value.trim();
    searchState.q = term;
    if (!term) { searchState.results = null; return popular(res); }
    const my = ++seq;
    res.innerHTML = spinner;
    try {
      const [a, b] = await Promise.all([tmdb('/search/multi', { query: term, include_adult: 'false', region: REGION }),
        tmdb('/search/multi', { query: term, include_adult: 'false', region: REGION, page: 2 }).catch(() => ({ results: [] }))]);
      if (my !== seq) return;
      searchState.results = [...a.results, ...(a.total_pages > 1 ? b.results : [])].filter(r => r.media_type === 'movie' || r.media_type === 'tv').map(fromResult);
      draw();
    } catch (e) { if (my === seq) { if (e.message === 'KEY') showErr(e); else res.innerHTML = `<div class="empty"><b>Search failed</b>Check your connection.</div>`; } }
  };
  q.addEventListener('input', () => { clearTimeout(timer); timer = setTimeout(run, 350); });
  document.getElementById('sf').addEventListener('submit', e => { e.preventDefault(); clearTimeout(timer); q.blur(); run(); });
  document.getElementById('seg').addEventListener('click', e => {
    const b = e.target.closest('button'); if (!b) return;
    searchState.filter = b.dataset.f;
    document.querySelectorAll('#seg button').forEach(x => x.classList.toggle('on', x === b));
    draw();
  });
  if (searchState.q && searchState.results) draw(); else if (searchState.q) run(); else popular(res);
}
async function popular(res) {
  res.innerHTML = spinner;
  try {
    const t = await tmdb('/trending/all/week');
    res.innerHTML = `<h2>Trending this week</h2>` + t.results.filter(r => r.media_type === 'movie' || r.media_type === 'tv').map(r => rowHtml(fromResult(r))).join('');
  } catch (e) { e.message === 'KEY' ? showErr(e) : (res.innerHTML = ''); }
}

async function vSaved() {
  if (needKey()) return;
  setTitle('Favourites', 'saved');
  const f = favs();
  if (!f.length) { view.innerHTML = `<div class="empty"><b>No favourites yet</b>Search for a film or show and tap the heart to save it here.<br><br><a class="btn pri" href="#/search">Search now</a></div>`; return; }
  const films = f.filter(x => x.type === 'movie'), shows = f.filter(x => x.type === 'tv');
  view.innerHTML = (shows.length ? `<h2>TV shows <small>${shows.length}</small></h2>` + shows.map(it => rowHtml(it)).join('') : '') +
    (films.length ? `<h2>Films <small>${films.length}</small></h2>` + films.map(it => rowHtml(it)).join('') : '');
}

async function vUpcoming() {
  if (needKey()) return;
  setTitle('Upcoming', 'upcoming');
  const f = favs();
  view.innerHTML = spinner;
  const infos = await Promise.all(f.map(x => favInfo(x).then(v => ({ ...x, ...v, title: v.title || x.title, poster: v.poster || x.poster })).catch(() => ({ ...x, line: 'Couldn’t load', err: true }))));
  const t = today();
  const dated = infos.filter(i => i.d && i.d >= t).sort((a, b) => a.d - b.d);
  const waiting = infos.filter(i => !dated.includes(i) && (i.kind === 'returning' || i.kind === 'renewed' || i.kind === 'midseason' || (i.type === 'movie' && !i.out && !i.d)))
    .sort((a, b) => (a.est || 9e15) - (b.est || 9e15));
  const rest = infos.filter(i => !dated.includes(i) && !waiting.includes(i));
  const when = i => `<div class="d when${daysTo(i.d) === 0 ? ' today' : ''}">${esc(rel(i.d) || fmt(i.d))}${rel(i.d) ? ' · ' + esc(fmt(i.d, { weekday: 'short', day: 'numeric', month: 'short' })) : ''}</div><div class="s">${esc(i.line)}</div>`;
  const todayList = dated.filter(i => daysTo(i.d) === 0);
  let html = '';
  if (todayList.length) html += `<div class="card" style="border-left:4px solid var(--good)"><p><b>Out today:</b> ${todayList.map(i => esc(i.title)).join(', ')}</p></div>`;
  html += `<h2>Coming up</h2>` + (dated.length ? dated.map(i => rowHtml(i, when(i))).join('') : `<p class="msg" style="padding:10px 24px">${f.length ? 'None of your favourites have a confirmed date yet.' : 'Add favourites and their dates will show here, soonest first.'}</p>`);
  if (waiting.length) html += `<h2>Waiting for a date</h2>` + waiting.map(i => rowHtml(i, `<div class="d nodate">${esc(i.line)}</div>${i.est ? `<div class="s">Best guess: ${esc(fmtMY(i.est))}</div>` : ''}`)).join('');
  if (rest.length) html += `<h2>Out now or finished</h2>` + rest.map(i => rowHtml(i, `<div class="s">${esc(i.line)}</div>`)).join('');
  view.innerHTML = html;
  // UK cinema releases teaser
  try {
    const up = await tmdb('/movie/upcoming', { region: REGION });
    const list = up.results.filter(m => pDate(m.release_date) >= t).sort((a, b) => pDate(a.release_date) - pDate(b.release_date)).slice(0, 15);
    if (list.length && location.hash.startsWith('#/upcoming')) view.insertAdjacentHTML('beforeend', `<h2>Coming soon to UK cinemas</h2><div class="scr">${list.map(m => posterCard({ type: 'movie', id: m.id, title: m.title, poster: m.poster_path, sub: fmt(pDate(m.release_date), { day: 'numeric', month: 'short' }) })).join('')}</div>`);
  } catch {}
}
const posterCard = it => `<a class="pcard" href="#/${it.type}/${it.id}">${it.poster ? `<img loading="lazy" alt="" src="${img(it.poster, 'w185')}">` : '<div class="ph"></div>'}<b>${esc(it.title)}</b><span>${esc(it.sub || '')}</span></a>`;

function favBtn(item) {
  const on = isFav(item.type, item.id);
  return `<button class="btn fav${on ? ' on' : ''}" data-favbtn='${esc(JSON.stringify(item))}'>${heartSvg}<span>${on ? 'Saved' : 'Save to favourites'}</span></button>`;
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
  const f = filmDates(m), n = filmNext(m);
  const item = { type: 'movie', id: m.id, title: m.title, poster: m.poster_path, year: year(m.release_date) };
  const runtime = m.runtime ? Math.floor(m.runtime / 60) + 'h ' + (m.runtime % 60) + 'm' : '';
  let key;
  if (n) {
    key = `<div class="key${n.future ? '' : ' grey'}"><div class="lab">${n.future ? esc(n.label) + ' (UK)' : 'Released'}</div><div class="big">${esc(fmt(n.d))}</div><div class="sm">${esc(n.future ? rel(n.d) : (n.label || ''))}</div></div>`;
  } else key = `<div class="key grey"><div class="lab">Release date</div><div class="big">Not announced yet</div></div>`;
  const others = f.list.filter(r => r.type !== 1);
  const dateList = others.length ? `<h2>UK release dates</h2><div class="facts">${others.map(r => `<div><span>${esc(RTYPE[r.type] || 'Release')}</span><b>${esc(fmt(r.d))}</b></div>`).join('')}</div>` : '';
  view.innerHTML = headHtml({ title: m.title, backdrop: m.backdrop_path, poster: m.poster_path, meta: ['Film', year(m.release_date), runtime, (m.genres || []).slice(0, 2).map(g => g.name).join(', '), m.vote_average ? '★ ' + m.vote_average.toFixed(1) : ''] }) +
    `<div class="acts">${favBtn(item)}${n?.future ? calBtn(m.title + ' – ' + n.label, n.d, 'UK ' + n.label.toLowerCase()) : ''}</div>` + key + overview(m.overview) + dateList +
    providers(m['watch/providers'], m.title) + trailer(m.videos) +
    castRow(m.credits?.cast, c => c.character || '') + `<p class="note">Data from TMDB.</p>`;
  wireDetail();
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
    key = `<div class="key"><div class="lab">${esc(s.label)}</div><div class="big">${esc(fmt(s.d))}</div><div class="sm"><b>${esc(rel(s.d))}</b>${rel(s.d) ? ' · ' : ''}${esc(s.line)}</div>${tv.networks?.[0] ? `<div class="sm">On ${esc(tv.networks[0].name)}</div>` : ''}</div>`;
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
    ['Last aired', last ? `S${last.season_number} E${last.episode_number} · ${fmt(pDate(last.air_date), { day: 'numeric', month: 'short', year: 'numeric' })}` : ''], ['Status', tv.status === 'Canceled' ? 'Cancelled' : tv.status]].filter(x => x[1]);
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
  ${has ? `<div class="card"><p><b>Your saved data</b></p><p class="small">Favourites and watched episodes are kept on this phone only. ${favs().length} favourites saved.</p><button class="btn" id="cc">Refresh all dates now</button> <span id="ccm" class="small"></span></div>` : ''}
  <div class="card small"><p>This product uses the TMDB API but is not endorsed or certified by TMDB. Streaming data from JustWatch. Dates shown are for the UK where known.</p><p>Tip: to put Next Up on your home screen, open it in Safari, tap the Share button, then “Add to Home Screen”.</p></div>`;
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
  const cc = document.getElementById('cc');
  if (cc) cc.addEventListener('click', () => { favs().forEach(f => store.del('c.' + f.type + '.' + f.id)); mem.clear(); document.getElementById('ccm').textContent = 'Done.'; });
}

/* ---------- wiring ---------- */
function wireDetail() {
  const ovm = document.getElementById('ovm');
  if (ovm) ovm.addEventListener('click', () => { document.getElementById('ov').classList.remove('clamp'); ovm.remove(); });
}
view.addEventListener('click', e => {
  const h = e.target.closest('[data-fav]');
  if (h) { e.stopPropagation(); const it = JSON.parse(h.dataset.fav); const on = toggleFav(it); h.classList.toggle('on', on); h.setAttribute('aria-label', (on ? 'Remove from' : 'Add to') + ' favourites'); return; }
  const fb = e.target.closest('[data-favbtn]');
  if (fb) { const it = JSON.parse(fb.dataset.favbtn); const on = toggleFav(it); fb.classList.toggle('on', on); fb.querySelector('span').textContent = on ? 'Saved' : 'Save to favourites'; return; }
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
  ({ upcoming: vUpcoming, search: vSearch, saved: vSaved, settings: vSettings, movie: () => vMovie(+b), tv: () => vTv(+b), person: () => vPerson(+b) }[a] || vUpcoming)();
  requestAnimationFrame(() => window.scrollTo(0, scrollPos[h] || 0));
}
window.addEventListener('hashchange', route);
route();
if ('serviceWorker' in navigator) navigator.serviceWorker.register('sw.js').catch(() => {});
})();
