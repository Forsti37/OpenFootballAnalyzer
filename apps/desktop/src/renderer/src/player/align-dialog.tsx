// SPDX-License-Identifier: GPL-3.0-only
// SYNC-2 align view: main video left, angle right. Mounted only while open.
import { formatBindingLabel, resolveKeymap, type ActionId, type KeymapOverrides } from '@ofa/core';
import type { AngleError, VideoSourceDto } from '@ofa/ipc';
import { Button, Dialog, DialogContent, Kbd } from '@ofa/ui';
import { Pause, Play } from 'lucide-react';
import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { bindingLabels } from '../i18n/binding-labels';
import { KEEPS_WORK_ATTRIBUTE } from '../hotkeys/hotkey-target';
import { useHotkeys } from '../hotkeys/use-hotkeys';
import { AlignPane } from './align-pane';
import { useAlign } from './use-align';

export interface AlignDialogProps {
  main: VideoSourceDto;
  angle: VideoSourceDto;
  /** Master time to open at. */
  startMs: number;
  keymap: KeymapOverrides;
  onSaved: () => void;
  onClose: () => void;
}

/** `+1.240 s`: how much later the angle started than the main video. */
function formatOffset(offsetMs: number): string {
  const sign = offsetMs < 0 ? '−' : '+';
  return `${sign}${(Math.abs(offsetMs) / 1000).toFixed(3)} s`;
}

export function AlignDialog({
  main,
  angle,
  startMs,
  keymap,
  onSaved,
  onClose,
}: AlignDialogProps): React.JSX.Element {
  const { t } = useTranslation();
  const align = useAlign(main, angle, startMs);
  const [error, setError] = useState<AngleError | 'failed' | null>(null);
  const [saving, setSaving] = useState(false);
  // By URL: a replaced file (finished download) gets a new chance.
  const [failedUrls, setFailedUrls] = useState<readonly string[]>([]);
  const broken = [main, angle].some((source) => failedUrls.includes(source.mediaUrl));
  const failure = (source: VideoSourceDto) => ({
    failed: failedUrls.includes(source.mediaUrl),
    onFailed: () => {
      setFailedUrls((urls) => [...urls, source.mediaUrl]);
    },
  });
  const linked = align.offsetMs !== null;
  const frameMs = Math.max(1, Math.round((angle.fps.den * 1000) / angle.fps.num));

  const chip = (id: ActionId): React.JSX.Element | null => {
    const binding = resolveKeymap(keymap).find((entry) => entry.action.id === id)?.bindings[0];
    return binding === undefined ? null : (
      <Kbd>{formatBindingLabel(binding, bindingLabels(t))}</Kbd>
    );
  };

  const nudges = [
    { id: 'align.back100', deltaMs: -100, label: '−100 ms' },
    { id: 'align.frameBack', deltaMs: -frameMs, label: t('player.align.frames', { frames: '−1' }) },
    {
      id: 'align.frameForward',
      deltaMs: frameMs,
      label: t('player.align.frames', { frames: '+1' }),
    },
    { id: 'align.forward100', deltaMs: 100, label: '+100 ms' },
  ] as const;

  useHotkeys({
    overrides: keymap,
    activeScopes: ['player', 'align'],
    insideDialog: true,
    handlers: {
      'player.playPause': align.togglePlay,
      'player.seekBack5': () => {
        align.seekBy(-5000);
      },
      'player.seekForward5': () => {
        align.seekBy(5000);
      },
      'player.seekBack10': () => {
        align.seekBy(-10_000);
      },
      'player.seekForward10': () => {
        align.seekBy(10_000);
      },
      'player.seekBack30': () => {
        align.seekBy(-30_000);
      },
      'player.frameBack': () => {
        align.stepFrames(-1);
      },
      'player.frameForward': () => {
        align.stepFrames(1);
      },
      'player.angle1': () => {
        align.setSide('main');
      },
      'player.angle2': () => {
        align.setSide('angle');
      },
      'edit.undo': align.undo,
      'edit.redo': align.redo,
      'align.sameMoment': () => {
        if (!broken) align.link();
      },
      'align.back100': () => {
        align.nudge(-100);
      },
      'align.forward100': () => {
        align.nudge(100);
      },
      'align.frameBack': () => {
        align.nudge(-frameMs);
      },
      'align.frameForward': () => {
        align.nudge(frameMs);
      },
    },
  });

  const save = async (): Promise<void> => {
    if (align.offsetMs === null) return;
    setSaving(true);
    setError(null);
    try {
      const result = await window.ofa.source.updateAngle({
        sourceId: angle.id,
        offsetMs: align.offsetMs,
      });
      if (result.ok) {
        onSaved();
        return;
      }
      setError(result.error);
    } catch {
      setError('failed');
    }
    setSaving(false);
  };

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) onClose();
      }}
    >
      <DialogContent
        size="xl"
        title={t('player.align.title', { angle: angle.label })}
        description={linked ? t('player.align.stepCheck') : t('player.align.stepFind')}
        closeLabel={t('actions.close')}
        data-testid="align-dialog"
        {...{ [KEEPS_WORK_ATTRIBUTE]: '' }}
        // A stray click beside the view must not drop the work; Esc and Cancel close it.
        onInteractOutside={(event) => {
          event.preventDefault();
        }}
        // Keep the focus off the buttons, so Space plays instead of pressing one.
        onOpenAutoFocus={(event) => {
          event.preventDefault();
          if (event.currentTarget instanceof HTMLElement) event.currentTarget.focus();
        }}
        footer={
          <>
            <Button variant="ghost" onClick={onClose}>
              {t('actions.cancel')}
            </Button>
            <Button
              variant="primary"
              data-testid="align-save"
              disabled={!linked || saving || broken}
              onClick={() => void save()}
            >
              {t('player.align.save')}
            </Button>
          </>
        }
      >
        <div className="flex flex-col gap-3">
          <div className="grid grid-cols-2 gap-3">
            <AlignPane
              testId="align-main"
              {...failure(main)}
              heading={t('player.align.main')}
              source={main}
              videoRef={align.mainRef}
              selected={align.side === 'main'}
              onSelect={() => {
                align.setSide('main');
              }}
              positionMs={align.mainMs}
              onSeek={(ms) => {
                align.seekTo('main', ms);
              }}
            />
            <AlignPane
              testId="align-angle"
              {...failure(angle)}
              heading={t('player.align.angle')}
              source={angle}
              videoRef={align.angleRef}
              selected={align.side === 'angle'}
              onSelect={() => {
                align.setSide('angle');
              }}
              positionMs={align.angleMs}
              onSeek={(ms) => {
                align.seekTo('angle', ms);
              }}
              missing={align.angleMissing}
            />
          </div>
          <div className="flex flex-wrap items-center gap-2">
            <Button
              size="icon"
              aria-label={t('player.align.playPause')}
              data-testid="align-play"
              onClick={align.togglePlay}
            >
              {align.playing ? <Pause aria-hidden /> : <Play aria-hidden />}
            </Button>
            {[-5000, 5000].map((deltaMs) => (
              <Button
                key={deltaMs}
                size="sm"
                aria-label={t(
                  deltaMs < 0
                    ? 'keymap.actions.player.seekBack5'
                    : 'keymap.actions.player.seekForward5',
                )}
                onClick={() => {
                  align.seekBy(deltaMs);
                }}
              >
                {deltaMs < 0 ? '−5' : '+5'}
              </Button>
            ))}
            {[-1, 1].map((frames) => (
              <Button
                key={frames}
                size="sm"
                aria-label={t(
                  frames < 0
                    ? 'keymap.actions.player.frameBack'
                    : 'keymap.actions.player.frameForward',
                )}
                onClick={() => {
                  align.stepFrames(frames);
                }}
              >
                {frames < 0 ? '‹' : '›'}
              </Button>
            ))}
            <div className="ml-auto flex flex-wrap items-center gap-2">
              {linked ? (
                <>
                  <span className="text-sm text-fg-muted">{t('player.align.nudge')}</span>
                  {nudges.map(({ id, deltaMs, label }) => (
                    <Button
                      key={id}
                      size="sm"
                      aria-label={t(`keymap.actions.${id}`)}
                      title={t(`keymap.actions.${id}`)}
                      data-testid={id}
                      onClick={() => {
                        align.nudge(deltaMs);
                      }}
                    >
                      <span className="font-mono tabular-nums">{label}</span>
                      {chip(id)}
                    </Button>
                  ))}
                  <span className="text-sm text-fg-muted">{t('player.align.offset')}</span>
                  <span className="font-mono text-sm tabular-nums" data-testid="align-offset">
                    {formatOffset(align.offsetMs ?? 0)}
                  </span>
                  <Button
                    size="sm"
                    variant="ghost"
                    data-testid="align-unlink"
                    onClick={align.unlink}
                  >
                    {t('player.align.unlink')}
                  </Button>
                </>
              ) : (
                <Button
                  variant="primary"
                  data-testid="align-link"
                  disabled={broken}
                  onClick={align.link}
                >
                  {t('player.align.sameMoment')}
                  {chip('align.sameMoment')}
                </Button>
              )}
            </div>
          </div>
          {error !== null && (
            <p role="alert" className="text-sm text-rating-bad" data-testid="align-error">
              {t(`player.angle.errors.${error}`)}
            </p>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
}
