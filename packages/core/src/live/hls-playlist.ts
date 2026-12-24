// SPDX-License-Identifier: GPL-3.0-only
// M5 LIVE-1: parse HLS master/media playlists for web-stream detection. Pure; core has no
// DOM `URL`, so URI resolution is implemented by hand. AES-128 is transport encryption the
// user's own session can fetch; SAMPLE-AES and Widevine/PlayReady/FairPlay KEYFORMATs are DRM.

export interface HlsVariant {
  /** Absolute URL of the variant's media playlist (resolved against baseUrl). */
  uri: string;
  width: number | null;
  height: number | null;
  bandwidth: number | null;
  /** NAME attribute (or the matching EXT-X-MEDIA NAME of its VIDEO group), else null. */
  name: string | null;
}

export type HlsPlaylist =
  | { kind: 'master'; variants: HlsVariant[]; drm: boolean }
  | { kind: 'media'; drm: boolean; encrypted: boolean; ended: boolean };

const MAX_VARIANTS = 50;
const MAX_MEDIA_URIS = 20_000;
const STREAM_INF = '#EXT-X-STREAM-INF:';
const MEDIA_TAG = '#EXT-X-MEDIA:';
const KEY_TAG = '#EXT-X-KEY:';
const SESSION_KEY_TAG = '#EXT-X-SESSION-KEY:';

const DRM_KEYFORMATS = new Set([
  'urn:uuid:edef8ba9-79d6-4ace-a3c8-27dcd51d21ed',
  'com.microsoft.playready',
  'urn:uuid:9a04f079-9840-4286-ab92-e65be0885f95',
  'com.apple.streamingkeydelivery',
]);

const HTTP_URL = /^(https?):\/\/([^/?#]+)(\/[^?#]*)?(?:\?[^#]*)?(?:#.*)?$/i;

interface HttpUrlParts {
  scheme: string;
  origin: string;
  path: string;
}

/** null when the text is not an HLS playlist (no #EXTM3U first non-empty line). */
export function parseHlsPlaylist(text: string, baseUrl: string): HlsPlaylist | null {
  const lines = splitPlaylistLines(text);
  if (!isHlsPlaylist(lines)) return null;

  const drm = lines.some((line) => isDrmKeyTag(line));
  if (lines.some((line) => line.startsWith(STREAM_INF))) {
    return { kind: 'master', variants: parseMasterVariants(lines, baseUrl), drm };
  }

  return {
    kind: 'media',
    drm,
    encrypted: lines.some((line) => isEncryptingKeyTag(line)),
    ended: lines.includes('#EXT-X-ENDLIST'),
  };
}

/**
 * True for a key tag line that is DRM (not recordable). Allowlist, not denylist: only
 * `METHOD=NONE` and plain `AES-128` with the `identity` KEYFORMAT (or none) are ordinary HLS
 * transport encryption; any other METHOD or KEYFORMAT is treated as DRM so an unknown scheme
 * is never recorded by accident.
 */
export function isDrmKeyTag(line: string): boolean {
  const trimmed = line.trim();
  const prefix = keyTagPrefix(trimmed);
  if (prefix === null) return false;

  const attrs = parseAttributeList(trimmed.slice(prefix.length));
  const method = (attrs.get('METHOD') ?? '').toUpperCase();
  if (method === 'NONE') return false;
  // SAMPLE-AES, SAMPLE-AES-CTR/CENC, unknown or missing METHOD: not plain AES-128.
  if (method !== 'AES-128') return true;

  const keyFormat = attrs.get('KEYFORMAT');
  if (keyFormat === undefined) return false;
  const format = keyFormat.toLowerCase();
  return format !== 'identity' || DRM_KEYFORMATS.has(format);
}

/**
 * Absolute URLs of everything a media playlist makes a recorder fetch: segments and every
 * `URI="…"` attribute (`#EXT-X-KEY`, `#EXT-X-MAP`, `#EXT-X-PART`, …). Non-http(s) references are
 * skipped (the recorder's protocol whitelist rejects them anyway). Capped at 20 000 entries.
 */
export function mediaPlaylistUris(text: string, baseUrl: string): string[] {
  const out: string[] = [];
  for (const line of splitPlaylistLines(text)) {
    if (out.length >= MAX_MEDIA_URIS) break;
    let ref: string | undefined;
    if (line === '') continue;
    if (line.startsWith('#')) {
      if (!line.startsWith('#EXT')) continue;
      const colon = line.indexOf(':');
      if (colon === -1) continue;
      ref = parseAttributeList(line.slice(colon + 1)).get('URI');
    } else {
      ref = line;
    }
    if (ref === undefined || ref.trim() === '') continue;
    try {
      out.push(resolvePlaylistUri(baseUrl, ref));
    } catch {
      // Unsupported scheme or unusable base: not fetchable by the recorder.
    }
  }
  return out;
}

/**
 * Resolve a playlist URI against an absolute http(s) base URL.
 * Core cannot use the DOM `URL` global, so scheme/path rules are applied directly.
 */
export function resolvePlaylistUri(base: string, uri: string): string {
  const ref = uri.trim();
  if (ref === '') throw new Error('Playlist URI is empty');

  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*):/.exec(ref);
  if (schemeMatch?.[1] !== undefined) {
    const scheme = schemeMatch[1].toLowerCase();
    if (scheme !== 'http' && scheme !== 'https') {
      throw new Error(`Unsupported playlist URI scheme: ${scheme}`);
    }
    return ref;
  }

  const parsedBase = parseHttpUrl(base);
  if (parsedBase === null) {
    throw new Error('Playlist base URL must be an absolute http(s) URL');
  }

  if (ref.startsWith('//')) return `${parsedBase.scheme}:${ref}`;
  if (ref.startsWith('/')) return `${parsedBase.origin}${ref}`;

  const { path: refPath, suffix } = splitPathAndSuffix(ref);
  const joined = `${directoryPath(parsedBase.path)}${refPath}`;
  return `${parsedBase.origin}${normalisePath(joined)}${suffix}`;
}

function splitPlaylistLines(text: string): string[] {
  const source = text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
  return source.split(/\r?\n/).map((line) => line.trim());
}

function isHlsPlaylist(lines: readonly string[]): boolean {
  for (const line of lines) {
    if (line === '') continue;
    return line === '#EXTM3U';
  }
  return false;
}

function parseMasterVariants(lines: readonly string[], baseUrl: string): HlsVariant[] {
  const groupNames = collectVideoGroupNames(lines);
  const variants: HlsVariant[] = [];
  let pendingAttrs: string | null = null;

  for (const line of lines) {
    if (pendingAttrs !== null) {
      if (isIgnorableLine(line)) continue;
      if (line.startsWith('#')) {
        // A tag before the URI means this STREAM-INF is incomplete; drop it.
        pendingAttrs = null;
      } else {
        if (variants.length < MAX_VARIANTS) {
          // A hostile page may list `file:`/`data:` variants: skip that one, keep the rest.
          const variant = buildVariant(pendingAttrs, line, baseUrl, groupNames);
          if (variant !== null) variants.push(variant);
        }
        pendingAttrs = null;
        continue;
      }
    }

    if (line.startsWith(STREAM_INF)) {
      pendingAttrs = line.slice(STREAM_INF.length);
    }
  }

  return variants;
}

function collectVideoGroupNames(lines: readonly string[]): Map<string, string> {
  const names = new Map<string, string>();
  for (const line of lines) {
    if (!line.startsWith(MEDIA_TAG)) continue;
    const attrs = parseAttributeList(line.slice(MEDIA_TAG.length));
    if ((attrs.get('TYPE') ?? '').toUpperCase() !== 'VIDEO') continue;
    const groupId = attrs.get('GROUP-ID');
    const name = attrs.get('NAME');
    if (groupId === undefined || name === undefined || names.has(groupId)) continue;
    names.set(groupId, name);
  }
  return names;
}

function buildVariant(
  attrList: string,
  uriLine: string,
  baseUrl: string,
  groupNames: ReadonlyMap<string, string>,
): HlsVariant | null {
  const attrs = parseAttributeList(attrList);
  const resolution = parseResolution(attrs.get('RESOLUTION'));
  const explicitName = attrs.get('NAME');
  const videoGroup = attrs.get('VIDEO');
  const groupName = videoGroup === undefined ? undefined : groupNames.get(videoGroup);

  let uri: string;
  try {
    uri = resolvePlaylistUri(baseUrl, uriLine);
  } catch {
    return null;
  }
  return {
    uri,
    width: resolution.width,
    height: resolution.height,
    bandwidth: parsePositiveInt(attrs.get('BANDWIDTH')),
    name: explicitName ?? groupName ?? null,
  };
}

function parseResolution(value: string | undefined): {
  width: number | null;
  height: number | null;
} {
  if (value === undefined) return { width: null, height: null };
  const match = /^(\d+)x(\d+)$/.exec(value);
  if (match?.[1] === undefined || match[2] === undefined) return { width: null, height: null };
  return { width: Number(match[1]), height: Number(match[2]) };
}

function parsePositiveInt(value: string | undefined): number | null {
  if (value === undefined || !/^\d+$/.test(value)) return null;
  return Number(value);
}

function isEncryptingKeyTag(line: string): boolean {
  if (!line.startsWith(KEY_TAG)) return false;
  const method = parseAttributeList(line.slice(KEY_TAG.length)).get('METHOD');
  return method !== undefined && method.toUpperCase() !== 'NONE';
}

function keyTagPrefix(line: string): string | null {
  if (line.startsWith(KEY_TAG)) return KEY_TAG;
  if (line.startsWith(SESSION_KEY_TAG)) return SESSION_KEY_TAG;
  return null;
}

function isIgnorableLine(line: string): boolean {
  // Blank lines and `#` comments that are not `#EXT…` tags.
  return line === '' || (line.startsWith('#') && !line.startsWith('#EXT'));
}

/**
 * HLS attribute lists: quoted values may contain commas, so a naive split on `,` is wrong.
 */
function parseAttributeList(list: string): Map<string, string> {
  const attrs = new Map<string, string>();
  let i = 0;
  while (i < list.length) {
    while (i < list.length && (list[i] === ',' || list[i] === ' ' || list[i] === '\t')) {
      i += 1;
    }
    if (i >= list.length) break;

    const eq = list.indexOf('=', i);
    if (eq === -1) break;
    const key = list.slice(i, eq).trim();
    i = eq + 1;
    if (key === '') break;

    let value: string;
    if (list[i] === '"') {
      i += 1;
      const close = list.indexOf('"', i);
      if (close === -1) {
        value = list.slice(i);
        i = list.length;
      } else {
        value = list.slice(i, close);
        i = close + 1;
      }
    } else {
      const comma = list.indexOf(',', i);
      if (comma === -1) {
        value = list.slice(i).trim();
        i = list.length;
      } else {
        value = list.slice(i, comma).trim();
        i = comma;
      }
    }
    attrs.set(key, value);
  }
  return attrs;
}

function parseHttpUrl(url: string): HttpUrlParts | null {
  const match = HTTP_URL.exec(url.trim());
  if (match?.[1] === undefined || match[2] === undefined) return null;
  const scheme = match[1].toLowerCase();
  const host = match[2];
  return { scheme, origin: `${scheme}://${host}`, path: match[3] ?? '/' };
}

function directoryPath(path: string): string {
  const slash = path.lastIndexOf('/');
  return path.slice(0, slash + 1);
}

function splitPathAndSuffix(uri: string): { path: string; suffix: string } {
  const query = uri.indexOf('?');
  const hash = uri.indexOf('#');
  let cut = uri.length;
  if (query !== -1) cut = query;
  if (hash !== -1 && hash < cut) cut = hash;
  return { path: uri.slice(0, cut), suffix: uri.slice(cut) };
}

function normalisePath(path: string): string {
  const trailingSlash = path.endsWith('/') && path.length > 1;
  const stack: string[] = [];
  for (const segment of path.split('/')) {
    if (segment === '' || segment === '.') continue;
    if (segment === '..') {
      stack.pop();
      continue;
    }
    stack.push(segment);
  }
  const normalised = `/${stack.join('/')}`;
  return trailingSlash && normalised !== '/' ? `${normalised}/` : normalised;
}
