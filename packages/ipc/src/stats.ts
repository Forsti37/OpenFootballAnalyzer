// SPDX-License-Identifier: GPL-3.0-only
// TAG-9 stats matrix export. The renderer sends text + a name hint, never a path (AGENTS §9).
import { z } from 'zod';

export const statsExportCsvSchema = z
  .object({
    csv: z.string().max(5_000_000),
    suggestedName: z.string().min(1).max(120),
  })
  .strict();
export type StatsExportCsv = z.infer<typeof statsExportCsvSchema>;

export const statsExportCsvResultSchema = z.discriminatedUnion('ok', [
  z.object({ ok: z.literal(true), path: z.string() }),
  z.object({ ok: z.literal(false), error: z.enum(['cancelled', 'write_failed']) }),
]);
export type StatsExportCsvResult = z.infer<typeof statsExportCsvResultSchema>;
