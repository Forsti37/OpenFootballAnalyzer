// SPDX-License-Identifier: GPL-3.0-only
// Pictures for docs/guide, in both languages: a generated video, invented names.
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync } from 'node:fs';
import { tmpdir, userInfo } from 'node:os';
import { basename, join } from 'node:path';
import type { MilestoneCreate, OfaApi, TagCreate } from '@ofa/ipc';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { bundledFfmpeg, repoRoot, startFakeLiveHls } from '../e2e/fake-live-hls';

interface Bridge {
  ofa: OfaApi;
}
type Language = 'de' | 'en';

const MIN = 60_000;
/** What the pictures show instead of the folder of this PC. */
const SHOWN_FOLDER = 'D:\\OFA';
const SQUAD = [
  ['Tim', 'Torwart', 1, 'GK'],
  ['Alex', 'Abwehr', 4, 'CB'],
  ['Lukas', 'Linie', 5, 'FB'],
  ['Moritz', 'Mitte', 6, 'DM'],
  ['Felix', 'Flanke', 7, 'W'],
  ['Paul', 'Pass', 8, 'CM'],
  ['Stefan', 'Sturm', 9, 'ST'],
  ['Max', 'Muster', 10, 'AM'],
  ['David', 'Dribbling', 11, 'W'],
] as const;

let app: ElectronApplication;
let root: string;

/** A pitch from above with 22 moving dots; ten seconds, repeated for a whole match. */
function makeVideo(file: string, view: 'wide' | 'ball'): void {
  const line = (x: number, y: number, w: number, h: number): string =>
    `drawbox=x=${String(x)}:y=${String(y)}:w=${String(w)}:h=${String(h)}:color=white@0.65:t=3`;
  const dot = (color: string): string =>
    `color=${color}:s=26x26:r=10,format=rgba,geq=r='r(X,Y)':g='g(X,Y)':b='b(X,Y)':a='255*lte(hypot(X-13,Y-13),12)'`;
  const dots = Array.from({ length: 23 }, (_, i) => ({
    color: i === 22 ? 'white' : i < 11 ? '0x1D4ED8' : '0xE11D48',
    x: i === 22 ? 700 : 110 + ((i * 263) % 1040),
    y: i === 22 ? 330 : 70 + ((i * 149) % 560),
  }));
  const stripes = Array.from(
    { length: 6 },
    (_, i) => `drawbox=x=${String(40 + i * 200)}:y=40:w=100:h=640:color=0x2F7D3B:t=fill`,
  );
  const pitch = [
    `color=0x276B32:s=1280x720:r=10`,
    ...stripes,
    line(40, 40, 1200, 640),
    line(638, 40, 3, 640),
    line(40, 190, 180, 340),
    line(1060, 190, 180, 340),
    line(40, 275, 70, 170),
    line(1170, 275, 70, 170),
  ].join(',');
  const graph = [
    `${pitch}[p0]`,
    ...dots.map(({ color }, i) => `${dot(color)}[d${String(i)}]`),
    ...dots.map(({ x, y }, i) => {
      const at = `x='${String(x)}+45*sin(2*PI*t/10+${String(i)})':y='${String(y)}+30*cos(2*PI*t/10+${String(i * 2)})'`;
      return `[p${String(i)}][d${String(i)}]overlay=${at}:shortest=1[p${String(i + 1)}]`;
    }),
    `[p23]${view === 'ball' ? 'crop=720:405:360:130,scale=1280:720' : 'null'},format=yuv420p[v]`,
  ].join(';');
  const clip = join(root, `clip-${view}.mp4`);
  const x264 = ['-c:v', 'libx264', '-preset', 'veryfast', '-crf', '30', '-g', '10'];
  const quiet = ['-v', 'error', '-y'];
  execFileSync(bundledFfmpeg, [
    ...[...quiet, '-filter_complex', graph, '-map', '[v]', '-t', '10', ...x264, clip],
  ]);
  execFileSync(bundledFfmpeg, [
    ...[...quiet, '-stream_loop', '-1', '-i', clip, '-t', String(100 * 60), '-c', 'copy', file],
  ]);
}

async function start(language: Language): Promise<Page> {
  app = await electron.launch({
    args: [
      join(__dirname, '..', 'out', 'main', 'index.js'),
      `--lang=${language}`,
      '--force-device-scale-factor=1',
    ],
    env: {
      ...process.env,
      OFA_USER_DATA_DIR: join(root, 'user'),
      OFA_PROJECTS_DIR: join(root, 'projects'),
    },
  });
  const page = await app.firstWindow();
  await page.evaluate(
    (l) => (window as unknown as Bridge).ofa.settings.update({ language: l }),
    language,
  );
  await page.reload();
  await expect(page.locator('html')).toHaveAttribute('lang', language);
  return page;
}

/** Takes the picture; stops if anything of this PC can be read in it. */
async function shoot(page: Page, language: Language, name: string, testId?: string): Promise<void> {
  const text = await page.evaluate(
    ([folder, shownFolder]) => {
      const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
      while (walker.nextNode()) {
        const node = walker.currentNode;
        node.nodeValue = (node.nodeValue ?? '').replaceAll(folder, shownFolder);
      }
      const inputs = [...document.querySelectorAll('input')].map((input) => input.value);
      return [document.body.innerText, ...inputs].join('\n').toLowerCase();
    },
    [root, SHOWN_FOLDER] as const,
  );
  for (const word of [userInfo().username, basename(root), tmpdir(), '\\users\\']) {
    if (text.includes(word.toLowerCase())) throw new Error(`"${word}" would be in ${name}.png`);
  }
  const folder = join(repoRoot, 'docs', 'guide', 'images', language);
  mkdirSync(folder, { recursive: true });
  const path = join(folder, `${name}.png`);
  await page.evaluate(() => document.fonts.ready);
  if (testId === undefined) await page.screenshot({ path, animations: 'disabled' });
  else await page.getByTestId(testId).screenshot({ path, animations: 'disabled' });
}

async function addLibrary(page: Page): Promise<string> {
  const seasonId = await page.evaluate(async (squad) => {
    const { ofa } = window as unknown as Bridge;
    const team = async (name: string, shortName: string, color: string, own: boolean) => {
      const kind = own ? 'own' : 'opponent';
      const made = await ofa.library.createTeam({ name, shortName, color, kind });
      if (!made.ok) throw new Error(made.error);
      return made.team.id;
    };
    const own = await team('SV Beispiel', 'SVB', '#1D4ED8', true);
    await team('SV Beispiel U14', 'U14', '#14B8A6', true);
    await team('FC Muster', 'FCM', '#E11D48', false);
    await team('SC Vorlage', 'SCV', '#F59E0B', false);
    const season = await ofa.library.createSeason({ teamId: own, label: '2026/27' });
    if (!season.ok) throw new Error(season.error);
    const players = squad.map(([firstName, lastName, number, position]) => ({
      ...{ firstName, lastName, number, positions: [position] },
    }));
    const saved = await ofa.library.replaceSquad({ seasonId: season.season.id, players });
    if (!saved.ok) throw new Error(saved.error);
    return season.season.id;
  }, SQUAD);
  await page.reload();
  return seasonId;
}

async function openMatch(page: Page, seasonId: string): Promise<void> {
  await page.evaluate(async (id) => {
    const { ofa } = window as unknown as Bridge;
    const opponent = (await ofa.library.listTeams()).find((team) => team.name === 'FC Muster');
    const match = await ofa.library.createMatch({
      seasonId: id,
      date: '2026-09-12',
      ownIsHome: true,
      opponentTeamId: opponent?.id ?? '',
      competition: '',
      venue: '',
      notes: '',
    });
    if (!match.ok) throw new Error(match.error);
  }, seasonId);
  await page.reload();
  await expect(page.getByTestId('project-menu')).toBeVisible();
}

async function importVideo(page: Page, file: string, count: number): Promise<void> {
  await page.evaluate(() => {
    document.getElementById('guide-file')?.remove();
    const input = document.createElement('input');
    input.type = 'file';
    input.id = 'guide-file';
    input.hidden = true;
    document.body.append(input);
  });
  await page.setInputFiles('#guide-file', file);
  await page.evaluate(async () => {
    const input = document.getElementById('guide-file') as HTMLInputElement;
    const file = input.files?.[0];
    if (file) await (window as unknown as Bridge).ofa.source.importFile(file, true);
  });
  const sources = () =>
    page.evaluate(async () => (await (window as unknown as Bridge).ofa.source.list()).length);
  await expect.poll(sources, { timeout: 60_000 }).toBe(count);
}

/** A whole tagged match: kick-off at 2:00, second half from 1:02:00. */
async function fillMatch(page: Page): Promise<void> {
  const categories = ['regain', 'turnover', 'shot', 'cross', 'duel', 'pressing', 'chance'];
  const ratings = ['good', 'neutral', 'bad', 'good', null] as const;
  const tags: (Omit<TagCreate, 'playerIds'> & { player: number })[] = Array.from(
    { length: 64 },
    (_, i) => {
      const first = i < 34;
      const startMs = first ? 3 * MIN + i * 79_000 : 63 * MIN + (i - 34) * 88_000;
      return {
        categoryId: categories[(i * 5 + (i % 3)) % categories.length] ?? 'shot',
        startMs,
        endMs: startMs + 9000 + (i % 4) * 3000,
        rating: ratings[(i * 3) % ratings.length] ?? null,
        player: (i * 7) % SQUAD.length,
        pitchPos: { x: ((i * 37) % 90) / 100 + 0.05, y: ((i * 53) % 90) / 100 + 0.05 },
        labelIds: ['own'],
      };
    },
  );
  const milestones: (Omit<MilestoneCreate, 'playerIds'> & { player?: number })[] = [
    { type: 'kickoff_1h', tMs: 2 * MIN, team: null },
    { type: 'goal', tMs: 25 * MIN, team: 'home', player: 6 },
    { type: 'card_yellow', tMs: 38 * MIN, team: 'home', player: 3 },
    { type: 'end_1h', tMs: 48 * MIN, team: null },
    { type: 'kickoff_2h', tMs: 62 * MIN, team: null },
    { type: 'goal', tMs: 71 * MIN, team: 'away' },
  ];
  await page.evaluate(
    async ([tagList, milestoneList]) => {
      const { ofa } = window as unknown as Bridge;
      const squad = await ofa.project.ownSquad();
      const id = (index: number | undefined): string[] => {
        const player = index === undefined ? undefined : squad[index];
        return player ? [player.id] : [];
      };
      for (const { player, ...tag } of tagList) {
        const made = await ofa.tags.create({ ...tag, playerIds: id(player) });
        if (!made.ok) throw new Error(made.error);
      }
      for (const { player, ...milestone } of milestoneList) {
        const made = await ofa.milestones.create({ ...milestone, playerIds: id(player) });
        if (!made.ok) throw new Error(made.error);
      }
    },
    [tags, milestones] as const,
  );
  await page.reload();
  await page.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) >= 2);
}

/** Camera names instead of file names. */
async function nameAngles(page: Page, language: Language): Promise<void> {
  const labels = language === 'de' ? ['Totale', 'Ball'] : ['Wide', 'Ball'];
  await page.evaluate(async (names) => {
    const { ofa } = window as unknown as Bridge;
    for (const [i, source] of (await ofa.source.list()).entries()) {
      await ofa.source.updateAngle({ sourceId: source.id, label: names[i] ?? '' });
    }
  }, labels);
}

const seek = async (page: Page, seconds: number): Promise<void> => {
  await page.evaluate((to) => {
    const video = document.querySelector<HTMLVideoElement>('[data-testid="video-element"]');
    if (video) video.currentTime = to;
  }, seconds);
  await page.waitForFunction(() =>
    [...document.querySelectorAll('video')].every((v) => !v.seeking && v.readyState >= 2),
  );
};

test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ofa-guide-'));
});
test.afterEach(async () => {
  await app.close();
  rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
});

for (const language of ['de', 'en'] as const) {
  test(`match (${language})`, async () => {
    makeVideo(join(root, 'wide.mp4'), 'wide');
    makeVideo(join(root, 'ball.mp4'), 'ball');
    const page = await start(language);
    const take = (name: string, testId?: string): Promise<void> =>
      shoot(page, language, name, testId);

    const seasonId = await addLibrary(page);
    await expect(page.getByText('SV Beispiel U14')).toBeVisible();
    await take('start');
    await openMatch(page, seasonId);
    await page
      .getByRole('button', { name: /^(Video importieren…|Import video…)$/ })
      .first()
      .click();
    await expect(page.getByTestId('import-dropzone')).toBeVisible();
    await take('import');
    await page.keyboard.press('Escape');

    await importVideo(page, join(root, 'wide.mp4'), 1);
    await nameAngles(page, language);
    await fillMatch(page);
    await page.getByRole('tab', { name: 'Tags' }).click();
    await seek(page, 71.5 * 60);
    await expect(page.getByTestId('match-score')).toBeVisible();
    await take('overview');

    await page.evaluate(() =>
      (window as unknown as Bridge).ofa.settings.update({ quickAssignMs: 10_000 }),
    );
    await page.reload();
    await page.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) >= 2);
    await seek(page, 80 * 60);
    await page.keyboard.press('t');
    await expect(page.getByTestId('quick-assign')).toBeVisible();
    await page.keyboard.press('7');
    await take('quick-assign');
    await page.keyboard.press('Escape');

    await page.keyboard.press('m');
    await expect(page.getByTestId('milestone-menu')).toBeVisible();
    await take('milestones', 'milestone-menu');
    await page.keyboard.press('Escape');

    await page.getByRole('tab', { name: 'Tags' }).click();
    await expect(page.getByTestId('tag-toast')).toHaveCount(0);
    await page.getByTestId('filter-toggle').click();
    await take('filter');
    await page.getByTestId('filter-toggle').click();
    await page.getByRole('tab', { name: /^(Statistik|Stats)$/ }).click();
    await expect(page.getByTestId('stats-matrix')).toBeVisible();
    await take('stats');

    await page.getByTestId('project-menu').click();
    await page.getByTestId('project-menu-export-sportscode').click();
    await expect(page.getByTestId('sportscode-export-submit')).toBeVisible();
    await take('export');
    await page.keyboard.press('Escape');

    await importVideo(page, join(root, 'ball.mp4'), 2);
    await nameAngles(page, language);
    await page.reload();
    await expect(page.getByTestId('angle-button')).toHaveCount(2);
    await page.waitForFunction(() =>
      [...document.querySelectorAll('video')].every((v) => v.readyState >= 2),
    );
    await page.getByRole('tab', { name: 'Tags' }).click();
    await page.keyboard.press('F2');
    await page.getByTestId('align-open').click();
    await expect(page.getByTestId('align-dialog')).toBeVisible();
    await page.waitForFunction(() =>
      [...document.querySelectorAll('[data-testid="align-dialog"] video')].every(
        (v) => (v as HTMLVideoElement).readyState >= 2,
      ),
    );
    await take('align');
    await page.getByTestId('align-link').click();
    await page.getByTestId('align-save').click();
    await expect(page.getByTestId('align-dialog')).toHaveCount(0);
    await page.keyboard.press('F1');
    await seek(page, 71.5 * 60);
    await page.keyboard.press('Control+b');
    await expect(page.getByTestId('pip-swap')).toBeVisible();
    await seek(page, 71.6 * 60);
    await take('pip');
  });

  test(`live (${language})`, async () => {
    makeVideo(join(root, 'wide.mp4'), 'wide');
    const live = await startFakeLiveHls(join(root, 'clip-wide.mp4'));
    try {
      const page = await start(language);
      const seasonId = await addLibrary(page);
      await openMatch(page, seasonId);
      await page
        .getByRole('button', { name: /^(Video importieren…|Import video…)$/ })
        .first()
        .click();
      await page.getByTestId('live-url-input').fill(live.url);
      await page.getByTestId('live-start').click();
      await expect(page.getByTestId('live-badge')).toBeVisible({ timeout: 20_000 });
      await nameAngles(page, language);
      await page.reload();
      await expect(page.getByTestId('live-elapsed')).toContainText(/0:3\d/, { timeout: 60_000 });
      await page.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) >= 2);
      await seek(page, 14);
      await page.keyboard.press('q');
      await page.keyboard.press('Escape');
      await expect(page.getByTestId('live-delay')).toBeVisible();
      await shoot(page, language, 'live');
    } finally {
      await live.close();
    }
  });
}
