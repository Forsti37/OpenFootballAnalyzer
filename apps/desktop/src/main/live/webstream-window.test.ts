// SPDX-License-Identifier: GPL-3.0-only
import { describe, expect, it, vi } from 'vitest';
import {
  createWebstreamWindowManager,
  decideWindowOpen,
  hardenWebstreamSession,
  isAllowedNavigation,
  validateWebstreamUrl,
  webstreamHost,
  WEBSTREAM_WEB_PREFERENCES,
  type HardenableSession,
  type WebWindowLike,
} from './webstream-window';

describe('validateWebstreamUrl', () => {
  it('accepts plain http(s) pages and normalises', () => {
    expect(validateWebstreamUrl(' https://Club.example/live?id=1 ')).toBe(
      'https://club.example/live?id=1',
    );
    expect(validateWebstreamUrl('http://localhost:8080/')).toBe('http://localhost:8080/');
  });

  it.each([
    '',
    'file:///C:/x.html',
    'javascript:alert(1)',
    'ofa-media://x/y',
    'ftp://x/y',
    'https://user:pw@club.example/',
    'https://user@club.example/',
    'club.example/live',
    'https://club.example/a b',
    'https://club.example/\u0000',
    `https://club.example/${'a'.repeat(4100)}`,
  ])('rejects %j', (value) => {
    expect(validateWebstreamUrl(value)).toBeNull();
  });
});

describe('window policy', () => {
  it('has the hardened preferences and no preload', () => {
    expect(WEBSTREAM_WEB_PREFERENCES).toEqual({
      partition: 'persist:webstream',
      sandbox: true,
      contextIsolation: true,
      nodeIntegration: false,
      webSecurity: true,
      backgroundThrottling: false,
    });
    expect('preload' in WEBSTREAM_WEB_PREFERENCES).toBe(false);
  });

  it('allows only http(s) popups and navigations', () => {
    expect(decideWindowOpen('https://login.example/oauth')).toBe('allow');
    expect(decideWindowOpen('http://x.example/')).toBe('allow');
    for (const url of ['file:///x', 'javascript:1', 'about:blank', 'ofa-media://a', 'not a url']) {
      expect(decideWindowOpen(url)).toBe('deny');
      expect(isAllowedNavigation(url)).toBe(false);
    }
    expect(isAllowedNavigation('https://x.example/')).toBe(true);
  });

  it('host has no path or query', () => {
    expect(webstreamHost('https://club.example:8443/a?token=SECRET')).toBe('club.example:8443');
    expect(webstreamHost('garbage')).toBeNull();
  });
});

describe('hardenWebstreamSession', () => {
  it('denies permissions and cancels downloads, once per session', () => {
    let request: Parameters<HardenableSession['setPermissionRequestHandler']>[0] | undefined;
    let check: (() => boolean) | undefined;
    let download: Parameters<HardenableSession['onWillDownload']>[0] | undefined;
    const ses: HardenableSession = {
      setPermissionRequestHandler: (h) => {
        request = h;
      },
      setPermissionCheckHandler: (h) => {
        check = h;
      },
      onWillDownload: (l) => {
        download = l;
      },
    };
    hardenWebstreamSession(ses);
    const cb = vi.fn();
    for (const permission of [
      'media',
      'notifications',
      'geolocation',
      'midi',
      'hid',
      'serial',
      'usb',
      'clipboard-read',
    ]) {
      request?.({}, permission, cb);
    }
    expect(cb).toHaveBeenCalledTimes(8);
    expect(cb.mock.calls.every(([granted]) => granted === false)).toBe(true);
    expect(check?.()).toBe(false);
    const event = { preventDefault: vi.fn() };
    const item = { cancel: vi.fn() };
    download?.(event, item);
    expect(event.preventDefault).toHaveBeenCalled();
    expect(item.cancel).toHaveBeenCalled();

    const again = vi.fn();
    hardenWebstreamSession({ ...ses, setPermissionCheckHandler: again });
    expect(again).toHaveBeenCalledTimes(1); // different object → hardened too
    hardenWebstreamSession(ses);
  });
});

function fakeWindow() {
  const handlers: {
    closed: (() => void)[];
    navigate: ((e: { preventDefault(): void }, url: string) => void)[];
    didNavigate: ((url: string) => void)[];
    child: ((c: WebWindowLike) => void)[];
  } = { closed: [], navigate: [], didNavigate: [], child: [] };
  let destroyed = false;
  const fns = {
    loadURL: vi.fn(() => Promise.resolve()),
    close: vi.fn(() => {
      destroyed = true;
      handlers.closed.forEach((h) => {
        h();
      });
    }),
    setTitle: vi.fn(),
    focus: vi.fn(),
    lockTitle: vi.fn(),
    setPopupPolicy: vi.fn(),
  };
  const win: WebWindowLike = {
    ...fns,
    isDestroyed: () => destroyed,
    onClosed: (l) => handlers.closed.push(l),
    onWillNavigate: (l) => handlers.navigate.push(l),
    onDidNavigate: (l) => handlers.didNavigate.push(l),
    onChildCreated: (l) => handlers.child.push(l),
  };
  return { win, handlers, fns };
}

describe('window manager', () => {
  it('opens one window, shows the host, blocks non-http navigations, re-uses on second open', async () => {
    const main = fakeWindow();
    const create = vi.fn(() => main.win);
    const closed = vi.fn();
    const manager = createWebstreamWindowManager({ createWindow: create, onClosed: closed });
    await manager.open('https://club.example/live?id=1');
    expect(manager.isOpen()).toBe(true);
    expect(manager.host()).toBe('club.example');
    expect(main.fns.setTitle).toHaveBeenCalledWith('club.example');
    expect(main.fns.lockTitle).toHaveBeenCalled();
    expect(main.fns.setPopupPolicy).toHaveBeenCalledWith(decideWindowOpen);

    const blocked = { preventDefault: vi.fn() };
    main.handlers.navigate[0]?.(blocked, 'file:///etc/passwd');
    expect(blocked.preventDefault).toHaveBeenCalled();
    const fine = { preventDefault: vi.fn() };
    main.handlers.navigate[0]?.(fine, 'https://other.example/');
    expect(fine.preventDefault).not.toHaveBeenCalled();

    main.handlers.didNavigate[0]?.('https://login.club.example/x');
    expect(manager.host()).toBe('login.club.example');

    await manager.open('https://club.example/other');
    expect(create).toHaveBeenCalledTimes(1);
    expect(main.fns.focus).toHaveBeenCalled();
    expect(main.fns.loadURL).toHaveBeenCalledTimes(2);

    manager.close();
    expect(manager.isOpen()).toBe(false);
    expect(closed).toHaveBeenCalled();
  });

  it('reports a closed OS window once and forgets the host; a stale close does not re-fire', async () => {
    const first = fakeWindow();
    const second = fakeWindow();
    const wins = [first, second];
    const closed = vi.fn();
    const manager = createWebstreamWindowManager({
      createWindow: () => (wins.shift() ?? second).win,
      onClosed: closed,
    });
    await manager.open('https://club.example/');
    first.handlers.closed.forEach((h) => {
      h();
    }); // user clicked the window's X
    expect(closed).toHaveBeenCalledTimes(1);
    expect(manager.isOpen()).toBe(false);
    expect(manager.host()).toBeNull();

    await manager.open('https://club.example/');
    first.handlers.closed.forEach((h) => {
      h();
    }); // late duplicate event of the old window
    expect(closed).toHaveBeenCalledTimes(1);
    expect(manager.host()).toBe('club.example');
  });

  it('guards popups the same way and closes them with the main window', async () => {
    const main = fakeWindow();
    const popup = fakeWindow();
    const manager = createWebstreamWindowManager({ createWindow: () => main.win });
    await manager.open('https://club.example/');
    main.handlers.child[0]?.(popup.win);
    expect(popup.fns.lockTitle).toHaveBeenCalled();
    expect(popup.fns.setPopupPolicy).toHaveBeenCalledWith(decideWindowOpen);
    const blocked = { preventDefault: vi.fn() };
    popup.handlers.navigate[0]?.(blocked, 'javascript:1');
    expect(blocked.preventDefault).toHaveBeenCalled();
    manager.close();
    expect(popup.fns.close).toHaveBeenCalled();
  });

  it('survives a failing page load', async () => {
    const main = fakeWindow();
    main.fns.loadURL.mockRejectedValueOnce(new Error('ERR_NAME_NOT_RESOLVED'));
    const manager = createWebstreamWindowManager({ createWindow: () => main.win });
    await expect(manager.open('https://nope.example/')).resolves.toBeUndefined();
  });
});
