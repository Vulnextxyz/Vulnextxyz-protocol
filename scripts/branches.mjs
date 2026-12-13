import fs from 'node:fs';
import path from 'node:path';
import { ROOT, build, readRegister } from './build.mjs';
import { load } from './gate.mjs';

// Test-only address (an existing token on the network). It is never written to register.json.
export const FIXTURE = '0x39dbed3a2bd333467115de45665cc57f813c4571';
export const TMP = path.join(ROOT, '.tmp');

export function branch(state) {
  const register = readRegister();
  const { label, recorded } = register.records.ca; // read at runtime: works whatever the file says today
  register.records.ca = state === 'stated' ? { state, label, recorded, value: FIXTURE } : { state, label, recorded };
  const outDir = path.join(TMP, state);
  build({ register, outDir });
  return load({ distDir: outDir, register });
}

export const cleanup = () => fs.rmSync(TMP, { recursive: true, force: true });
