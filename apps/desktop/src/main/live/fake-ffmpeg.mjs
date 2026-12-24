// SPDX-License-Identifier: GPL-3.0-only
// Test double for ffmpeg (live-service.test.ts). Record mode writes a growing event playlist and
// progress lines until `q` arrives on stdin; finalise mode copies a fixture MP4 to the output.
// Env switches: FAKE_FAIL, FAKE_IGNORE_Q, FAKE_NO_SEGMENT (record: exit on `q` without writing
// media), FAKE_DROP_FILE (exit 0 like a lost stream once that file exists), FAKE_STALL (no more
// progress after the first segment), FAKE_FINALISE_FAIL, FAKE_FINALISE_HANG (+ FAKE_PID_FILE).
import {
  appendFileSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';

const args = process.argv.slice(2);
const last = args[args.length - 1];

function finalise() {
  if (process.env.FAKE_FINALISE_FAIL === '1') process.exit(1);
  if (process.env.FAKE_FINALISE_HANG === '1') {
    // Stays alive until killed; the pid lets the test prove the process is really gone.
    writeFileSync(process.env.FAKE_PID_FILE, String(process.pid));
    setInterval(() => undefined, 1000);
    return;
  }
  copyFileSync(process.env.FAKE_FIXTURE, last);
  process.exit(0);
}

function record() {
  if (process.env.FAKE_FAIL === '1') process.exit(1);
  let timer = null;
  if (process.env.FAKE_NO_SEGMENT !== '1') {
    const dir = dirname(last);
    mkdirSync(dir, { recursive: true });
    const resume = args.some((arg) => arg.includes('append_list'));
    if (resume) {
      let n = 1;
      while (existsSync(join(dir, `seg_00000${n}.ts`))) n++;
      writeFileSync(join(dir, `seg_00000${n}.ts`), Buffer.alloc(2048, 1));
      appendFileSync(last, `#EXT-X-DISCONTINUITY\n#EXTINF:2.0,\nseg_00000${n}.ts\n`);
    } else writeFileSync(join(dir, 'seg_000000.ts'), Buffer.alloc(2048, 1));
    if (!resume)
      writeFileSync(
        last,
        '#EXTM3U\n#EXT-X-VERSION:3\n#EXT-X-TARGETDURATION:2\n#EXT-X-MEDIA-SEQUENCE:0\n#EXT-X-PLAYLIST-TYPE:EVENT\n#EXTINF:2.0,\nseg_000000.ts\n',
      );
    let seconds = 2;
    timer = setInterval(() => {
      const drop = process.env.FAKE_DROP_FILE;
      if (drop && existsSync(drop)) {
        rmSync(drop);
        process.exit(0);
      }
      if (process.env.FAKE_STALL === '1') return;
      seconds += 2;
      process.stdout.write(
        `out_time_us=${seconds * 1_000_000}\ntotal_size=${2048 * (seconds / 2)}\nprogress=continue\n`,
      );
    }, 50);
    process.stdout.write('out_time_us=2000000\ntotal_size=2048\nprogress=continue\n');
  }

  if (args.includes('pipe:0')) {
    // Window capture: stdin is media; its end is the clean stop.
    const media = [];
    process.stdin.on('data', (chunk) => {
      // Test hook: crash after media was written.
      if (chunk.length < 100 && chunk.includes('CRASH')) process.exit(1);
      media.push(chunk);
    });
    process.stdin.on('end', () => {
      if (timer) clearInterval(timer);
      writeFileSync(join(dirname(last), 'stdin.bin'), Buffer.concat(media));
      if (process.env.FAKE_NO_SEGMENT !== '1') appendFileSync(last, '#EXT-X-ENDLIST\n');
      process.exit(0);
    });
    return;
  }
  process.stdin.setEncoding('utf8');
  process.stdin.on('data', (chunk) => {
    if (process.env.FAKE_IGNORE_Q === '1' || !chunk.includes('q')) return;
    if (timer) clearInterval(timer);
    if (process.env.FAKE_NO_SEGMENT !== '1') appendFileSync(last, '#EXT-X-ENDLIST\n');
    process.exit(0);
  });
  // Keep the process alive without media (no timer, stdin keeps it open).
}

if (args.includes('-movflags')) finalise();
else record();
