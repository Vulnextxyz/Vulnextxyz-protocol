import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { decode, encode, bbox, resize, trace } from './png.mjs';

export const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const LOGO_MARK = 'brand/LOGO VULNEXT PNG...png'; // transparent white mark
export const LOGO_TILE = 'brand/LOGO VULNEXT PNG.png';   // opaque gradient tile
export const STATES = ['stated', 'absent', 'unconfirmed'];
// Official X mark, and the GitHub mark from Octicons (mark-github-16).
const ICONS = {
  x: ['0 0 24 24', 'M18.901 1.153h3.68l-8.04 9.19L24 22.846h-7.406l-5.8-7.584-6.638 7.584H.474l8.6-9.83L0 1.154h7.594l5.243 6.932ZM17.61 20.644h2.039L6.486 3.24H4.298Z'],
  github: ['0 0 16 16', 'M8 0c4.42 0 8 3.58 8 8a8.013 8.013 0 0 1-5.45 7.59c-.4.08-.55-.17-.55-.38 0-.27.01-1.13.01-2.2 0-.75-.25-1.23-.54-1.48 1.78-.2 3.65-.88 3.65-3.95 0-.88-.31-1.59-.82-2.15.08-.2.36-1.02-.08-2.12 0 0-.67-.22-2.2.82-.64-.18-1.32-.27-2-.27-.68 0-1.36.09-2 .27-1.53-1.03-2.2-.82-2.2-.82-.44 1.1-.16 1.92-.08 2.12-.51.56-.82 1.28-.82 2.15 0 3.06 1.86 3.75 3.64 3.95-.23.2-.44.55-.51 1.07-.46.21-1.61.55-2.33-.66-.15-.24-.6-.83-1.23-.82-.67.01-.27.38.01.53.34.19.73.9.82 1.13.16.45.68 1.31 2.69.94 0 .67.01 1.3.01 1.49 0 .21-.15.45-.55.38A7.995 7.995 0 0 1 0 8c0-4.42 3.58-8 8-8Z'],
};

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export const readRegister = () => JSON.parse(fs.readFileSync(path.join(ROOT, 'register.json'), 'utf8'));

export function validate(register) {
  const errors = [];
  for (const [key, r] of Object.entries(register.records)) {
    if (!STATES.includes(r.state)) errors.push(`${key}: unknown state ${r.state}`);
    if (r.state !== 'stated' && ('value' in r || 'url' in r)) errors.push(`${key}: ${r.state} record carries value or url`);
    if (r.state === 'stated' && r.value === undefined && r.url === undefined) errors.push(`${key}: stated record is empty`);
  }
  const ca = register.records.ca;
  if (ca?.state === 'stated' && !/^0x[0-9a-f]{40}$/.test(ca.value)) errors.push('ca: value must be 0x + 40 lowercase hex');
  return errors;
}

// Link rule: the URL is stored, the handle is derived, no href unless stated.
function social(records) {
  return ['x', 'github'].map((key) => {
    const r = records[key], [box, d] = ICONS[key];
    const svg = `<svg viewBox="${box}" aria-hidden="true"><path d="${d}"/></svg>`;
    if (r.state !== 'stated') return `<span class="social-link social-link--inert" data-social="${key}" role="img" aria-label="${esc(r.label)} pending">${svg}</span>`;
    const handle = new URL(r.url).pathname.split('/').filter(Boolean)[0] ?? '';
    return `<a class="social-link" data-social="${key}" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer" aria-label="${esc(`${r.label} ${handle}`.trim())}">${svg}</a>`;
  }).join('');
}

function caSlot({ ca }) {
  if (ca.state !== 'stated') return '<div class="ca" data-ca="pending"><span class="ca__label">CA</span><span class="ca__value">pending</span></div>';
  const v = esc(ca.value);
  return `<button type="button" class="ca" data-ca="stated" data-copy="${v}" aria-label="Copy CA ${v}"><span class="ca__label">CA</span><code class="ca__value"><span class="half">${v.slice(0, 21)}</span><span class="half">${v.slice(21)}</span></code><span class="ca__feedback" role="status">Copy</span></button>`;
}

function tokenCa({ ca }) {
  return ca.state === 'stated'
    ? `<code>${esc(ca.value)}</code><p class="token-ca__warning">Trust that exact string, nothing else. Lookalike tickers are not ours.</p>`
    : '<span class="pending">CA pending</span><p class="token-ca__warning">No token of ours exists on any venue until a string appears here.</p>';
}

function ownRow({ ca }) {
  const stated = ca.state === 'stated';
  const cell = (k, label) => `<span class="cell" data-f="${k}" data-k="${label}">· · · · ·</span>`;
  return `<li class="mrow mrow--own" data-own="${stated ? 'stated' : 'pending'}"><span class="mrow__rank">1</span><span class="logo logo--brand"><img src="assets/vulnext-mark.png" alt="Vulnext logo"></span><span class="mrow__id"><span class="mrow__sym">VULNEXT</span><span class="mrow__name">${stated ? 'Loading' : 'Pending'}</span></span>${cell('price', 'Price')}${cell('change', '24h')}${cell('volume', 'Volume')}${cell('liquidity', 'Liquidity')}</li>`;
}

function favicon(mark, tokens) {
  const color = (name) => tokens.match(new RegExp(name + ':\\s*(#[0-9a-f]{6})'))[1];
  const grid = resize(mark, bbox(mark), 256), scale = 28 / 256, dy = (32 - grid.h * scale) / 2;
  const d = trace(grid, 0.8).map((l) => 'M' + l.map(([x, y]) => `${(2 + x * scale).toFixed(2)} ${(dy + y * scale).toFixed(2)}`).join('L') + 'Z').join('');
  return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32" width="32" height="32"><rect width="32" height="32" rx="6" fill="${color('--c-void')}"/><path fill="${color('--c-mark')}" fill-rule="evenodd" d="${d}"/></svg>\n`;
}

// Closing backdrop: our own interfering sine lines, with three of them carrying a travelling dot.
function ctaWave() {
  const line = (k) => 'M' + Array.from({ length: 41 }, (_, i) => {
    const x = -480 + i * 84;
    const y = 240 + k * 52 + Math.sin(x / 290 + k * 0.42) * (150 - k * 6) + Math.sin(x / 130 - k * 0.3) * 28;
    return `${x} ${y.toFixed(1)}`;
  }).join('L');
  const lines = Array.from({ length: 13 }, (_, k) => `<path class="wave" d="${line(k)}" opacity="${(0.9 - k * 0.055).toFixed(2)}"/>`).join('');
  const dots = [[2, 16, 0], [6, 19, 4], [9, 23, 9]].map(([k, dur, delay]) => `<g style="--flow-duration:${dur}s;--flow-delay:${delay}s"><path class="flow-dot flow-halo" pathLength="100" d="${line(k)}"/><path class="flow-dot" pathLength="100" d="${line(k)}"/></g>`).join('');
  return `<svg class="cta__wave" viewBox="0 0 2400 1000" aria-hidden="true" preserveAspectRatio="xMidYMax slice">${lines}${dots}</svg>`;
}

export function render(register) {
  const records = register.records;
  const template = fs.readFileSync(path.join(ROOT, 'src/index.html'), 'utf8');
  // the client copy of the register carries no dates or sources
  const client = Object.fromEntries(Object.entries(records).map(([k, { state, value, url, label }]) => [k, { state, label, ...(state === 'stated' && { value, url }) }]));
  const status = (r) => (r.state === 'stated' ? esc(typeof r.value === 'string' ? r.value : r.url) : '<span class="pending">pending</span>');
  const slots = {
    CTA_WAVE: ctaWave(),
    SOCIAL: social(records),
    CA_SLOT: caSlot(records),
    TOKEN_CA: tokenCa(records),
    OWN_ROW: ownRow(records),
    PENDING_APP: records.app.state === 'stated'
      ? `<a class="button button--light chamfer" href="${esc(records.app.url)}">Launch</a>`
      : `<span class="pending">${esc(records.app.label)} pending</span>`,
    PENDING_ROWS: ['bounty_cap', 'fees', 'escrow', 'audit', 'tokenomics'].map((k) => `<div><dt>${esc(records[k].label)}</dt><dd>${status(records[k])}</dd></div>`).join(''),
    FOOTER_PENDING: ['attestation', 'explorer', 'app'].map((k) => `<li>${esc(records[k].label)} ${status(records[k])}</li>`).join(''),
    DOMAIN: esc(records.domain.value),
    REGISTER: JSON.stringify({ records: client }).replace(/</g, '\\u003c'),
  };
  return template.replace(/\{\{(\w+)\}\}/g, (_, k) => { if (!(k in slots)) throw new Error('unknown slot ' + k); return slots[k]; });
}

export function build({ register = readRegister(), outDir = path.join(ROOT, 'dist') } = {}) {
  const errors = validate(register);
  if (errors.length) throw new Error('register invalid:\n  ' + errors.join('\n  '));
  const html = render(register);
  const assets = path.join(outDir, 'assets');
  fs.rmSync(outDir, { recursive: true, force: true });
  fs.mkdirSync(assets, { recursive: true });
  fs.writeFileSync(path.join(outDir, 'index.html'), html);
  for (const f of ['tokens.css', 'styles.css', 'app.js', 'market.js']) fs.copyFileSync(path.join(ROOT, 'src', f), path.join(assets, f));

  // logo: explicit copies of the brand files, plus a cropped premultiplied resize for small sizes
  fs.copyFileSync(path.join(ROOT, LOGO_MARK), path.join(assets, 'vulnext-logo.png'));
  fs.copyFileSync(path.join(ROOT, LOGO_TILE), path.join(assets, 'vulnext-logo-tile.png'));
  const mark = decode(path.join(ROOT, LOGO_MARK));
  fs.writeFileSync(path.join(assets, 'vulnext-mark.png'), encode(resize(mark, bbox(mark), 320)));
  fs.writeFileSync(path.join(assets, 'favicon.svg'), favicon(mark, fs.readFileSync(path.join(ROOT, 'src/tokens.css'), 'utf8')));
  return outDir;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log('built', path.relative(ROOT, build()));
}
