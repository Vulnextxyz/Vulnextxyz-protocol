import { runGate } from './gate.mjs';
import { branch, cleanup } from './branches.mjs';

let failed = 0;
for (const state of ['absent', 'stated']) {
  const results = runGate(branch(state));
  const bad = results.filter((r) => r.problems.length);
  console.log(`CA ${state}: ${results.length - bad.length}/${results.length} gates passed`);
  for (const r of bad) console.log('  FAIL', r.name, JSON.stringify(r.problems));
  failed += bad.length;
}
if (!process.argv.includes('--keep')) cleanup();
process.exitCode = failed ? 1 : 0;
