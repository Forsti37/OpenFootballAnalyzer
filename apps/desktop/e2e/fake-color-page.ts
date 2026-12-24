// SPDX-License-Identifier: GPL-3.0-only
// Test-only: a page that alternates between full red and full blue every second, so a recorded
// file proves that moving picture was captured (SRC-5).
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';

const PAGE = `<!doctype html><html><body style="margin:0;height:100vh;background:#f00"><script>
const paint = () => {
  document.body.style.background = Math.floor(performance.now() / 1000) % 2 ? '#00f' : '#f00';
  requestAnimationFrame(paint);
};
paint();
</script></body></html>`;

export interface FakeColorPage {
  base: string;
  close: () => Promise<void>;
}

export async function startFakeColorPage(): Promise<FakeColorPage> {
  const server = createServer((_req, res) => {
    res.writeHead(200, { 'content-type': 'text/html' });
    res.end(PAGE);
  });
  await new Promise<void>((resolve) => server.listen(0, '127.0.0.1', resolve));
  return {
    base: `http://127.0.0.1:${(server.address() as AddressInfo).port}`,
    close: () =>
      new Promise((resolve) => {
        server.closeAllConnections();
        server.close(() => {
          resolve();
        });
      }),
  };
}
