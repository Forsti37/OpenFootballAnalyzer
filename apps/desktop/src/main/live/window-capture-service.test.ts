// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it, vi } from 'vitest';
import type { CaptureSession } from './window-capture-host';
import {
  createWindowCaptureService,
  type CapturerSource,
  type WindowCaptureServiceOptions,
} from './window-capture-service';

const win = (id: string, name: string): CapturerSource => ({ id, name, thumbnail: null });
const session = { info: { audio: true } } as unknown as CaptureSession;

function setup(extra: Partial<WindowCaptureServiceOptions> = {}) {
  let windows = [win('window:1:0', 'OFA'), win('window:2:0', 'VLC'), win('window:3:0', 'club')];
  const openCapture = vi.fn<WindowCaptureServiceOptions['openCapture']>(() =>
    Promise.resolve(session),
  );
  const startFromWindow = vi.fn(async (_label: string, open: () => Promise<CaptureSession>) => {
    try {
      const { audio } = (await open()).info;
      return { ok: true as const, source: {} as never, audio };
    } catch {
      return { ok: false as const, error: 'capture_failed' as const };
    }
  });
  const service = createWindowCaptureService({
    live: { startFromWindow, hasWindowRecording: () => false },
    getWindows: () => Promise.resolve(windows),
    // The Electron APIs disagree about the last part of the id.
    ownWindowIds: () => ['window:1:1', 'window:3:1'],
    webstreamWindowIds: () => ['window:3:1'],
    openCapture,
    ...extra,
  });
  return {
    service,
    openCapture,
    startFromWindow,
    setWindows: (next: CapturerSource[]) => {
      windows = next;
    },
  };
}

const request = (id: string, audio = true) => ({
  id,
  audio,
  fps: 30 as const,
  label: 'Window recording',
});

describe('window capture service', () => {
  it('hides the app, lists the web-stream window first and leaks no handles', async () => {
    const { windows } = await setup().service.list();
    expect(windows.map((w) => [w.title, w.isWebstream])).toEqual([
      ['club', true],
      ['VLC', false],
    ]);
    expect(JSON.stringify(windows)).not.toContain('window:');
  });

  it('starts only ids of the latest list', async () => {
    const { service, openCapture, startFromWindow } = setup();
    const old = (await service.list()).windows[1]?.id ?? '';
    const fresh = (await service.list()).windows[1]?.id ?? '';
    const missing = { ok: false, error: 'not_found' };
    expect(await service.start(request(old))).toEqual(missing);
    expect(await service.start(request('window:2:0'))).toEqual(missing);
    expect(await service.start(request(fresh))).toMatchObject({ ok: true });
    expect(openCapture.mock.calls).toEqual([['window:2:0', { fps: 30, audio: true }]]);
    // The saved name comes from the UI language, never from the window title.
    expect(startFromWindow.mock.calls[0]?.[0]).toBe('Window recording');
  });

  it('refuses a window that was closed after listing', async () => {
    const { service, setWindows, startFromWindow } = setup();
    const id = (await service.list()).windows[1]?.id ?? '';
    setWindows([win('window:1:0', 'OFA')]);
    expect(await service.start(request(id))).toEqual({ ok: false, error: 'not_found' });
    expect(startFromWindow).not.toHaveBeenCalled();
  });

  it('falls back to a silent recording when the PC sound cannot be captured', async () => {
    const openCapture = vi.fn<WindowCaptureServiceOptions['openCapture']>((_id, options) =>
      options.audio
        ? Promise.reject(new Error('no device'))
        : Promise.resolve({ info: { audio: false } } as unknown as CaptureSession),
    );
    const { service } = setup({ openCapture });
    const id = (await service.list()).windows[0]?.id ?? '';
    expect(await service.start(request(id))).toMatchObject({ ok: true, audio: false });

    openCapture.mockRejectedValue(new Error('x'));
    openCapture.mockClear();
    expect(await service.start(request(id, false))).toEqual({ ok: false, error: 'capture_failed' });
    expect(openCapture).toHaveBeenCalledTimes(1);
  });

  it('allows one window recording at a time, also for two starts at once', async () => {
    const busy = { ok: false, error: 'busy' };
    const recording = setup({
      live: { startFromWindow: vi.fn(), hasWindowRecording: () => true },
    });
    const { windows } = await recording.service.list();
    expect(await recording.service.start(request(windows[0]?.id ?? ''))).toEqual(busy);

    const { service } = setup();
    const id = (await service.list()).windows[0]?.id ?? '';
    const [first, second] = await Promise.all([
      service.start(request(id)),
      service.start(request(id)),
    ]);
    expect(first).toMatchObject({ ok: true });
    expect(second).toEqual(busy);
  });
});
