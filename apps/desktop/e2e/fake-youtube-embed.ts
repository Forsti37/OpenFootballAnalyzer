// SPDX-License-Identifier: GPL-3.0-only
// Local fake YouTube embed page for e2e. Speaks the postMessage subset the adapter uses.
import { createServer, type IncomingMessage, type ServerResponse } from 'node:http';
import { readFileSync } from 'node:fs';

export interface FakeYoutubeEmbed {
  base: string;
  close: () => Promise<void>;
}

function page(): string {
  const src = `/video`;
  return `<!doctype html>
<html>
  <body style="margin:0;background:#000">
    <video id="v" src="${src}" playsinline></video>
    <script>
      const video = document.getElementById('v');
      const post = (payload) => parent.postMessage(payload, '*');
      const info = () => ({
        currentTime: video.currentTime,
        duration: video.duration || 0,
        playerState: video.ended ? 0 : video.paused ? 2 : 1,
        playbackRate: video.playbackRate,
      });
      const emit = () => post({ event: 'infoDelivery', info: info() });
      video.addEventListener('loadedmetadata', () => {
        post({ event: 'onReady' });
        emit();
      });
      video.addEventListener('timeupdate', emit);
      video.addEventListener('play', () => post({ event: 'onStateChange', info: 1 }));
      video.addEventListener('pause', () => post({ event: 'onStateChange', info: 2 }));
      video.addEventListener('ended', () => post({ event: 'onStateChange', info: 0 }));
      window.addEventListener('message', (event) => {
        let data = event.data;
        if (typeof data === 'string') {
          try { data = JSON.parse(data); } catch { return; }
        }
        if (!data || data.event !== 'command') return;
        if (data.func === 'playVideo') void video.play();
        if (data.func === 'pauseVideo') video.pause();
        if (data.func === 'seekTo') video.currentTime = Number(data.args && data.args[0]) || 0;
        if (data.func === 'setPlaybackRate') video.playbackRate = Number(data.args && data.args[0]) || 1;
        if (data.func === 'getDuration') emit();
        emit();
      });
      setInterval(emit, 200);
    </script>
  </body>
</html>`;
}

export function startFakeYoutubeEmbed(videoFile: string): Promise<FakeYoutubeEmbed> {
  const bytes = readFileSync(videoFile);
  const server = createServer((req: IncomingMessage, res: ServerResponse) => {
    const url = req.url ?? '/';
    if (url.startsWith('/video')) {
      res.writeHead(200, {
        'Content-Type': 'video/mp4',
        'Content-Length': String(bytes.length),
        'Accept-Ranges': 'bytes',
      });
      res.end(bytes);
      return;
    }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
    res.end(page());
  });
  return new Promise((resolve, reject) => {
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      if (!address || typeof address === 'string') {
        reject(new Error('no address'));
        return;
      }
      resolve({
        base: `http://127.0.0.1:${String(address.port)}/embed`,
        close: () =>
          new Promise((closeResolve, closeReject) => {
            server.close((error) => {
              if (error) closeReject(error);
              else closeResolve();
            });
          }),
      });
    });
  });
}
