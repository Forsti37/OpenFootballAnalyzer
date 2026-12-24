// SPDX-License-Identifier: GPL-3.0-only
// `pnpm --filter @ofa/interop schema:write` — regenerates schema/ofa-v1.json from the zod schema.
// The sources use extensionless imports (bundler resolution) that plain node cannot load, so
// the module is loaded through a vite SSR server.
import { writeFileSync } from 'node:fs';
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
  const mod = (await server.ssrLoadModule('/src/ofa-json/json-schema.ts')) as {
    ofaJsonSchemaText: () => string;
  };
  const target = new URL('../schema/ofa-v1.json', import.meta.url);
  writeFileSync(target, mod.ofaJsonSchemaText());
  console.log(`wrote ${fileURLToPath(target)}`);
} finally {
  await server.close();
}
