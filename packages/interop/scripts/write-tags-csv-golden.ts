// SPDX-License-Identifier: GPL-3.0-only
// `pnpm --filter @ofa/interop golden:write-csv` — regenerates test/golden/tags-csv/*.csv.
import { mkdirSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('..', import.meta.url));
const server = await createServer({
  root,
  appType: 'custom',
  server: { middlewareMode: true },
  logLevel: 'error',
});
try {
  const build = (await server.ssrLoadModule('/src/tags-csv/build.ts')) as {
    buildTagsCsv: (doc: unknown, options: unknown) => string;
  };
  const mod = (await server.ssrLoadModule('/src/tags-csv/test-scenarios.ts')) as {
    tagsCsvScenarios: { name: string; doc: unknown; options: unknown }[];
  };
  const dir = new URL('../test/golden/tags-csv/', import.meta.url);
  mkdirSync(dir, { recursive: true });
  for (const s of mod.tagsCsvScenarios) {
    writeFileSync(new URL(`${s.name}.csv`, dir), build.buildTagsCsv(s.doc, s.options), 'utf8');
  }
  console.log(`wrote ${mod.tagsCsvScenarios.length} csv golden files`);
} finally {
  await server.close();
}
