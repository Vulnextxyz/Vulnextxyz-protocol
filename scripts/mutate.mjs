// Each mutation breaks one rule and the gate must notice. Anchors never depend on the current record state.
import { CHECKS, runGate } from './gate.mjs';
import { branch, cleanup, FIXTURE } from './branches.mjs';

const inject = (b, html) => { b.dist['index.html'] = b.dist['index.html'].replace('</main>', `${html}</main>`); };
const inertKey = (b) => Object.keys(b.register.records).find((k) => b.register.records[k].state !== 'stated');

const MUTATIONS = {
  'register states are known': (b) => { b.register.records.ca.state = 'maybe'; },
  'inert records carry no value or url': (b) => { b.register.records[inertKey(b)].url = 'https://example.invalid'; },
  'CA is lowercase EVM hex when stated': (b) => { b.register.records.ca = { state: 'stated', value: '0xABC' }; },
  'required dist files exist': (b) => { delete b.dist['assets/vulnext-mark.png']; },
  'logo in dist is the brand file and is referenced': (b) => { b.dist['assets/vulnext-logo.png'] = Buffer.from('x'); },
  'every local reference resolves': (b) => inject(b, '<img src="assets/missing.png" alt="">'),
  'favicon is 32x32 SVG without bad comments': (b) => { b.dist['assets/favicon.svg'] += '<!-- a -- b -->'; },
  'no link without a stated record': (b) => inject(b, '<a href="https://example.invalid">link</a>'),
  'both social icons in the header, state-true': (b) => { b.dist['index.html'] = b.dist['index.html'].replace(/data-social="x"/g, 'data-social="gone"'); },
  'CA slot sits in the header and matches state': (b) => {
    const r = b.register.records.ca;
    b.register.records.ca = r.state === 'stated' ? { state: 'absent' } : { state: 'stated', value: FIXTURE };
  },
  'own token row is row 1 and matches state': (b) => { b.dist['index.html'] = b.dist['index.html'].replace('mrow--own', 'mrow--other'); },
  'addresses match a stated record': (b) => inject(b, `<p>0x${'1'.repeat(40)}</p>`),
  'colour literals live only in tokens.css': (b) => { b.dist['assets/styles.css'] += '\n.z{color:#123456}'; },
  'favicon colours come from tokens': (b) => { b.dist['assets/favicon.svg'] = b.dist['assets/favicon.svg'].replace('<path ', '<path stroke="#123456" '); },
  'no ch units': (b) => { b.dist['assets/styles.css'] += '\n.z{max-width:40ch}'; },
  'no dates or clock strings on the page': (b) => inject(b, '<p>as of 2026-01-02</p>'),
  'no two-word phrase shared with the reference': (b) => inject(b, `<p>${Buffer.from('c21hcnQgY29udHJhY3Q=', 'base64')}</p>`),
  'network slug is never the wrong one': (b) => { b.dist['assets/market.js'] += `\n// ${'robinhood'}_chain`; },
  'reduced motion is handled in CSS and JS': (b) => { b.dist['assets/app.js'] = b.dist['assets/app.js'].replace(/prefers-reduced-motion/g, 'x'); },
  'repo hygiene: no assistant files or attribution': (b) => { b.tree.push('CLAUDE.md'); },
  'repo documents are complete': (b) => { b.docs.LICENSE = ''; },
};

let caught = 0, total = 0;
for (const state of ['absent', 'stated']) {
  const clean = branch(state);
  for (const name of Object.keys(CHECKS)) {
    total++;
    const bundle = { register: structuredClone(clean.register), dist: { ...clean.dist }, docs: { ...clean.docs }, tree: [...clean.tree] };
    MUTATIONS[name]?.(bundle);
    if (MUTATIONS[name] && runGate(bundle).find((r) => r.name === name).problems.length) caught++;
    else console.log(`SURVIVED (CA ${state}): ${name}`);
  }
}
cleanup();
console.log(`${caught}/${total} mutations caught`);
process.exitCode = caught === total ? 0 : 1;
