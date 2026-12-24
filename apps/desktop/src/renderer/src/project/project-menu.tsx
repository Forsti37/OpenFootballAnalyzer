// SPDX-License-Identifier: GPL-3.0-only
// Top-bar project menu (IO-4): export entries. Small accessible menu (role=menu, arrow keys,
// Esc, click-outside, focus return) — no dropdown primitive exists in @ofa/ui yet.
import type { InteropExportOfaResult } from '@ofa/ipc';
import { Button } from '@ofa/ui';
import { Download, MoreHorizontal } from 'lucide-react';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';

export interface ProjectMenuProps {
  /** Short status text shown by the app (toast area). */
  onNotice: (message: string) => void;
  /** Opens the Sportscode XML export dialog (rendered inside the tagging session). */
  onExportSportscode: () => void;
  /** Opens the tag CSV export dialog (IO-3). */
  onExportTagsCsv: () => void;
}

function baseName(path: string): string {
  return path.split(/[\\/]/).pop() ?? path;
}

export function ProjectMenu({
  onNotice,
  onExportSportscode,
  onExportTagsCsv,
}: ProjectMenuProps): React.JSX.Element {
  const { t } = useTranslation();
  const menuId = useId();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLButtonElement>(null);

  const close = (returnFocus: boolean): void => {
    setOpen(false);
    if (returnFocus) triggerRef.current?.focus();
  };

  useEffect(() => {
    if (!open) return undefined;
    rootRef.current?.querySelector<HTMLElement>('[role="menuitem"]')?.focus();
    const onPointerDown = (event: PointerEvent): void => {
      if (!rootRef.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
    };
  }, [open]);

  const onKeyDown = (event: React.KeyboardEvent): void => {
    if (event.key === 'Escape' && open) {
      event.stopPropagation();
      close(true);
      return;
    }
    if (!open || (event.key !== 'ArrowDown' && event.key !== 'ArrowUp')) return;
    const items = [...(rootRef.current?.querySelectorAll<HTMLElement>('[role="menuitem"]') ?? [])];
    if (items.length === 0) return;
    event.preventDefault();
    const index = items.indexOf(document.activeElement as HTMLElement);
    const step = event.key === 'ArrowDown' ? 1 : -1;
    items[(index + step + items.length) % items.length]?.focus();
  };

  const exportOfa = async (): Promise<void> => {
    close(true);
    let result: InteropExportOfaResult;
    try {
      result = await window.ofa.interop.exportOfa();
    } catch {
      onNotice(t('interop.export.errors.write_failed'));
      return;
    }
    if (result.ok) onNotice(t('interop.export.done', { name: baseName(result.path) }));
    else if (result.error !== 'cancelled') onNotice(t(`interop.export.errors.${result.error}`));
  };

  return (
    <div ref={rootRef} className="relative" onKeyDown={onKeyDown}>
      <Button
        ref={triggerRef}
        variant="ghost"
        size="icon"
        data-testid="project-menu"
        aria-label={t('interop.menu')}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-controls={open ? menuId : undefined}
        onClick={() => {
          setOpen((value) => !value);
        }}
      >
        <MoreHorizontal aria-hidden />
      </Button>
      {open && (
        <div
          id={menuId}
          role="menu"
          aria-label={t('interop.menu')}
          className="absolute left-0 top-full z-50 mt-1 min-w-52 rounded-md border border-border bg-surface-2 py-1 shadow-overlay"
        >
          <button
            type="button"
            role="menuitem"
            data-testid="project-menu-export-ofa"
            onClick={() => void exportOfa()}
            className="flex h-8 w-full items-center gap-2 px-3 text-left text-sm text-fg hover:bg-surface-3 focus-visible:bg-surface-3"
          >
            <Download aria-hidden className="size-4 shrink-0 text-fg-muted" />
            {t('interop.export.ofa')}
          </button>
          <button
            type="button"
            role="menuitem"
            data-testid="project-menu-export-sportscode"
            onClick={() => {
              close(false);
              onExportSportscode();
            }}
            className="flex h-8 w-full items-center gap-2 px-3 text-left text-sm text-fg hover:bg-surface-3 focus-visible:bg-surface-3"
          >
            <Download aria-hidden className="size-4 shrink-0 text-fg-muted" />
            {t('interop.export.sportscode')}
          </button>
          <button
            type="button"
            role="menuitem"
            data-testid="project-menu-export-tags-csv"
            onClick={() => {
              close(false);
              onExportTagsCsv();
            }}
            className="flex h-8 w-full items-center gap-2 px-3 text-left text-sm text-fg hover:bg-surface-3 focus-visible:bg-surface-3"
          >
            <Download aria-hidden className="size-4 shrink-0 text-fg-muted" />
            {t('interop.export.tagsCsv')}
          </button>
        </div>
      )}
    </div>
  );
}
