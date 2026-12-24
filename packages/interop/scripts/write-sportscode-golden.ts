// SPDX-License-Identifier: GPL-3.0-only
// `pnpm --filter @ofa/interop golden:write` — regenerates test/golden/sportscode/*.xml and
// docs/samples/sportscode-sample.xml from the synthetic scenarios. Review the diff before commit.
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
  const build = (await server.ssrLoadModule('/src/sportscode-xml/build.ts')) as {
    buildSportscodeXml: (doc: unknown, options: unknown) => string;
  };
  const mod = (await server.ssrLoadModule('/src/sportscode-xml/test-scenarios.ts')) as {
    scenarios: { name: string; doc: unknown; options: unknown }[];
  };
  const goldenDir = new URL('../test/golden/sportscode/', import.meta.url);
  mkdirSync(goldenDir, { recursive: true });
  for (const scenario of mod.scenarios) {
    const xml = build.buildSportscodeXml(scenario.doc, scenario.options);
    writeFileSync(new URL(`${scenario.name}.xml`, goldenDir), xml, 'utf8');
    if (scenario.name === 'all-groups') {
      const sample = new URL('../../../docs/samples/sportscode-sample.xml', import.meta.url);
      mkdirSync(new URL('./', sample), { recursive: true });
      writeFileSync(sample, xml, 'utf8');
    }
  }
  console.log(`wrote ${mod.scenarios.length} golden files + sample`);
} finally {
  await server.close();
}
