(() => {
  const { records } = JSON.parse(document.getElementById('register').textContent);
  const source = records.market_source;
  const caRecord = records.ca;
  const board = document.getElementById('board');
  const note = document.getElementById('board-note');
  const ticker = document.getElementById('ticker');
  const pills = [...document.querySelectorAll('.status-pill')];
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const POLL = 60000, ROWS = 9;
  const ca = caRecord.state === 'stated' ? caRecord.value : null; // gates row #1 only, never the feed

  const setStatus = (status, text) => pills.forEach((p) => {
    p.dataset.status = status;
    p.querySelector('[data-status-text]').textContent = text;
  });
  if (source.state !== 'stated') { setStatus('error', 'Feed pending'); note.textContent = 'Market source pending.'; return; }

  const DASH = '—';
  const num = (v) => (v === null || v === undefined || v === '' || !Number.isFinite(Number(v)) ? null : Number(v));
  const price = (v) => {
    if (v === null) return DASH;
    if (v >= 1) return '$' + v.toLocaleString('en-US', { maximumFractionDigits: 2 });
    if (v >= 0.001) return '$' + v.toFixed(5);
    return '$' + v.toLocaleString('en-US', { maximumSignificantDigits: 4, maximumFractionDigits: 20 });
  };
  const money = (v) => (v === null ? DASH : '$' + new Intl.NumberFormat('en-US', { notation: 'compact', maximumFractionDigits: 2 }).format(v));
  const pct = (v) => (v === null ? DASH : (v > 0 ? '▲ ' : v < 0 ? '▼ ' : '') + Math.abs(v).toFixed(2) + '%');
  const FORMAT = { price, change: pct, volume: money, liquidity: money };
  const LABEL = { price: 'Price', change: '24h', volume: 'Volume', liquidity: 'Liquidity' };

  const el = (tag, cls, text) => { const n = document.createElement(tag); if (cls) n.className = cls; if (text !== undefined) n.textContent = text; return n; };

  function logoNode(token, brand) {
    const box = el('span', 'logo' + (brand ? ' logo--brand' : ''));
    const letter = () => { box.textContent = (token.symbol || '?').charAt(0).toUpperCase(); };
    const url = brand ? 'assets/vulnext-mark.png' : token.image;
    if (!url || !/^(https:\/\/|assets\/)/.test(url) || url.includes('missing')) { letter(); return box; }
    const img = el('img'); img.alt = brand ? 'Vulnext logo' : ''; img.referrerPolicy = 'no-referrer';
    img.onerror = letter; img.src = url; box.appendChild(img);
    return box;
  }

  function makeRow(rank) {
    const li = el('li', 'mrow spot');
    li.append(el('span', 'mrow__rank', String(rank)), el('span', 'logo'), el('span', 'mrow__id'));
    li.lastChild.append(el('span', 'mrow__sym'), el('span', 'mrow__name'));
    for (const k of Object.keys(FORMAT)) { const c = el('span', 'cell'); c.dataset.f = k; c.dataset.k = LABEL[k]; li.append(c); }
    return li;
  }

  function countTo(cell, key, to) {
    const from = cell._v;
    cell._v = to;
    cell.classList.toggle('is-down', key === 'change' && to !== null && to < 0);
    cancelAnimationFrame(cell._raf);
    if (reduced || to === null || from === to || document.hidden) { cell.textContent = FORMAT[key](to); return; }
    if (from !== undefined && from !== null) { cell.classList.remove('flash'); void cell.offsetWidth; cell.classList.add('flash'); }
    const a = from ?? 0, t0 = performance.now();
    const step = (now) => {
      const t = Math.min(1, Math.max(0, (now - t0) / 800)), e = 1 - (1 - t) ** 3;
      cell.textContent = FORMAT[key](t === 1 ? to : a + (to - a) * e);
      if (t < 1) cell._raf = requestAnimationFrame(step);
    };
    cell._raf = requestAnimationFrame(step);
  }

  function fill(li, data, brand) {
    const id = data.token.symbol + '|' + data.id;
    if (li.dataset.id !== id) {
      li.dataset.id = id;
      li.querySelector('.logo').replaceWith(logoNode(data.token, brand));
      li.querySelectorAll('.cell').forEach((c) => { c._v = undefined; });
    }
    li.querySelector('.mrow__sym').textContent = data.token.symbol + (data.quote ? ' / ' + data.quote : '');
    li.querySelector('.mrow__name').textContent = data.token.name;
    li.querySelectorAll('.cell').forEach((c) => countTo(c, c.dataset.f, data[c.dataset.f]));
  }

  function parse(json, wanted) {
    const tokens = new Map((json.included || []).filter((i) => i.type === 'token').map((i) => [i.id, i.attributes]));
    return (json.data || []).map((pool) => {
      const a = pool.attributes;
      const baseId = pool.relationships.base_token.data.id, quoteId = pool.relationships.quote_token.data.id;
      const asQuote = Boolean(wanted) && quoteId.toLowerCase() === wanted && baseId.toLowerCase() !== wanted;
      const t = tokens.get(asQuote ? quoteId : baseId) || {};
      const q = tokens.get(asQuote ? baseId : quoteId) || {};
      return {
        id: pool.id, baseId: baseId.toLowerCase(), quoteId: quoteId.toLowerCase(),
        token: { symbol: t.symbol || a.name, name: t.name || a.name, image: t.image_url },
        quote: q.symbol || '',
        price: num(asQuote ? a.quote_token_price_usd : a.base_token_price_usd),
        change: asQuote ? null : num(a.price_change_percentage?.h24), // the field describes the base token
        volume: num(a.volume_usd?.h24),
        liquidity: num(a.reserve_in_usd),
      };
    });
  }

  async function api(path) {
    const ctl = new AbortController(), timer = setTimeout(() => ctl.abort(), 12000);
    try {
      const res = await fetch(source.url + path, { headers: { accept: 'application/json' }, signal: ctl.signal });
      if (!res.ok) throw new Error('HTTP ' + res.status);
      return await res.json();
    } finally { clearTimeout(timer); }
  }

  // The slug is found at runtime. It is remembered for the tab, and a failed scan resumes where it
  // stopped, because the free tier rate limit (answered without CORS headers) is easy to exhaust.
  const SLUG_KEY = 'vulnext.network';
  let slug = null, nextPage = 1;
  try { slug = sessionStorage.getItem(SLUG_KEY); } catch { slug = null; }
  async function discover() {
    while (!slug && nextPage <= 6) {
      const hit = (await api('/networks?page=' + nextPage)).data?.find((n) => n.id === 'robinhood');
      nextPage++;
      if (hit) { slug = hit.id; try { sessionStorage.setItem(SLUG_KEY, slug); } catch { /* storage blocked */ } }
    }
    if (!slug) { nextPage = 1; throw new Error('network not listed'); }
    return slug;
  }

  const ownRow = board.querySelector('.mrow--own');
  const clearPlaceholders = () => board.querySelectorAll('.mrow--skeleton, .mrow--empty').forEach((n) => n.remove());
  for (let i = 0; i < ROWS; i++) {
    const li = el('li', 'mrow mrow--skeleton');
    li.setAttribute('aria-hidden', 'true');
    for (let k = 0; k < 7; k++) li.append(el('span', k > 2 ? 'cell skeleton' : 'skeleton'));
    board.append(li);
  }

  let rows = [], loaded = false;
  function renderTrending(list) {
    const mine = ca ? 'robinhood_' + ca : null;
    const shown = list.filter((p) => p.baseId !== mine && p.quoteId !== mine).slice(0, ROWS);
    clearPlaceholders();
    while (rows.length < shown.length) {
      const li = makeRow(rows.length + 2);
      li.classList.add('fade-in'); li.style.setProperty('--i', rows.length);
      // drop the entrance class afterwards so a later flash or hover is unaffected
      li.addEventListener('animationend', (e) => { if (e.animationName === 'fade-in') li.classList.remove('fade-in'); });
      rows.push(li); board.append(li);
    }
    while (rows.length > shown.length) rows.pop().remove();
    shown.forEach((p, i) => fill(rows[i], p));
    loaded = true;
    renderTicker(list.slice(0, 10));
  }

  function renderTicker(list) {
    const items = () => list.map((p) => {
      const s = el('span'); s.append(el('b', '', p.token.symbol), ' ' + price(p.price) + ' ' + pct(p.change)); return s;
    });
    const copy = items();
    copy.forEach((s) => s.setAttribute('aria-hidden', 'true'));
    // keep the running animation: swap the children, not the track
    ticker.replaceChildren(...items(), ...(reduced ? [] : copy));
  }

  function renderOwnMissing(label) {
    fill(ownRow, { id: label, token: { symbol: 'VULNEXT', name: label }, quote: '', price: null, change: null, volume: null, liquidity: null }, true);
  }

  async function loadOwn(net) {
    if (!ca) return true; // absent branch: the static placeholder stays, non-clickable
    try {
      const json = await api(`/networks/${net}/tokens/${ca}/pools?include=base_token,quote_token&page=1`);
      console.log('[VULNEXT] own token raw response', json);
      const pools = parse(json, 'robinhood_' + ca).sort((a, b) => (b.volume ?? -1) - (a.volume ?? -1));
      console.log('[VULNEXT] own pool candidates', pools);
      if (!pools.length) { if (!ownRow.dataset.good) renderOwnMissing('No pool listed yet'); return true; }
      ownRow.dataset.good = '1';
      fill(ownRow, pools[0], true);
      return true;
    } catch (err) {
      console.log('[VULNEXT] own token raw response', String(err));
      if (!ownRow.dataset.good) renderOwnMissing('Source unavailable');
      return false;
    }
  }

  async function loadTrending(net) {
    const list = parse(await api(`/networks/${net}/trending_pools?include=base_token,quote_token&page=1`));
    if (!list.length) throw new Error('empty response');
    renderTrending(list);
  }

  function renderFailure() {
    setStatus('error', loaded ? 'Feed retrying' : 'Feed offline');
    note.textContent = loaded ? 'Source unreachable. Showing the last good figures.' : 'Source unreachable. Retrying.';
    if (loaded) return;
    clearPlaceholders();
    if (ca && !ownRow.dataset.good) renderOwnMissing('Source unavailable');
    const li = makeRow(2); li.classList.add('mrow--empty');
    fill(li, { id: 'none', token: { symbol: DASH, name: 'Source unavailable' }, quote: '', price: null, change: null, volume: null, liquidity: null });
    board.append(li);
    ticker.replaceChildren(el('span', '', DASH + ' feed unavailable'));
  }

  let timer, failures = 0, busy = false;
  async function tick() {
    if (busy || document.hidden) return;
    busy = true; clearTimeout(timer);
    let ok = false;
    try {
      const net = await discover();
      const [trending, own] = await Promise.allSettled([loadTrending(net), loadOwn(net)]);
      if (trending.status === 'rejected') throw trending.reason;
      ok = own.status === 'fulfilled' && own.value;
      note.textContent = '';
      setStatus('live', 'Feed live');
    } catch (err) {
      console.warn('[VULNEXT] market fetch failed', err.message);
      renderFailure();
    } finally {
      busy = false;
      failures = ok ? 0 : failures + 1;
      clearTimeout(timer);
      if (!document.hidden) timer = setTimeout(tick, ok ? POLL : Math.min(POLL, 2000 * 2 ** (failures - 1)));
    }
  }

  document.addEventListener('visibilitychange', () => {
    if (document.hidden) clearTimeout(timer);
    else tick();
  });
  tick();
})();
