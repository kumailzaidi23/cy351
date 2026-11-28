#!/usr/bin/env node
// Runs every proof of concept against the stack at FINORA_BASE and records the result.
//   node poc/run-pocs.mjs vulnerable        -> poc/results/vulnerable.json
//   node poc/run-pocs.mjs hardened          -> poc/results/hardened.json
// Start from a fresh database (docker compose down -v && docker compose up -d --build):
// several findings move money and expect the seed balances.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { BASE } from './lib.mjs';
import { findingsA } from './findings-a.mjs';
import { findingsB } from './findings-b.mjs';

const label = process.argv[2] ?? 'run';
const only = process.argv[3]?.split(',');
const all = [...findingsA, ...findingsB].filter((f) => !only || only.includes(f.id));
const results = [];

for (const f of all) {
  const t0 = Date.now();
  let r;
  try {
    r = await f.run();
  } catch (err) {
    r = { exploited: false, evidence: { error: String(err.message ?? err) } };
  }
  const row = { id: f.id, title: f.title, result: r.exploited ? 'EXPLOITED' : 'BLOCKED', seconds: (Date.now() - t0) / 1000, evidence: r.evidence };
  results.push(row);
  console.log(`${row.result.padEnd(9)} ${f.id.padEnd(4)} ${f.title}`);
  console.log(`          ${JSON.stringify(r.evidence).slice(0, 400)}`);
}

const dir = path.join(path.dirname(fileURLToPath(import.meta.url)), 'results');
fs.mkdirSync(dir, { recursive: true });
fs.writeFileSync(path.join(dir, `${label}.json`), JSON.stringify({ label, base: BASE, ranAt: new Date().toISOString(), results }, null, 2));
console.log(`\n${results.filter((r) => r.result === 'EXPLOITED').length}/${results.length} exploited -> poc/results/${label}.json`);
