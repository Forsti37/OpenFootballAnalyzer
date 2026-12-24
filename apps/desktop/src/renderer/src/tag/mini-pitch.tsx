// SPDX-License-Identifier: GPL-3.0-only
// TAG-5 mini pitch: optional position, never required. Always normalised (own goal left,
// attacking right); faint 3 × 5 zone grid so the analyst sees which zone a click lands in.
// Keyboard: arrows move the marker by 5 % (Shift = 1 %), Delete/Backspace clears.
import { normalisePitchPos, type PitchPos } from '@ofa/core';
import { Button } from '@ofa/ui';
import { X } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { useZoneLabel } from './zone-label';

const W = 105;
const H = 68;

export interface MiniPitchProps {
  value: PitchPos | null;
  onChange: (pos: PitchPos | null) => void;
  readOnly: boolean;
}

export function MiniPitch({ value, onChange, readOnly }: MiniPitchProps): React.JSX.Element {
  const { t } = useTranslation();
  const zoneLabel = useZoneLabel();

  const setFromPointer = (event: React.PointerEvent<SVGSVGElement>): void => {
    if (readOnly) return;
    const rect = event.currentTarget.getBoundingClientRect();
    onChange(
      normalisePitchPos({
        x: (event.clientX - rect.left) / rect.width,
        y: (event.clientY - rect.top) / rect.height,
      }),
    );
  };

  const onKeyDown = (event: React.KeyboardEvent<HTMLDivElement>): void => {
    if (readOnly || event.ctrlKey || event.altKey || event.metaKey) return;
    const step = event.shiftKey ? 0.01 : 0.05;
    const base = value ?? { x: 0.5, y: 0.5 };
    const moves: Record<string, PitchPos> = {
      ArrowLeft: { x: base.x - step, y: base.y },
      ArrowRight: { x: base.x + step, y: base.y },
      ArrowUp: { x: base.x, y: base.y - step },
      ArrowDown: { x: base.x, y: base.y + step },
    };
    const next = moves[event.key];
    const clear = event.key === 'Delete' || event.key === 'Backspace';
    if (!next && !clear) return;
    // Arrows/Delete are transport/tagging hotkeys on window; while the pitch has focus they
    // move the marker instead, so keep them from reaching the window-level dispatcher.
    event.preventDefault();
    event.stopPropagation();
    onChange(clear ? null : normalisePitchPos(value === null ? base : (next ?? base)));
  };

  const description = value ? zoneLabel(value) : t('pitch.none');

  return (
    <div className="flex flex-col gap-1">
      <div className="flex items-center justify-between">
        <span className="text-2xs text-fg-muted">{t('pitch.title')}</span>
        <span className="text-2xs text-fg-muted" data-testid="pitch-zone">
          {description}
        </span>
      </div>
      <div className="flex items-start gap-1">
        <div
          role="application"
          aria-roledescription={t('pitch.roleDescription')}
          aria-label={`${t('pitch.title')}: ${description}. ${t('pitch.keyboardHint')}`}
          tabIndex={readOnly ? -1 : 0}
          onKeyDown={onKeyDown}
          // A click/tap sets the position without taking focus: arrows must keep seeking the
          // video during a live match. Keyboard users reach the pitch with Tab.
          onMouseDown={(event) => {
            event.preventDefault();
          }}
          className="min-w-0 flex-1 rounded-sm focus-visible:outline-2 focus-visible:outline-accent"
          data-testid="mini-pitch"
        >
          <svg
            viewBox={`0 0 ${W} ${H}`}
            className={readOnly ? 'block w-full' : 'block w-full cursor-crosshair touch-none'}
            onPointerDown={setFromPointer}
            aria-hidden="true"
          >
            <rect width={W} height={H} rx="1" className="fill-surface-2" />
            <g className="stroke-fg-faint" strokeWidth="0.25" strokeDasharray="1 1.5" fill="none">
              {[1, 2].map((i) => (
                <line key={`t${i}`} x1={(W / 3) * i} y1="0" x2={(W / 3) * i} y2={H} />
              ))}
              {[1, 2, 3, 4].map((i) => (
                <line key={`c${i}`} x1="0" y1={(H / 5) * i} x2={W} y2={(H / 5) * i} />
              ))}
            </g>
            <g className="stroke-fg-muted" strokeWidth="0.4" fill="none">
              <rect x="0.2" y="0.2" width={W - 0.4} height={H - 0.4} />
              <line x1={W / 2} y1="0" x2={W / 2} y2={H} />
              <circle cx={W / 2} cy={H / 2} r="9.15" />
              <rect x="0.2" y={(H - 40.3) / 2} width="16.5" height="40.3" />
              <rect x={W - 16.7} y={(H - 40.3) / 2} width="16.5" height="40.3" />
              <rect x="0.2" y={(H - 18.3) / 2} width="5.5" height="18.3" />
              <rect x={W - 5.7} y={(H - 18.3) / 2} width="5.5" height="18.3" />
            </g>
            {value ? (
              <circle
                cx={value.x * W}
                cy={value.y * H}
                r="2.2"
                className="fill-accent stroke-bg"
                strokeWidth="0.6"
                data-testid="pitch-marker"
              />
            ) : null}
          </svg>
        </div>
        <Button
          variant="ghost"
          size="icon"
          aria-label={t('pitch.clear')}
          disabled={readOnly || value === null}
          onClick={() => {
            onChange(null);
          }}
        >
          <X />
        </Button>
      </div>
    </div>
  );
}
