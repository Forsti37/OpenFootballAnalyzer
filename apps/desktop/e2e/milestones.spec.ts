// SPDX-License-Identifier: GPL-3.0-only
// SYNC-4: milestones with the keyboard alone, on the yellow lane, undoable and saved at once.
// SYNC-5/6: match clock, score, period filter and match time in the tag list.
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import type { MilestoneDto, OfaApi } from '@ofa/ipc';
import {
  _electron as electron,
  expect,
  test,
  type ElectronApplication,
  type Page,
} from '@playwright/test';
import { bundledFfmpeg } from './fake-live-hls';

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

const saved = (page: Page): Promise<MilestoneDto[]> =>
  page.evaluate(
    async () => (await (window as unknown as { ofa: OfaApi }).ofa.milestones.state()).milestones,
  );
const marks = async (page: Page) =>
  (await saved(page)).map(({ type, tMs, team, playerIds }) => [type, tMs, team, playerIds.length]);
const keys = async (page: Page, ...list: string[]): Promise<void> => {
  for (const key of list) await page.keyboard.press(key);
};
const menu = (page: Page) => page.getByTestId('milestone-menu');

/** A library match (squad with number 10, own team at home) with a 30 s video. */
async function openMatch(): Promise<Page> {
  const page = await launch();
  await expect(page.getByRole('heading', { name: 'Library' })).toBeVisible();
  await page.evaluate(async () => {
    const { ofa } = window as unknown as { ofa: OfaApi };
    const team = async (name: string, kind: 'own' | 'opponent') => {
      const made = await ofa.library.createTeam({
        name,
        shortName: name.slice(0, 3),
        color: '#3D8BFD',
        kind,
      });
      if (!made.ok) throw new Error(made.error);
      return made.team.id;
    };
    const own = await team('Own Club', 'own');
    const opponentTeamId = await team('Rivals', 'opponent');
    const season = await ofa.library.createSeason({ teamId: own, label: '2026/27' });
    if (!season.ok) throw new Error(season.error);
    const seasonId = season.season.id;
    await ofa.library.replaceSquad({
      seasonId,
      players: [
        { firstName: 'Max', lastName: 'Muster', number: 10, positions: ['ST'] },
        { firstName: 'Tom', lastName: 'Test', number: 7, positions: ['ST'] },
      ],
    });
    const match = await ofa.library.createMatch({
      seasonId,
      date: '2026-09-12',
      ownIsHome: true,
      opponentTeamId,
      competition: '',
      venue: '',
      notes: '',
    });
    if (!match.ok) throw new Error(match.error);
  });
  await page.reload();
  await expect(page.getByRole('heading', { name: 'Tag panel' })).toBeVisible();
  await page.evaluate(() => {
    const input = document.createElement('input');
    input.type = 'file';
    input.id = 'e2e-file';
    input.hidden = true;
    document.body.append(input);
  });
  await page.setInputFiles('#e2e-file', join(root, 'match.mp4'));
  await page.evaluate(async () => {
    const input = document.getElementById('e2e-file');
    const file = input instanceof HTMLInputElement ? input.files?.[0] : undefined;
    if (!file) throw new Error('no file selected');
    await (window as unknown as { ofa: OfaApi }).ofa.source.importFile(file, true);
  });
  await page.waitForFunction(() => (document.querySelector('video')?.readyState ?? 0) >= 2);
  return page;
}

test.beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'ofa-e2e-milestones-'));
  execFileSync(bundledFfmpeg, [
    ...['-v', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=640x360:r=25', '-t', '30'],
    ...['-c:v', 'libx264', '-preset', 'ultrafast', '-pix_fmt', 'yuv420p', '-g', '25'],
    join(root, 'match.mp4'),
  ]);
});

test.afterEach(async () => {
  await app.close();
  rmSync(root, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 });
});

test('kick-off and goals with the keyboard; the time is that of pressing M', async () => {
  const page = await openMatch();
  await keys(page, 'm', 'Enter');
  await expect(menu(page)).toHaveCount(0);
  await expect(page.getByTestId('milestone-mark')).toHaveCount(1);
  expect(await marks(page)).toEqual([['kickoff_1h', 0, null, 0]]);

  // The match goes on while the scorer is chosen.
  await keys(page, 'ArrowRight');
  await expect(page.getByTestId('timecode')).toHaveText('00:00:05.00');
  await keys(page, 'm', 'g');
  await page.evaluate(() => document.querySelector('video')?.play());
  await page.waitForFunction(() => (document.querySelector('video')?.currentTime ?? 0) > 6);
  await page.evaluate(() => {
    document.querySelector('video')?.pause();
  });
  // Home, 99 is nobody: Enter must not save that as "no scorer".
  await keys(page, '1', '9', '9', 'Enter');
  await expect(menu(page)).toContainText('#99 is not available');
  // A second Enter must not save a second goal.
  await keys(page, '1', '0', 'Enter', 'Enter');
  await expect(menu(page)).toHaveCount(0);
  expect(await marks(page)).toEqual([
    ['kickoff_1h', 0, null, 0],
    ['goal', 5000, 'home', 1],
  ]);
  await expect(page.getByTestId('milestone-mark').last()).toHaveAttribute(
    'aria-label',
    /Goal · Own Club · #10 · /,
  );

  // The opponent has no squad here: team is enough. G and digits never became tags.
  await keys(page, 'm', 'g', '2');
  await expect(menu(page)).toHaveCount(0);
  await expect.poll(async () => (await marks(page)).length).toBe(3);
  await keys(page, 'm', 'Escape');
  await expect(menu(page)).toHaveCount(0);
  expect(await marks(page)).toHaveLength(3);
  const tags = await page.evaluate(() => (window as unknown as { ofa: OfaApi }).ofa.tags.list());
  expect(tags).toEqual([]);

  await keys(page, 'Control+z');
  await expect(page.getByTestId('milestone-mark')).toHaveCount(2);

  await app.close();
  const again = await launch();
  await again.getByText('Own Club', { exact: false }).first().waitFor();
  const reopened = await again.evaluate(async () => {
    const { ofa } = window as unknown as { ofa: OfaApi };
    const [recent] = await ofa.project.recent();
    if (!recent) throw new Error('no recent project');
    await ofa.project.openRecent(recent.path);
    return (await ofa.milestones.state()).milestones.length;
  });
  expect(reopened).toBe(2);
});

test('jump, move and delete a milestone', async () => {
  const page = await openMatch();
  const timecode = page.getByTestId('timecode');
  await keys(page, 'm', 'Enter', 'ArrowRight');
  await expect(timecode).toHaveText('00:00:05.00');
  // Substitution: 7 off, 10 on.
  await keys(page, 'm', 's', '1', '7', 'Enter', '7', 'Enter');
  await expect(menu(page)).toContainText('#7 is not available');
  await keys(page, 'Backspace', '1', '0', 'Enter');
  await expect(page.getByTestId('milestone-mark')).toHaveCount(2);
  expect((await marks(page))[1]).toEqual(['substitution', 5000, 'home', 2]);

  await keys(page, 'PageUp');
  await expect(timecode).toHaveText('00:00:00.00');
  await keys(page, 'PageDown');
  await expect(timecode).toHaveText('00:00:05.00');

  await page.getByTestId('milestone-mark').last().click();
  await expect(menu(page)).toContainText('#7 → #10');
  // Fast presses add up.
  await keys(page, 'ArrowRight', 'ArrowRight', 'ArrowRight');
  await expect(page.getByTestId('milestone-time')).toContainText('00:00:08');
  await expect.poll(async () => (await marks(page))[1]?.[1]).toBe(8000);
  await expect(timecode).toHaveText('00:00:08.00');

  await keys(page, 'Delete');
  await expect(menu(page)).toHaveCount(0);
  await expect(page.getByTestId('milestone-mark')).toHaveCount(1);
  await keys(page, 'Control+z');
  await expect(page.getByTestId('milestone-mark')).toHaveCount(2);
});

test('an open menu does not block tagging or the transport', async () => {
  const page = await openMatch();
  const paused = (): Promise<boolean> =>
    page.evaluate(() => document.querySelector('video')?.paused ?? true);
  const tagCount = (): Promise<number> =>
    page.evaluate(
      async () => (await (window as unknown as { ofa: OfaApi }).ofa.tags.list()).length,
    );
  await keys(page, 'm', 'q');
  await expect.poll(tagCount).toBe(1);
  await keys(page, 'Space');
  await expect.poll(paused).toBe(false);
  await keys(page, 'Space');
  await expect.poll(paused).toBe(true);
  await expect(menu(page)).toBeVisible();
  await keys(page, 'Enter');
  await expect(page.getByTestId('milestone-mark')).toHaveCount(1);

  // A clicked mark: Space plays, also after the panel is closed.
  await page.getByTestId('milestone-mark').click();
  await keys(page, 'Space');
  await expect.poll(paused).toBe(false);
  await keys(page, 'Space', 'Escape');
  await expect.poll(paused).toBe(true);
  await expect(menu(page)).toHaveCount(0);
  await keys(page, 'Space');
  await expect.poll(paused).toBe(false);
  await expect(menu(page)).toHaveCount(0);
  await keys(page, 'Space');

  // The focused mark opens with Enter.
  await page.getByTestId('milestone-mark').focus();
  await keys(page, 'Enter');
  await expect(menu(page)).toBeVisible();
  expect(await tagCount()).toBe(1);
});

test('two milestones at the same moment stay reachable', async () => {
  const page = await openMatch();
  await keys(page, 'm', 'g', '2');
  await expect(page.getByTestId('milestone-mark')).toHaveCount(1);
  await keys(page, 'm', 'r', '2');
  await expect(page.getByTestId('milestone-mark')).toHaveCount(2);
  for (const type of ['goal', 'card_red']) {
    await page.locator(`[data-testid="milestone-mark"][data-type="${type}"]`).click();
    await expect(menu(page)).toContainText(type === 'goal' ? 'Goal' : 'Red card');
    await keys(page, 'Escape');
  }
});

test('opening another project closes the menu of the previous match', async () => {
  const page = await openMatch();
  await keys(page, 'm');
  await expect(menu(page)).toBeVisible();
  const project = await page.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.project.current(),
  );
  await app.evaluate(
    ({ BrowserWindow }, [channel, state]) => {
      BrowserWindow.getAllWindows()[0]?.webContents.send(channel, state);
    },
    ['project:state', project && { ...project, path: `${project.path} 2` }] as const,
  );
  await expect(menu(page)).toHaveCount(0);
});

test('match clock, score and the second-half filter follow the milestones', async () => {
  const page = await openMatch();
  const overlay = page.getByTestId('match-overlay');
  const timecode = page.getByTestId('timecode');
  await expect(overlay).toHaveCount(0);

  // Halves of 35 minutes, set in the menu.
  await keys(page, 'm');
  const minutes = page.getByTestId('period-minutes');
  await minutes.fill('70');
  await keys(page, 'Enter');
  await expect(menu(page)).toContainText('5 to 60 minutes');
  // Esc drops the number and gives the keys back to the menu.
  await keys(page, 'Escape');
  await expect(minutes).toHaveValue('45');
  await expect(minutes).not.toBeFocused();
  await minutes.fill('35');
  await keys(page, 'Enter');
  await expect(minutes).toHaveValue('35');
  await keys(page, 'm', 'Enter');
  await expect(page.getByTestId('match-minute')).toHaveText("1'");
  await expect(page.getByTestId('match-score')).toHaveText('Own 0 – 0 Riv');

  await keys(page, 'ArrowRight');
  await expect(timecode).toHaveText('00:00:05.00');
  await keys(page, 'm', 'g', '1', 'Enter');
  await expect(page.getByTestId('match-score')).toHaveText('Own 1 – 0 Riv');
  await keys(page, 'q', 'Escape');

  await keys(page, 'ArrowRight');
  await expect(timecode).toHaveText('00:00:10.00');
  await keys(page, 'm', 'Enter');
  await keys(page, 'ArrowRight');
  await expect(timecode).toHaveText('00:00:15.00');
  await expect(page.getByTestId('match-period')).toHaveText('Break');
  await expect(page.getByTestId('match-minute')).toHaveCount(0);
  await keys(page, 'm', 'Enter');
  await expect(page.getByTestId('match-period')).toHaveText('2H');
  await expect(page.getByTestId('match-minute')).toHaveText("36'");

  // The lead time puts the start of this tag into the break; it still belongs to the 2nd half.
  await keys(page, 'q', 'Escape');
  await page.getByRole('tab', { name: 'Tags' }).click();
  await expect(page.getByTestId('tag-time')).toHaveText(["1'", "36'"]);
  await page.getByTestId('filter-toggle').click();
  await page.getByTestId('filter-period-2H').click();
  await expect(page.getByTestId('tag-time')).toHaveText(["36'"]);

  // Clock and score are switched separately, and stay as chosen.
  await page.getByTestId('filter-period-2H').blur();
  await keys(page, 'c');
  await expect(page.getByTestId('match-minute')).toHaveCount(0);
  await expect(page.getByTestId('match-score')).toBeVisible();
  await keys(page, 's');
  await expect(overlay).toHaveCount(0);
  await expect
    .poll(() =>
      page.evaluate(
        async () =>
          (await (window as unknown as { ofa: OfaApi }).ofa.settings.get()).layout?.scoreOverlay,
      ),
    )
    .toBe(false);
  await keys(page, 'c', 's');
  await expect(page.getByTestId('match-minute')).toHaveText("36'");
  await expect(page.getByTestId('match-score')).toHaveText('Own 1 – 0 Riv');
});

test('a match without a kick-off keeps the remembered export time base', async () => {
  const page = await openMatch();
  await page.evaluate(() =>
    (window as unknown as { ofa: OfaApi }).ofa.settings.update({
      tagsCsvExport: { language: 'en', scope: 'all', timeBase: 'kickoff' },
    }),
  );
  await page.reload();
  // The native save dialog must not open in a test.
  await app.evaluate(({ dialog }) => {
    dialog.showSaveDialog = () => Promise.resolve({ canceled: true, filePath: '' });
  });
  await page.getByTestId('project-menu').click();
  await page.getByTestId('project-menu-export-tags-csv').click();
  await expect(page.getByTestId('time-base-kickoff')).toBeDisabled();
  await expect(page.getByTestId('time-base-video')).toBeChecked();
  await page.getByTestId('tags-csv-export-submit').click();
  const saved = await page.evaluate(
    async () => (await (window as unknown as { ofa: OfaApi }).ofa.settings.get()).tagsCsvExport,
  );
  expect(saved?.timeBase).toBe('kickoff');
});
