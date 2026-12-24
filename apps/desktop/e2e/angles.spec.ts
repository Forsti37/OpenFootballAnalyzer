// SPDX-License-Identifier: GPL-3.0-only
// SYNC-1/3: two angles with a known offset share one timeline; F1/F2 switch at the same moment.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { OfaApi, TagDto, VideoSourceDto } from '@ofa/ipc';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { bundledFfmpeg } from './fake-live-hls';

/** Angle B started 4 s after A and ends 4 s after it: A = 0–12 s, B = 4–16 s. */
const OFFSET_MS = 4000;
const LENGTH_SEC = 12;
const PROJECT = 'E2E Angles';

let app: ElectronApplication;
let root: string;

const launch = async (): Promise<Page> => {
  app = await electron.launch({
    args: [join(__dirname, '..', 'out', 'main', 'index.js'), '--lang=en-US'],
    env: {
      ...process.env,
      OFA_USER_DATA_DIR: join(root, 'user'),
      OFA_PROJECTS_DIR: join(root, 'projects'),
    },
  });
  return app.firstWindow();
};

const listSources = (page: Page): Promise<VideoSourceDto[]> =>
  page.evaluate(() => (window as unknown as { ofa: OfaApi }).ofa.source.list());

async function importVideo(page: Page, path: string): Promise<void> {
  const before = (await listSources(page)).length;
  await page.evaluate(() => {
    document.getElementById('e2e-file')?.remove();
    const input = document.createElement('input');
    input.type = 'file';
    input.id = 'e2e-file';
    input.hidden = true;
    document.body.append(input);
  });
  await page.setInputFiles('#e2e-file', path);
  await page.evaluate(async () => {
    const input = document.getElementById('e2e-file');
    const file = input instanceof HTMLInputElement ? input.files?.[0] : undefined;
    if (!file) throw new Error('no file selected');
    await (window as unknown as { ofa: OfaApi }).ofa.source.importFile(file, true);
  });
  await expect.poll(async () => (await listSources(page)).length).toBe(before + 1);
}

interface Shown {
  id: string;
  timeSec: number;
  paused: boolean;
  muted: boolean;
  othersSilent: boolean;
}
const shown = (page: Page): Promise<Shown> =>
  page.evaluate(() => {
    const video = document.querySelector('[data-testid="video-element"]');
    if (!(video instanceof HTMLVideoElement)) throw new Error('missing video');
    const others = [
      ...document.querySelectorAll<HTMLVideoElement>('[data-testid="video-standby"]'),
    ];
    return {
      id: video.dataset.sourceId ?? '',
      timeSec: video.currentTime,
      paused: video.paused,
      muted: video.muted,
      othersSilent: others.length > 0 && others.every((v) => v.muted && v.paused),
    };
  });

/** Moves the playhead with the transport hotkeys only. */
const press = (page: Page, key: string): Promise<void> => page.keyboard.press(key);

const timecode = (page: Page) => page.getByTestId('timecode');

test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ofa-e2e-angles-'));
  for (const [name, freq] of [
    ['a', '440'],
    ['b', '880'],
  ] as const) {
    execFileSync(bundledFfmpeg, [
      ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25'],
      ...['-f', 'lavfi', '-i', `sine=f=${freq}`, '-t', String(LENGTH_SEC)],
      ...['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '25'],
      ...['-c:a', 'aac', join(root, `${name}.mp4`)],
    ]);
  }
});

test.afterEach(async () => {
  await app.close();
  rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
});

async function openWithTwoAngles(aligned = true): Promise<{ page: Page; a: string; b: string }> {
  const page = await launch();
  await page.getByRole('textbox', { name: /^Name$/ }).fill(PROJECT);
  await page.getByRole('button', { name: /^Create$/ }).click();
  await expect(page.getByRole('heading', { name: 'Tag panel' })).toBeVisible();
  await importVideo(page, join(root, 'a.mp4'));
  await importVideo(page, join(root, 'b.mp4'));
  const [a, b] = (await listSources(page)).map((source) => source.id);
  if (a === undefined || b === undefined) throw new Error('expected two sources');
  await expect(page.getByTestId('angle-button')).toHaveCount(2);
  if (aligned) {
    const result = await page.evaluate(
      ([sourceId, offsetMs]) =>
        (window as unknown as { ofa: OfaApi }).ofa.source.updateAngle({ sourceId, offsetMs }),
      [b, OFFSET_MS] as const,
    );
    expect(result.ok).toBe(true);
  }
  await page.waitForFunction(() =>
    [...document.querySelectorAll('video')].every((v) => v.readyState >= 2),
  );
  return { page, a, b };
}

test('F1/F2 show the same moment, tags and gaps use the shared timeline', async () => {
  const { page, a, b } = await openWithTwoAngles();
  expect((await shown(page)).id).toBe(a);
  await expect(page.getByTestId('angle-badge')).toHaveText('a.mp4');

  // Master 0: B has not started. The playhead stays, and the pane says so.
  await press(page, 'F2');
  await expect(page.getByTestId('angle-no-picture')).toContainText('b.mp4');
  await expect(timecode(page)).toHaveText('00:00:00.00');

  // Master 5 s: same moment in both angles.
  await press(page, 'ArrowRight');
  await expect(page.getByTestId('angle-no-picture')).toHaveCount(0);
  await expect.poll(async () => (await shown(page)).timeSec).toBeCloseTo(1, 1);
  await expect(timecode(page)).toHaveText('00:00:05.00');
  expect(await shown(page)).toMatchObject({ id: b, muted: false, othersSilent: true });

  // A tag set on angle B lies at the master time.
  await press(page, 'q');
  const listTags = (): Promise<TagDto[]> =>
    page.evaluate(() => (window as unknown as { ofa: OfaApi }).ofa.tags.list());
  await expect.poll(async () => (await listTags()).length).toBe(1);
  const [tag] = await listTags();
  expect(tag?.startMs).toBeLessThanOrEqual(5000);
  expect(tag?.endMs).toBeGreaterThanOrEqual(5000);

  await press(page, 'F1');
  await expect.poll(async () => (await shown(page)).id).toBe(a);
  await expect.poll(async () => (await shown(page)).timeSec).toBeCloseTo(5, 1);
  await expect(timecode(page)).toHaveText('00:00:05.00');
  expect(await shown(page)).toMatchObject({ muted: false, othersSilent: true });

  // Master 15 s: A has ended, B still has a picture.
  await press(page, 'ArrowRight');
  await expect(timecode(page)).toHaveText('00:00:10.00');
  await press(page, 'ArrowRight');
  await expect(page.getByTestId('angle-no-picture')).toContainText('a.mp4');
  await expect(timecode(page)).toHaveText('00:00:15.00');
  await press(page, 'F2');
  await expect.poll(async () => (await shown(page)).timeSec).toBeCloseTo(11, 1);
  await expect(page.getByTestId('angle-no-picture')).toHaveCount(0);
});

test('switching while playing keeps playing at the same moment', async () => {
  const { page, a, b } = await openWithTwoAngles();
  await press(page, 'ArrowRight');
  await expect(timecode(page)).toHaveText('00:00:05.00');
  await press(page, 'Space');
  await expect.poll(async () => (await shown(page)).paused).toBe(false);

  await press(page, 'F2');
  await expect.poll(async () => (await shown(page)).id).toBe(b);
  // Both positions read in one go: B continues where A was stopped, give or take the switch.
  const drift = await page.evaluate((offsetSec) => {
    const at = (id: string): number =>
      document.querySelector<HTMLVideoElement>(`[data-testid="${id}"]`)?.currentTime ?? NaN;
    return at('video-element') + offsetSec - at('video-standby');
  }, OFFSET_MS / 1000);
  expect(Math.abs(drift)).toBeLessThan(1);
  expect(await shown(page)).toMatchObject({ paused: false, muted: false, othersSilent: true });

  // Hammering the keys ends on the last one, with only that angle running.
  await press(page, 'F1');
  await press(page, 'F2');
  await press(page, 'F1');
  await expect.poll(async () => (await shown(page)).id).toBe(a);
  await expect.poll(() => shown(page)).toMatchObject({ id: a, paused: false, othersSilent: true });
});

test('rename, undo, main video rule and restart', async () => {
  const { page, a, b } = await openWithTwoAngles();
  await press(page, 'ArrowRight');
  await press(page, 'F2');
  await expect.poll(async () => (await shown(page)).id).toBe(b);
  await page.getByTestId('angle-rename').click();
  await page.getByTestId('angle-name-input').fill('Wide');
  await page.getByTestId('angle-save').click();
  await expect(page.getByTestId('angle-badge')).toHaveText('Wide');
  await press(page, 'Control+z');
  await expect(page.getByTestId('angle-badge')).toHaveText('b.mp4');
  await press(page, 'Control+y');
  await expect(page.getByTestId('angle-badge')).toHaveText('Wide');

  // With a tag the main video is fixed: another one would shift every tag.
  await press(page, 'q');
  await expect(page.getByTestId('angle-rename')).toBeEnabled();
  await page.getByTestId('angle-rename').click();
  await page.getByTestId('angle-make-primary').click();
  await expect(page.getByTestId('angle-error')).toBeVisible();

  await app.close();
  const again = await launch();
  await again.getByRole('button', { name: new RegExp(`^${PROJECT}`) }).click();
  await expect(again.getByTestId('angle-button')).toHaveCount(2);
  const sources = await listSources(again);
  expect(sources.map((s) => [s.id, s.label, s.offsetMs, s.synced])).toEqual([
    [a, 'a.mp4', 0, true],
    [b, 'Wide', OFFSET_MS, true],
  ]);
  expect((await shown(again)).id).toBe(a);
});

test('pause and seek pressed while an angle is getting ready are kept', async () => {
  const { page, a, b } = await openWithTwoAngles();
  await press(page, 'ArrowRight');
  await expect(timecode(page)).toHaveText('00:00:05.00');
  await press(page, 'Space');
  await expect.poll(async () => (await shown(page)).paused).toBe(false);
  await press(page, 'F2');
  await press(page, 'Space');
  await expect.poll(async () => (await shown(page)).id).toBe(b);
  // Give a wrongly running angle the time to show itself.
  await page.waitForTimeout(500);
  expect(await shown(page)).toMatchObject({ id: b, paused: true, othersSilent: true });

  // Only the first four angles are preloaded: the fifth starts loading on switching.
  for (let i = 0; i < 3; i += 1) await importVideo(page, join(root, 'a.mp4'));
  const fifth = (await listSources(page))[4]?.id ?? '';
  await press(page, 'F1');
  await expect.poll(async () => (await shown(page)).id).toBe(a);
  await press(page, 'ArrowLeft');
  await press(page, 'ArrowLeft');
  await expect(timecode(page)).toHaveText('00:00:00.00');
  await press(page, 'Space');
  await page.getByTestId('source-select').selectOption(fifth);
  await press(page, 'Space');
  await press(page, 'ArrowRight');
  await expect.poll(async () => (await shown(page)).id).toBe(fifth);
  await page.waitForTimeout(500);
  const end = await shown(page);
  expect(end.paused).toBe(true);
  expect(end.timeSec).toBeGreaterThanOrEqual(5);
  expect(end.timeSec).toBeLessThan(7);
});

test('undoing an offset gives the held playhead its picture back', async () => {
  const { page } = await openWithTwoAngles();
  await press(page, 'F2');
  await expect(page.getByTestId('angle-no-picture')).toBeVisible();
  await press(page, 'Control+z');
  await expect(page.getByTestId('angle-no-picture')).toHaveCount(0);
});

test('stats clips play in the angle that has a picture', async () => {
  const { page, a, b } = await openWithTwoAngles();
  // One moment only A shows, one only B shows (master time).
  await page.evaluate(async () => {
    const { tags } = (window as unknown as { ofa: OfaApi }).ofa;
    await tags.create({ categoryId: 'regain', startMs: 1000, endMs: 2000 });
    await tags.create({ categoryId: 'regain', startMs: 13_000, endMs: 14_000 });
  });
  await expect(page.getByTestId('timeline-tag')).toHaveCount(2);
  await press(page, 'F2');
  await expect.poll(async () => (await shown(page)).id).toBe(b);
  await page.getByRole('tab', { name: 'Stats' }).click();
  await page
    .getByRole('button', { name: /^Play / })
    .first()
    .click();
  await expect.poll(async () => (await shown(page)).id).toBe(a);
  await expect.poll(async () => (await shown(page)).id, { timeout: 10_000 }).toBe(b);
  await expect.poll(async () => (await shown(page)).paused, { timeout: 10_000 }).toBe(true);
  const end = await shown(page);
  expect(end.timeSec + OFFSET_MS / 1000).toBeGreaterThan(13.9);
  expect(end.timeSec + OFFSET_MS / 1000).toBeLessThan(14.6);
});

test('align view: same moment, fine-tune, save, undo', async () => {
  const { page, b } = await openWithTwoAngles(false);
  await press(page, 'F2');
  await expect.poll(async () => (await shown(page)).id).toBe(b);
  await page.getByTestId('align-open').click();
  await expect(page.getByTestId('align-dialog')).toBeVisible();
  await expect(page.getByTestId('align-save')).toBeDisabled();
  const time = (id: string) => page.getByTestId(`${id}-time`);
  await expect(time('align-angle')).toHaveText('00:00:00.00');

  // The angle is chosen first: one second in, frame by frame (25 fps).
  for (let i = 1; i <= 25; i += 1) await press(page, '.');
  await expect(time('align-angle')).toHaveText('00:00:01.00');
  await expect(time('align-main')).toHaveText('00:00:00.00');
  // F1 takes the main video, the same keys now move that one.
  await press(page, 'F1');
  await press(page, 'ArrowRight');
  await expect(time('align-main')).toHaveText('00:00:05.00');
  await expect(time('align-angle')).toHaveText('00:00:01.00');

  await press(page, 'g');
  await expect(page.getByTestId('align-offset')).toHaveText('+4.000 s');
  // Linked: both move together, and fine-tuning shifts only the angle.
  await press(page, 'ArrowRight');
  await expect(time('align-main')).toHaveText('00:00:10.00');
  await expect(time('align-angle')).toHaveText('00:00:06.00');
  await press(page, 'Alt+.');
  await expect(page.getByTestId('align-offset')).toHaveText('+3.960 s');
  await expect(time('align-angle')).toHaveText('00:00:06.04');
  await press(page, 'Alt+,');
  await press(page, 'Control+.');
  await expect(page.getByTestId('align-offset')).toHaveText('+3.900 s');
  await press(page, 'Control+,');
  await expect(page.getByTestId('align-offset')).toHaveText('+4.000 s');

  // Both run together.
  await press(page, 'ArrowLeft');
  await press(page, 'Space');
  await page.waitForTimeout(1500);
  const gapMs = await page.evaluate(() => {
    const at = (id: string): number =>
      document.querySelector<HTMLVideoElement>(`[data-testid="${id}"]`)?.currentTime ?? NaN;
    return (at('align-main') - at('align-angle')) * 1000;
  });
  expect(Math.abs(gapMs - OFFSET_MS)).toBeLessThan(60);
  await press(page, 'Space');

  await page.getByTestId('align-save').click();
  await expect(page.getByTestId('align-dialog')).toHaveCount(0);
  expect((await listSources(page))[1]).toMatchObject({ id: b, offsetMs: OFFSET_MS, synced: true });
  // The main window got none of the keys pressed in the view.
  expect(await shown(page)).toMatchObject({ id: b, timeSec: 0, paused: true });
  await press(page, 'Control+z');
  await expect
    .poll(async () => (await listSources(page))[1])
    .toMatchObject({ offsetMs: 0, synced: false });
});

test('align view: keys cannot spoil a finished alignment, undo is local, the pair ends together', async () => {
  const { page, b } = await openWithTwoAngles();
  await press(page, 'q');
  await expect(page.getByTestId('timeline-tag')).toHaveCount(1);
  await press(page, 'F2');
  await expect.poll(async () => (await shown(page)).id).toBe(b);
  // Already aligned: opens linked, at master 0, where the angle has no picture yet.
  await page.getByTestId('align-open').click();
  const offset = page.getByTestId('align-offset');
  await expect(offset).toHaveText('+4.000 s');
  await expect(page.getByTestId('align-dialog')).toContainText('No picture here');
  await press(page, 'g');
  await expect(offset).toHaveText('+4.000 s');

  await press(page, 'Control+.');
  await expect(offset).toHaveText('+3.900 s');
  await press(page, 'Control+z');
  await expect(offset).toHaveText('+4.000 s');
  await press(page, 'Control+z');
  await press(page, 'Control+y');
  await expect(offset).toHaveText('+3.900 s');
  await press(page, 'Control+z');
  // F11 would remount the layout and drop the work; the tag behind the view was not undone.
  await press(page, 'F11');
  await expect(offset).toHaveText('+4.000 s');
  await expect(page.locator('[data-focus-mode]')).toHaveCount(0);
  await expect(page.getByTestId('timeline-tag')).toHaveCount(1);

  // The main video ends at 12 s, the angle could run on to 16 s.
  await press(page, 'ArrowRight');
  await expect(page.getByTestId('align-main-time')).toHaveText('00:00:05.00');
  await press(page, 'ArrowRight');
  await expect(page.getByTestId('align-main-time')).toHaveText('00:00:10.00');
  await press(page, 'Space');
  const pair = () =>
    page.evaluate(() => {
      const get = (id: string) => {
        const video = document.querySelector<HTMLVideoElement>(`[data-testid="${id}"]`);
        if (!video) throw new Error('missing video');
        return { paused: video.paused, time: video.currentTime };
      };
      return { main: get('align-main'), angle: get('align-angle') };
    });
  await expect.poll(async () => (await pair()).main.time, { timeout: 8000 }).toBeGreaterThan(11.9);
  await expect.poll(pair).toMatchObject({ main: { paused: true }, angle: { paused: true } });
  const end = await pair();
  expect(end.main.time - end.angle.time).toBeCloseTo(OFFSET_MS / 1000, 1);
});

test('align view: an angle that started earlier gets a negative offset', async () => {
  const { page, b } = await openWithTwoAngles(false);
  await press(page, 'F2');
  await expect.poll(async () => (await shown(page)).id).toBe(b);
  await page.getByTestId('align-open').click();
  await press(page, 'ArrowRight');
  await expect(page.getByTestId('align-angle-time')).toHaveText('00:00:05.00');
  await press(page, 'g');
  await expect(page.getByTestId('align-offset')).toHaveText('−5.000 s');
  await page.getByTestId('align-save').click();
  await expect(page.getByTestId('align-dialog')).toHaveCount(0);
  expect((await listSources(page))[1]).toMatchObject({ offsetMs: -5000, synced: true });
});

test('fast key presses all count', async () => {
  const { page } = await openWithTwoAngles();
  // Both events in one task: the second one comes before any time update.
  const twice = (key: string, code: string) =>
    page.evaluate(
      ([k, c]) => {
        for (let i = 0; i < 2; i += 1) {
          document.body.dispatchEvent(
            new KeyboardEvent('keydown', { key: k, code: c, bubbles: true, cancelable: true }),
          );
        }
      },
      [key, code] as const,
    );
  await twice('ArrowRight', 'ArrowRight');
  await expect(timecode(page)).toHaveText('00:00:10.00');
  await twice('.', 'Period');
  await expect(timecode(page)).toHaveText('00:00:10.08');
  await twice('ArrowLeft', 'ArrowLeft');
  await expect(timecode(page)).toHaveText('00:00:00.08');
  // Also while playing.
  await press(page, 'Space');
  await expect.poll(async () => (await shown(page)).timeSec).toBeGreaterThan(0.3);
  await twice('ArrowRight', 'ArrowRight');
  expect((await shown(page)).timeSec).toBeGreaterThan(10);
});

interface PairState {
  big: { id: string; time: number; paused: boolean; muted: boolean };
  small: { id: string; time: number; paused: boolean; muted: boolean };
}
const pipPair = (page: Page): Promise<PairState> =>
  page.evaluate(() => {
    const read = (testId: string) => {
      const video = document.querySelector<HTMLVideoElement>(`[data-testid="${testId}"]`);
      if (!video) throw new Error(`missing ${testId}`);
      return {
        id: video.dataset.sourceId ?? '',
        time: video.currentTime,
        paused: video.paused,
        muted: video.muted,
      };
    };
    return { big: read('video-element'), small: read('video-pip') };
  });

/** Median distance of the two pictures on screen in ms, over 20 frames. */
const pipErrorMs = (page: Page): Promise<number> =>
  page.evaluate(
    (offsetMs) =>
      new Promise<number>((resolve) => {
        const get = (testId: string): HTMLVideoElement => {
          const video = document.querySelector<HTMLVideoElement>(`[data-testid="${testId}"]`);
          if (!video) throw new Error(`missing ${testId}`);
          return video;
        };
        const [big, small] = [get('video-element'), get('video-pip')];
        let last: VideoFrameCallbackMetadata | null = null;
        const errors: number[] = [];
        const onBig: VideoFrameRequestCallback = (_now, frame) => {
          last = frame;
          big.requestVideoFrameCallback(onBig);
        };
        const onSmall: VideoFrameRequestCallback = (_now, frame) => {
          if (last) {
            const bigMs =
              last.mediaTime * 1000 +
              (frame.expectedDisplayTime - last.expectedDisplayTime) * big.playbackRate;
            errors.push(Math.abs(bigMs - frame.mediaTime * 1000 - offsetMs));
          }
          if (errors.length < 20) small.requestVideoFrameCallback(onSmall);
          else resolve(errors.sort((x, y) => x - y)[10] ?? NaN);
        };
        big.requestVideoFrameCallback(onBig);
        small.requestVideoFrameCallback(onSmall);
      }),
    OFFSET_MS,
  );

test('picture-in-picture: same moment, stays together, swaps by key and click', async () => {
  const { page, a, b } = await openWithTwoAngles();
  await press(page, 'Control+b');
  // The angle started 4 s later: nothing to show at 0:00.
  await expect(page.getByTestId('pip-no-picture')).toBeVisible();
  await press(page, 'ArrowRight');
  await expect(page.getByTestId('pip-no-picture')).toHaveCount(0);
  await expect
    .poll(() => pipPair(page))
    .toMatchObject({
      big: { id: a, time: 5, paused: true, muted: false },
      small: { id: b, time: 1, paused: true, muted: true },
    });
  await press(page, '.');
  await expect.poll(async () => (await pipPair(page)).small.time).toBeCloseTo(1.04, 2);

  await press(page, 'Space');
  await expect.poll(async () => (await pipPair(page)).small.paused).toBe(false);
  // Corrections take up to about a second.
  await expect.poll(() => pipErrorMs(page), { timeout: 5000 }).toBeLessThan(40);

  await press(page, 'Shift+2');
  await expect.poll(() => pipErrorMs(page), { timeout: 8000 }).toBeLessThan(40);
  await press(page, 'Shift+3');

  // F2 swaps while playing: the old big one runs on as the small one.
  await press(page, 'F2');
  await expect.poll(async () => (await pipPair(page)).big.id).toBe(b);
  await expect
    .poll(() => pipPair(page))
    .toMatchObject({
      big: { paused: false, muted: false },
      small: { id: a, paused: false, muted: true },
    });
  await press(page, 'Space');
  await expect
    .poll(() => pipPair(page))
    .toMatchObject({
      big: { paused: true },
      small: { paused: true },
    });
  await expect
    .poll(async () => {
      const { big, small } = await pipPair(page);
      return small.time - big.time;
    })
    .toBeCloseTo(OFFSET_MS / 1000, 2);

  await page.getByTestId('pip-swap').click();
  await expect.poll(async () => (await pipPair(page)).big.id).toBe(a);
  // Space plays, it does not press the swap button again.
  await press(page, 'Space');
  await expect.poll(async () => (await pipPair(page)).big.paused).toBe(false);
  expect((await pipPair(page)).big.id).toBe(a);

  // Switched off, the small one stops instead of running on unseen.
  await press(page, 'Control+b');
  await expect(page.getByTestId('video-pip')).toHaveCount(0);
  await expect.poll(async () => (await shown(page)).othersSilent).toBe(true);
  expect((await shown(page)).paused).toBe(false);
});

test('picture-in-picture: small angle shows the playhead where the big one has no picture', async () => {
  const { page, a, b } = await openWithTwoAngles();
  await importVideo(page, join(root, 'a.mp4'));
  const third = (await listSources(page))[2]?.id ?? '';
  await press(page, 'Control+b');
  await press(page, 'ArrowRight');
  await press(page, 'F2');
  await expect.poll(async () => (await shown(page)).id).toBe(b);
  await press(page, 'ArrowLeft');
  await expect(page.getByTestId('angle-no-picture')).toBeVisible();
  await expect.poll(async () => (await pipPair(page)).small).toMatchObject({ id: a, time: 0 });
  // The angle that was big before is always the small one.
  await press(page, 'F3');
  await expect.poll(async () => (await shown(page)).id).toBe(third);
  await expect.poll(async () => (await pipPair(page)).small.id).toBe(b);
  await press(page, 'F1');
  await expect.poll(async () => (await shown(page)).id).toBe(a);
  await expect.poll(async () => (await pipPair(page)).small.id).toBe(third);
});
