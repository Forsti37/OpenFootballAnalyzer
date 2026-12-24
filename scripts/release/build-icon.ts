// SPDX-License-Identifier: GPL-3.0-only
// `node scripts/release/build-icon.ts` — renders apps/desktop/build/icon.svg to icon.ico with the
// installed Edge. Only needed after changing the drawing; both files are committed.
import { readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { chromium } from '@playwright/test';

const dir = join(import.meta.dirname, '..', '..', 'apps', 'desktop', 'build');
const SIZES = [16, 24, 32, 48, 64, 128, 256];

const svg = readFileSync(join(dir, 'icon.svg')).toString('base64');
const browser = await chromium.launch({ channel: 'msedge' });
const images: Buffer[] = [];
for (const size of SIZES) {
  const page = await browser.newPage({ viewport: { width: size, height: size } });
  await page.setContent(
    `<body style="margin:0"><img width="${String(size)}" src="data:image/svg+xml;base64,${svg}">`,
  );
  images.push(await page.screenshot({ omitBackground: true }));
  await page.close();
}
await browser.close();

// ICO: 6 byte header, one 16 byte entry per image, then the PNG files as they are.
const header = Buffer.alloc(6 + 16 * images.length);
header.writeUInt16LE(1, 2);
header.writeUInt16LE(images.length, 4);
let offset = header.length;
for (const [index, image] of images.entries()) {
  const at = 6 + 16 * index;
  const size = SIZES[index] ?? 0;
  header.writeUInt8(size % 256, at); // 0 stands for 256
  header.writeUInt8(size % 256, at + 1);
  header.writeUInt16LE(1, at + 4);
  header.writeUInt16LE(32, at + 6);
  header.writeUInt32LE(image.length, at + 8);
  header.writeUInt32LE(offset, at + 12);
  offset += image.length;
}
writeFileSync(join(dir, 'icon.ico'), Buffer.concat([header, ...images]));
