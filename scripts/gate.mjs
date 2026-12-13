import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { ROOT, LOGO_MARK, LOGO_TILE, STATES, readRegister } from './build.mjs';
import { segments, bigrams, hash } from './copy.mjs';

const TEXT = /\.(html|css|js|svg|json|md)$/;
// Names that must be written as they are.
const PROPER = new Set(['robinhood chain', 'intel tdx']);

const read = (f) => fs.readFileSync(path.join(ROOT, f), 'utf8');
function walk(dir, base = dir) {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => (e.isDirectory() ? walk(path.join(dir, e.name), base) : [path.relative(base, path.join(dir, e.name)).replace(/\\/g, '/')]));
}

export function load({ distDir = path.join(ROOT, 'dist'), register = readRegister() } = {}) {
  const dist = {};
  for (const f of walk(distDir)) dist[f] = TEXT.test(f) ? fs.readFileSync(path.join(distDir, f), 'utf8') : fs.readFileSync(path.join(distDir, f));
  const docs = {};
  for (const f of ['README.md', 'docs/whitepaper.md', 'LICENSE']) docs[f] = fs.existsSync(path.join(ROOT, f)) ? read(f) : '';
  const skip = /^(brand|reference|dist|\.tmp|node_modules|\.git)$/;
  const tree = fs.readdirSync(ROOT).filter((n) => !skip.test(n)).flatMap((n) => (fs.statSync(path.join(ROOT, n)).isDirectory() ? [n, ...walk(path.join(ROOT, n)).map((f) => `${n}/${f}`)] : [n]));
  return { register: structuredClone(register), dist, docs, tree };
}

const externalHrefs = (html) => [...html.matchAll(/<a\b[^>]*\shref="(https?:[^"]*)"/g)].map((m) => m[1]);
const textFiles = (b) => Object.entries(b.dist).filter(([f]) => TEXT.test(f));
const readable = (b) => {
  const js = ['assets/app.js', 'assets/market.js'].flatMap((f) => [...(b.dist[f] || '').matchAll(/'([A-Z][^'\n]*)'|`([A-Z][^`\n]*)`/g)].map((m) => m[1] || m[2]));
  return [...segments(b.dist['index.html']), ...js];
};

export const CHECKS = {
  'register states are known': (b) => Object.entries(b.register.records).filter(([, r]) => !STATES.includes(r.state)).map(([k]) => k),
  'inert records carry no value or url': (b) => Object.entries(b.register.records).filter(([, r]) => r.state !== 'stated' && ('value' in r || 'url' in r)).map(([k]) => k),
  'CA is lowercase EVM hex when stated': (b) => {
    const ca = b.register.records.ca;
    return ca.state === 'stated' && !/^0x[0-9a-f]{40}$/.test(ca.value) ? [String(ca.value)] : [];
  },
  'required dist files exist': (b) => ['index.html', 'assets/tokens.css', 'assets/styles.css', 'assets/app.js', 'assets/market.js', 'assets/favicon.svg', 'assets/vulnext-logo.png', 'assets/vulnext-logo-tile.png', 'assets/vulnext-mark.png'].filter((f) => !b.dist[f]),
  'logo in dist is the brand file and is referenced': (b) => {
    const bad = [];
    for (const [out, src] of [['assets/vulnext-logo.png', LOGO_MARK], ['assets/vulnext-logo-tile.png', LOGO_TILE]]) {
      if (!b.dist[out] || !b.dist[out].equals(fs.readFileSync(path.join(ROOT, src)))) bad.push(out + ' differs from brand/');
      if (!b.dist['index.html'].includes(`"${out}"`)) bad.push(out + ' not referenced');
    }
    return bad;
  },
  'every local reference resolves': (b) => [...b.dist['index.html'].matchAll(/(?:src|href)="(assets\/[^"]+)"/g)].map((m) => m[1]).filter((f) => !b.dist[f]),
  'favicon is 32x32 SVG without bad comments': (b) => {
    const s = b.dist['assets/favicon.svg'] || '';
    return [!/viewBox="0 0 32 32"/.test(s) && 'viewBox', !/<path /.test(s) && 'no trace', [...s.matchAll(/<!--([\s\S]*?)-->/g)].some((m) => m[1].includes('--')) && 'double hyphen'].filter(Boolean);
  },
  'no link without a stated record': (b) => {
    const stated = new Set(Object.values(b.register.records).filter((r) => r.state === 'stated' && r.url).map((r) => r.url));
    return externalHrefs(b.dist['index.html']).filter((u) => !stated.has(u));
  },
  'both social icons in the header, state-true': (b) => {
    const header = b.dist['index.html'].split('</header>')[0];
    return ['x', 'github'].filter((k) => {
      const m = header.match(new RegExp(`<(a|span) class="social-link[^"]*" data-social="${k}"[^>]*>([\\s\\S]*?)</\\1>`));
      if (!m || m[2].replace(/<[^>]*>/g, '').trim()) return true; // missing, or carries a text label
      return b.register.records[k].state === 'stated' ? m[1] !== 'a' : m[1] !== 'span' || /href=/.test(m[0]);
    });
  },
  'CA slot sits in the header and matches state': (b) => {
    const header = b.dist['index.html'].split('</header>')[0], ca = b.register.records.ca;
    if (ca.state === 'stated') return header.includes(`data-copy="${ca.value}"`) ? [] : ['stated CA missing'];
    return header.includes('data-ca="pending"') && !/data-copy=/.test(b.dist['index.html']) ? [] : ['pending slot not inert'];
  },
  'own token row is row 1 and matches state': (b) => {
    const board = b.dist['index.html'].match(/<ol class="board" id="board">([\s\S]*?)<\/ol>/)?.[1] || '';
    const want = b.register.records.ca.state === 'stated' ? 'stated' : 'pending';
    return [
      !board.startsWith(`<li class="mrow mrow--own" data-own="${want}">`) && 'row 1 missing or wrong state',
      !board.includes('assets/vulnext-mark.png') && 'no brand logo',
      /<a\b|href=/.test(board) && 'row is linked',
    ].filter(Boolean);
  },
  'addresses match a stated record': (b) => {
    const known = new Set(Object.values(b.register.records).filter((r) => r.state === 'stated').flatMap((r) => JSON.stringify([r.value, r.url]).match(/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g) || []));
    return textFiles(b).flatMap(([f, s]) => (s.match(/0x[0-9a-fA-F]{40}(?![0-9a-fA-F])/g) || []).filter((a) => !known.has(a)).map((a) => `${f}: ${a}`));
  },
  'colour literals live only in tokens.css': (b) => textFiles(b).filter(([f]) => !['assets/tokens.css', 'assets/favicon.svg'].includes(f)).flatMap(([f, s]) => {
    const clean = s.replace(/<script type="application\/json"[\s\S]*?<\/script>/, '').replace(/&#\d+;/g, '').replace(/href="#[\w-]*"/g, '');
    return (clean.match(/#(?:[0-9a-fA-F]{8}|[0-9a-fA-F]{6}|[0-9a-fA-F]{3,4})(?![\w-])|\b(?:rgb|hsl)a?\(/g) || []).map((m) => `${f}: ${m}`);
  }),
  'favicon colours come from tokens': (b) => (b.dist['assets/favicon.svg'].match(/#[0-9a-f]{6}/g) || []).filter((c) => !b.dist['assets/tokens.css'].includes(c)),
  'no ch units': (b) => textFiles(b).filter(([f]) => f.endsWith('.css') || f.endsWith('.html')).flatMap(([f, s]) => (s.match(/[\s:(,]\d*\.?\d+ch(?![\w-])/g) || []).map((m) => `${f}: ${m.trim()}`)),
  'no dates or clock strings on the page': (b) => readable(b).filter((s) => /\b20\d\d\b|\b\d{1,2}[/.-]\d{1,2}[/.-]\d{2,4}\b|\b\d{1,2}:\d{2}\b|\bas of\b|\bchecked\b|\b(?:jan|feb|mar|apr|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.? \d{1,4}\b/i.test(s)),
  'no two-word phrase shared with the reference': (b) => {
    const banned = new Set(JSON.parse(read('scripts/reference-bigrams.json')));
    const docs = Object.entries(b.docs).filter(([f]) => f !== 'LICENSE').flatMap(([, s]) => s.replace(/[#*`|>\[\]()-]/g, ' ').split('\n'));
    return [...bigrams([...readable(b), ...docs])].filter((g) => !PROPER.has(g) && banned.has(hash(g)));
  },
  'network slug is never the wrong one': (b) => textFiles(b).filter(([, s]) => s.includes('robinhood' + '_chain')).map(([f]) => f),
  'reduced motion is handled in CSS and JS': (b) => ['assets/styles.css', 'assets/app.js', 'assets/market.js'].filter((f) => !/prefers-reduced-motion/.test(b.dist[f] || '')),
  'repo hygiene: no assistant files or attribution': (b) => [
    ...b.tree.filter((f) => /(^|\/)(CLAUDE\.md|\.claude)(\/|$)/i.test(f)),
    ...Object.entries({ ...b.docs, ...Object.fromEntries(textFiles(b)) }).filter(([, s]) => new RegExp(['clau' + 'de', 'anthro' + 'pic', 'co-authored' + '-by', 'generated' + ' with'].join('|'), 'i').test(s)).map(([f]) => f),
  ],
  'repo documents are complete': (b) => [
    !/vulnext\.xyz/.test(b.docs['README.md']) && 'README site',
    !/Robinhood Chain/.test(b.docs['README.md']) && 'README chain',
    !/roadmap/i.test(b.docs['docs/whitepaper.md']) && 'whitepaper roadmap',
    !/MIT License[\s\S]*2026 VULNEXT/.test(b.docs.LICENSE) && 'LICENSE',
  ].filter(Boolean),
};

export function runGate(bundle) {
  return Object.entries(CHECKS).map(([name, check]) => {
    let problems;
    try { problems = check(bundle); } catch (err) { problems = [err.message]; }
    return { name, problems };
  });
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const results = runGate(load());
  for (const r of results) console.log(r.problems.length ? 'FAIL' : 'pass', r.name, r.problems.length ? JSON.stringify(r.problems) : '');
  const failed = results.filter((r) => r.problems.length).length;
  console.log(`${results.length - failed}/${results.length} gates passed`);
  process.exitCode = failed ? 1 : 0;
}
