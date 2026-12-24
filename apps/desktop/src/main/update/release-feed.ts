// SPDX-License-Identifier: GPL-3.0-only
// Reads GitHub's answer about the latest release. Pure: everything untrusted is checked here.
import { z } from 'zod';

const MAX_NOTES = 5000;
const MAX_MSI_BYTES = 1024 ** 3;

export interface UpdateSource {
  /** GitHub API address of the latest release (drafts and pre-releases are never "latest"). */
  latestUrl: string;
  /** Every download must start with this. */
  downloadPrefix: string;
  /** Checked again after redirects. */
  isTrustedUrl: (url: string) => boolean;
}

const REPO = 'Forsti37/OpenFootballAnalyzer';

export const GITHUB_SOURCE: UpdateSource = {
  latestUrl: `https://api.github.com/repos/${REPO}/releases/latest`,
  downloadPrefix: `https://github.com/${REPO}/releases/download/`,
  isTrustedUrl: (url) => {
    if (!URL.canParse(url)) return false;
    const { protocol, hostname } = new URL(url);
    return (
      protocol === 'https:' &&
      /^((api\.)?github\.com|[\w-]+\.githubusercontent\.com)$/.test(hostname)
    );
  },
};

export interface Release {
  version: string;
  notes: string | null;
  url: string;
  size: number;
  sha256: string;
}

const VERSION = /^\d{1,5}\.\d{1,5}\.\d{1,5}$/;

const releaseSchema = z.object({
  tag_name: z.string(),
  body: z.string().nullish(),
  assets: z.array(
    z.object({
      name: z.string(),
      size: z.number().int().positive().max(MAX_MSI_BYTES),
      digest: z.string().nullish(),
      browser_download_url: z.string(),
    }),
  ),
});

export function isNewer(candidate: string, current: string): boolean {
  const [a, b] = [candidate, current].map((version) => version.split('.').map(Number));
  for (let index = 0; index < 3; index += 1) {
    const difference = (a?.[index] ?? 0) - (b?.[index] ?? 0);
    if (difference !== 0) return difference > 0;
  }
  return false;
}

/** Throws when the answer is not a complete OFA release: then nothing is installed. */
export function parseRelease(json: unknown, source: UpdateSource): Release {
  const { tag_name: tag, body, assets } = releaseSchema.parse(json);
  const version = tag.replace(/^v/, '');
  if (!VERSION.test(version)) throw new Error('Release has no version like 1.2.3');
  const name = `OpenFootballAnalyzer-${version}.msi`;
  const asset = assets.find((entry) => entry.name === name);
  const sha256 = /^sha256:([0-9a-f]{64})$/.exec(asset?.digest ?? '')?.[1];
  if (!asset || !sha256) throw new Error('Release has no installer with a checksum');
  const url = `${source.downloadPrefix}${tag}/${name}`;
  if (asset.browser_download_url !== url) throw new Error('Installer has an unexpected address');
  return { version, notes: body?.slice(0, MAX_NOTES) ?? null, url, size: asset.size, sha256 };
}
