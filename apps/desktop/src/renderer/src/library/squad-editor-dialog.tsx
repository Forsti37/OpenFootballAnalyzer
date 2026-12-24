// SPDX-License-Identifier: GPL-3.0-only
// PRJ-5: edit a season squad; CSV import preview uses @ofa/interop parseSquadCsv.
import { parseSquadCsv } from '@ofa/interop';
import { POSITION_IDS, type Player, type PositionId } from '@ofa/ipc';
import {
  Button,
  Dialog,
  DialogContent,
  Input,
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '@ofa/ui';
import { useEffect, useId, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { LIBRARY_ERROR_KEYS } from './library-errors';

export interface SquadEditorDialogProps {
  open: boolean;
  seasonId: string;
  seasonLabel: string;
  onOpenChange: (open: boolean) => void;
}

interface DraftPlayer {
  key: string;
  firstName: string;
  lastName: string;
  number: string;
  positions: PositionId[];
}

function toDraft(players: Player[]): DraftPlayer[] {
  return players.map((player) => ({
    key: player.id,
    firstName: player.firstName,
    lastName: player.lastName,
    number: String(player.number),
    positions: player.positions,
  }));
}

export function SquadEditorDialog({
  open,
  seasonId,
  seasonLabel,
  onOpenChange,
}: SquadEditorDialogProps): React.JSX.Element {
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      {open ? (
        <SquadEditorForm
          key={seasonId}
          seasonId={seasonId}
          seasonLabel={seasonLabel}
          onOpenChange={onOpenChange}
        />
      ) : null}
    </Dialog>
  );
}

function SquadEditorForm({
  seasonId,
  seasonLabel,
  onOpenChange,
}: Omit<SquadEditorDialogProps, 'open'>): React.JSX.Element {
  const { t } = useTranslation();
  const fileId = useId();
  const fileRef = useRef<HTMLInputElement>(null);
  const [draft, setDraft] = useState<DraftPlayer[]>([]);
  const [busy, setBusy] = useState(false);
  const [errorKey, setErrorKey] = useState<
    (typeof LIBRARY_ERROR_KEYS)[keyof typeof LIBRARY_ERROR_KEYS] | null
  >(null);
  const [csvErrors, setCsvErrors] = useState<{ line: number; message: string }[]>([]);
  const [csvPreviewCount, setCsvPreviewCount] = useState<number | null>(null);

  useEffect(() => {
    let cancelled = false;
    void window.ofa.library.listPlayers(seasonId).then((players) => {
      if (!cancelled) setDraft(toDraft(players));
    });
    return () => {
      cancelled = true;
    };
  }, [seasonId]);

  const addRow = (): void => {
    setDraft((current) => [
      ...current,
      {
        key: `new-${String(current.length)}-${String(Date.now())}`,
        firstName: '',
        lastName: '',
        number: '',
        positions: ['CM'],
      },
    ]);
  };

  const applyCsv = async (file: File): Promise<void> => {
    const buffer = new Uint8Array(await file.arrayBuffer());
    const parsed = parseSquadCsv(buffer);
    setCsvErrors(parsed.errors.map((error) => ({ line: error.line, message: error.message })));
    setCsvPreviewCount(parsed.rows.length);
    if (parsed.rows.length === 0) return;
    setDraft(
      parsed.rows.map((row, index) => ({
        key: `csv-${String(index)}-${String(row.line)}`,
        firstName: row.firstName,
        lastName: row.lastName,
        number: String(row.number),
        positions: row.positions,
      })),
    );
  };

  const save = async (): Promise<void> => {
    setBusy(true);
    setErrorKey(null);
    try {
      const players = draft.map((row) => {
        const number = Number.parseInt(row.number, 10);
        if (!Number.isFinite(number) || row.firstName.trim() === '' || row.lastName.trim() === '') {
          throw new Error('invalid');
        }
        return {
          firstName: row.firstName.trim(),
          lastName: row.lastName.trim(),
          number,
          positions: row.positions.length > 0 ? row.positions : (['CM'] as PositionId[]),
        };
      });
      const result = await window.ofa.library.replaceSquad({ seasonId, players });
      if (!result.ok) {
        setErrorKey(LIBRARY_ERROR_KEYS[result.error]);
        return;
      }
      onOpenChange(false);
    } catch {
      setErrorKey(LIBRARY_ERROR_KEYS.invalid);
    } finally {
      setBusy(false);
    }
  };

  return (
    <DialogContent
      title={t('library.squad.title', { season: seasonLabel })}
      description={t('library.squad.hint')}
      closeLabel={t('actions.close')}
      size="lg"
      footer={
        <>
          <Button
            variant="ghost"
            onClick={() => {
              onOpenChange(false);
            }}
          >
            {t('actions.cancel')}
          </Button>
          <Button
            variant="primary"
            disabled={busy}
            onClick={() => {
              void save();
            }}
          >
            {t('actions.save')}
          </Button>
        </>
      }
    >
      <div className="flex flex-col gap-3">
        <div className="flex flex-wrap gap-2">
          <Button onClick={addRow}>{t('library.squad.addPlayer')}</Button>
          <Button
            onClick={() => {
              fileRef.current?.click();
            }}
          >
            {t('library.squad.importCsv')}
          </Button>
          <input
            ref={fileRef}
            id={fileId}
            type="file"
            accept=".csv,text/csv"
            className="sr-only"
            onChange={(event) => {
              const file = event.target.files?.[0];
              event.target.value = '';
              if (file) void applyCsv(file);
            }}
          />
        </div>

        {csvPreviewCount !== null && (
          <p className="text-xs text-fg-muted">
            {t('library.squad.csvPreview', { count: csvPreviewCount, errors: csvErrors.length })}
          </p>
        )}
        {csvErrors.length > 0 && (
          <ul className="max-h-24 overflow-auto rounded-sm border border-border bg-surface-2 p-2 text-xs text-rating-bad">
            {csvErrors.map((error) => (
              <li key={`${String(error.line)}-${error.message}`}>
                {t('library.squad.csvLineError', { line: error.line, message: error.message })}
              </li>
            ))}
          </ul>
        )}

        <div className="max-h-(--layout-scroll-max-h) overflow-auto rounded-sm border border-border">
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead className="w-16">{t('library.squad.number')}</TableHead>
                <TableHead>{t('library.squad.firstName')}</TableHead>
                <TableHead>{t('library.squad.lastName')}</TableHead>
                <TableHead>{t('library.squad.positions')}</TableHead>
                <TableHead className="w-20" />
              </TableRow>
            </TableHeader>
            <TableBody>
              {draft.length === 0 ? (
                <TableRow>
                  <TableCell colSpan={5} className="text-fg-muted">
                    {t('library.squad.empty')}
                  </TableCell>
                </TableRow>
              ) : (
                draft.map((row) => (
                  <TableRow key={row.key}>
                    <TableCell>
                      <Input
                        value={row.number}
                        inputMode="numeric"
                        className="font-mono"
                        onChange={(event) => {
                          setDraft((current) =>
                            current.map((item) =>
                              item.key === row.key ? { ...item, number: event.target.value } : item,
                            ),
                          );
                        }}
                      />
                    </TableCell>
                    <TableCell>
                      <Input
                        value={row.firstName}
                        onChange={(event) => {
                          setDraft((current) =>
                            current.map((item) =>
                              item.key === row.key
                                ? { ...item, firstName: event.target.value }
                                : item,
                            ),
                          );
                        }}
                      />
                    </TableCell>
                    <TableCell>
                      <Input
                        value={row.lastName}
                        onChange={(event) => {
                          setDraft((current) =>
                            current.map((item) =>
                              item.key === row.key
                                ? { ...item, lastName: event.target.value }
                                : item,
                            ),
                          );
                        }}
                      />
                    </TableCell>
                    <TableCell>
                      <select
                        multiple
                        value={row.positions}
                        aria-label={t('library.squad.positions')}
                        className="h-16 w-full rounded-sm border border-border bg-surface-2 px-1 text-xs text-fg"
                        onChange={(event) => {
                          const selected = Array.from(event.target.selectedOptions).map(
                            (option) => option.value as PositionId,
                          );
                          setDraft((current) =>
                            current.map((item) =>
                              item.key === row.key ? { ...item, positions: selected } : item,
                            ),
                          );
                        }}
                      >
                        {POSITION_IDS.map((position) => (
                          <option key={position} value={position}>
                            {t(`library.positions.${position}`)}
                          </option>
                        ))}
                      </select>
                    </TableCell>
                    <TableCell>
                      <Button
                        variant="ghost"
                        onClick={() => {
                          setDraft((current) => current.filter((item) => item.key !== row.key));
                        }}
                      >
                        {t('library.squad.remove')}
                      </Button>
                    </TableCell>
                  </TableRow>
                ))
              )}
            </TableBody>
          </Table>
        </div>

        {errorKey && (
          <p role="alert" className="text-sm text-rating-bad">
            {t(errorKey)}
          </p>
        )}
      </div>
    </DialogContent>
  );
}
