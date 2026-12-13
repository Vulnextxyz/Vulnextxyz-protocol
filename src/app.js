(() => {
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const $ = (s, r = document) => r.querySelector(s);
  const $$ = (s, r = document) => [...r.querySelectorAll(s)];
  const once = (el, fn, threshold) => {
    if (!el) return;
    const io = new IntersectionObserver((es) => { if (es.some((e) => e.isIntersecting)) { io.disconnect(); fn(); } }, { threshold });
    io.observe(el);
  };

  // CA copy: the button exists only when the record is stated
  $$('[data-copy]').forEach((btn) => {
    let timer;
    btn.addEventListener('click', async () => {
      const out = $('.ca__feedback', btn);
      let ok = false;
      try { await navigator.clipboard.writeText(btn.dataset.copy); ok = true; }
      catch {
        const t = document.createElement('textarea');
        t.value = btn.dataset.copy; document.body.appendChild(t); t.select();
        try { ok = document.execCommand('copy'); } catch { ok = false; }
        t.remove();
      }
      out.textContent = ok ? 'Copied' : 'Failed';
      btn.classList.toggle('is-copied', ok);
      clearTimeout(timer);
      timer = setTimeout(() => { out.textContent = 'Copy'; btn.classList.remove('is-copied'); }, 2000);
    });
  });

  // anchor offset follows the real header height
  const header = $('.site-header');
  new ResizeObserver(() => document.documentElement.style.setProperty('--header-h', header.offsetHeight + 'px')).observe(header);

  // spotlight
  document.addEventListener('pointermove', (e) => {
    const el = e.target.closest?.('.spot');
    if (!el || reduced) return;
    const b = el.getBoundingClientRect();
    el.style.setProperty('--mx', `${e.clientX - b.left}px`);
    el.style.setProperty('--my', `${e.clientY - b.top}px`);
  });

  if (reduced) { $('.texture animate')?.remove(); $$('.step').forEach((s) => s.classList.add('is-on')); return; }

  // damped spring solver: samples of the step response from 0 to 1
  function spring({ stiffness = 170, damping = 20, mass = 1 } = {}) {
    const out = []; let x = 0, v = 0; const dt = 1 / 60;
    for (let i = 0; i < 180; i++) {
      v += ((-stiffness * (x - 1) - damping * v) / mass) * dt;
      x += v * dt;
      out.push(x);
      if (Math.abs(1 - x) < 0.001 && Math.abs(v) < 0.01) break;
    }
    out.push(1);
    return out;
  }
  const curve = spring();
  const frames = curve.map((p) => ({ opacity: Math.min(1, Math.max(0, p)), translate: `0 ${(1 - p) * 28}px` }));
  const duration = (curve.length / 60) * 1000;

  // scroll reveal, staggered within each batch that enters together
  const hidden = $$('[data-reveal]');
  hidden.forEach((el) => { el.style.opacity = '0'; });
  const reveal = new IntersectionObserver((entries) => {
    entries.filter((e) => e.isIntersecting).forEach((e, i) => {
      reveal.unobserve(e.target);
      e.target.animate(frames, { duration, delay: i * 90, fill: 'backwards' });
      e.target.style.opacity = '';
    });
  }, { threshold: 0.12 });
  hidden.forEach((el) => reveal.observe(el));

  once($('#steps'), () => $$('#steps .step').forEach((s, i) => setTimeout(() => s.classList.add('is-on'), 450 * i)), 0.4);
  once($('#schematic'), () => $('#schematic').classList.add('is-on'), 0.5);

  const mock = $('#mock');
  if (mock) {
    mock.classList.add('is-ready');
    once(mock, () => mock.classList.add('is-on'), 0.35);
    const lines = $$('.mock__code code', mock);
    let timer;
    new IntersectionObserver((es) => {
      const seen = es.some((e) => e.isIntersecting);
      if (seen && !timer) timer = setInterval(() => {
        for (let k = 0; k < 5; k++) {
          const l = lines[(Math.random() * lines.length) | 0], s = l.textContent, n = (Math.random() * s.length) | 0;
          l.textContent = s.slice(0, n) + '0123456789abcdef'[(Math.random() * 16) | 0] + s.slice(n + 1);
        }
      }, 90);
      if (!seen && timer) { clearInterval(timer); timer = undefined; }
    }).observe(mock);
  }

  // scroll progress + parallax (pointer and scroll)
  const bar = $('.progress'), layers = $$('[data-depth]');
  let px = 0, py = 0, queued = false;
  const paint = () => {
    queued = false;
    const max = document.documentElement.scrollHeight - innerHeight;
    bar.style.transform = `scaleX(${max > 0 ? Math.min(1, scrollY / max) : 0})`;
    for (const el of layers) {
      const d = Number(el.dataset.depth), r = el.parentElement.getBoundingClientRect();
      const s = Math.max(-1, Math.min(1, (r.top + r.height / 2 - innerHeight / 2) / innerHeight));
      el.style.translate = `${(px * d).toFixed(1)}px ${(py * d - s * d * 1.5).toFixed(1)}px`;
    }
  };
  const queue = () => { if (!queued) { queued = true; requestAnimationFrame(paint); } };
  addEventListener('scroll', queue, { passive: true });
  addEventListener('resize', queue);
  addEventListener('pointermove', (e) => { if (e.pointerType === 'mouse') { px = e.clientX / innerWidth - 0.5; py = e.clientY / innerHeight - 0.5; queue(); } });
  queue();
})();

// hero lens: a field of hex with a round window onto plain source
(() => {
  const hero = document.querySelector('.hero');
  const canvas = hero.querySelector('canvas');
  const ctx = canvas.getContext('2d');
  const reduced = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const css = getComputedStyle(document.documentElement);
  const ink = css.getPropertyValue('--c-strong').trim(), rim = css.getPropertyValue('--color-accent').trim();
  const SOURCE = [
    'contract LendingPool {', '  mapping(address => uint256) owed;', '  uint256 public totalOwed;', '',
    '  function borrow(uint256 amt) external {', '    require(health(msg.sender, amt));', '    owed[msg.sender] += amt;',
    '    asset.transfer(msg.sender, amt);', '    totalOwed += amt; // too late', '  }', '',
    '  function repay(uint256 amt) external {', '    asset.transferFrom(msg.sender, this, amt);', '    owed[msg.sender] -= amt;', '  }', '}', '',
  ];
  const HEX = '0123456789abcdef', CW = 10.2, CH = 18;
  let w = 0, h = 0, cols = 0, rows = 0, cipher = [], plain = [], visible = true, raf = 0;
  const lens = { x: 0, y: 0, tx: 0, ty: 0, r: 150 };
  let pointer = false, intro = !reduced, stamp = 0;
  const start = performance.now();
  if (!reduced) hero.classList.add('is-intro');
  setTimeout(() => hero.classList.add('is-ready'), reduced ? 0 : 2600);

  function layout() {
    const dpr = Math.min(devicePixelRatio || 1, 2);
    w = hero.clientWidth; h = hero.clientHeight;
    canvas.width = w * dpr; canvas.height = h * dpr;
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    cols = Math.ceil(w / CW) + 1; rows = Math.ceil(h / CH) + 1;
    plain = []; cipher = [];
    for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
      plain.push(SOURCE[(r + Math.floor(c / 64) * 11) % SOURCE.length][(c % 64) - 2] ?? ' ');
      cipher.push(HEX[(Math.random() * 16) | 0]);
    }
    lens.r = Math.max(110, Math.min(w, h) * 0.17);
    if (reduced) { lens.x = lens.tx = w * 0.72; lens.y = lens.ty = h * 0.45; draw(performance.now()); }
  }
  function draw(now) {
    if (intro) {
      const t = Math.min(1, (now - start) / 2200), e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      lens.tx = w * (0.15 + 0.72 * e); lens.ty = h * (0.62 - 0.18 * Math.sin(e * Math.PI));
      if (t >= 1) { intro = false; stamp = now; hero.classList.add('is-ready'); }
    } else if (!pointer && !reduced) {
      lens.tx = w * (0.68 + 0.16 * Math.sin((now / 1000) * 0.35)); lens.ty = h * (0.46 + 0.16 * Math.sin(now / 2000));
    }
    lens.x += (lens.tx - lens.x) * 0.12; lens.y += (lens.ty - lens.y) * 0.12;
    ctx.clearRect(0, 0, w, h);
    ctx.font = '13px "Chivo Mono", ui-monospace, monospace'; ctx.textBaseline = 'top'; ctx.fillStyle = ink;
    if (!reduced) for (let i = 0; i < 40; i++) cipher[(Math.random() * cipher.length) | 0] = HEX[(Math.random() * 16) | 0];
    for (let row = 0; row < rows; row++) for (let c = 0; c < cols; c++) {
      const x = c * CW, y = row * CH, i = row * cols + c;
      const d = Math.hypot(x + CW / 2 - lens.x, y + CH / 2 - lens.y);
      if (d < lens.r) {
        if (plain[i] === ' ') continue;
        const edge = d / lens.r;
        ctx.globalAlpha = edge > 0.86 ? 0.35 : 1 - edge * 0.35; ctx.fillText(plain[i], x, y);
      } else { ctx.globalAlpha = 0.11; ctx.fillText(cipher[i], x, y); }
    }
    // soft accent glow hugging the rim
    const glow = ctx.createRadialGradient(lens.x, lens.y, lens.r * 0.6, lens.x, lens.y, lens.r * 1.25);
    glow.addColorStop(0, 'transparent'); glow.addColorStop(0.8, rim); glow.addColorStop(1, 'transparent');
    ctx.globalAlpha = 0.18; ctx.fillStyle = glow;
    ctx.beginPath(); ctx.arc(lens.x, lens.y, lens.r * 1.25, 0, Math.PI * 2); ctx.fill();
    ctx.strokeStyle = rim; ctx.lineWidth = 1.5; ctx.globalAlpha = 0.85;
    ctx.beginPath(); ctx.arc(lens.x, lens.y, lens.r, 0, Math.PI * 2); ctx.stroke();
    ctx.setLineDash([2, 6]); ctx.globalAlpha = 0.45;
    ctx.beginPath(); ctx.arc(lens.x, lens.y, lens.r + 10, now / 900, now / 900 + Math.PI * 1.7); ctx.stroke(); ctx.setLineDash([]);
    if (stamp) {
      const k = Math.min(1, (now - stamp) / 700);
      if (k < 1) { ctx.globalAlpha = 1 - k; ctx.lineWidth = 3; ctx.beginPath(); ctx.arc(lens.x, lens.y, lens.r * (1.8 - 0.8 * k), 0, Math.PI * 2); ctx.stroke(); }
    }
    ctx.globalAlpha = 0.8; ctx.font = '700 10px "Chivo Mono", monospace'; ctx.fillStyle = ink; ctx.textAlign = 'center';
    ctx.fillText('UNSEALED VIEW', lens.x, lens.y + lens.r + 18); ctx.textAlign = 'left';
    ctx.globalAlpha = 1;
    if (!reduced && visible) { cancelAnimationFrame(raf); raf = requestAnimationFrame(draw); }
  }
  hero.addEventListener('pointermove', (e) => {
    if (e.pointerType !== 'mouse' || reduced) return;
    const b = hero.getBoundingClientRect();
    pointer = true; intro = false; hero.classList.add('is-ready');
    lens.tx = e.clientX - b.left; lens.ty = e.clientY - b.top;
  });
  hero.addEventListener('pointerleave', () => { pointer = false; });
  new ResizeObserver(layout).observe(hero);
  layout();
  lens.x = lens.tx = w * (reduced ? 0.72 : 0.15); lens.y = lens.ty = h * (reduced ? 0.45 : 0.62);
  new IntersectionObserver((es) => {
    visible = es[es.length - 1].isIntersecting;
    cancelAnimationFrame(raf);
    if (visible && !reduced) raf = requestAnimationFrame(draw);
  }).observe(hero);
  if (reduced) document.fonts.ready.then(() => draw(performance.now()));
})();
