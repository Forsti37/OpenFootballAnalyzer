// SPDX-License-Identifier: GPL-3.0-only
// SYS-5: takes private data out of a text before it reaches a log file. Rather too much than too
// little: users send these files to strangers. Pure, so every rule is tested.

export interface RedactContext {
  /** Windows account, PC name and the like; replaced wherever they appear as a word. */
  privateWords: readonly string[];
  /** Folder of the app's own code. Paths inside stay readable, stack traces need them. */
  appRoot: string;
}

export type Redact = (text: string) => string;

/** Hosts every installation talks to. Any other host could name the club or its stream provider. */
const PUBLIC_HOSTS =
  /^(localhost|127\.0\.0\.1|(.+\.)?(googleapis\.com|google\.com|youtube\.com|youtube-nocookie\.com|github\.com|githubusercontent\.com))$/i;

const FILE_ENDINGS =
  'mp4|m4v|mov|mkv|webm|ts|m3u8|ofa|sqlite|json|xml|csv|txt|log|png|jpe?g|bin|html?|part|tmp';

/** Endings of the user's own files; unlike `.ts` or `.json` they never appear in a stack trace. */
const MEDIA_ENDINGS = 'mp4|m4v|mov|mkv|webm|m3u8|ofa|sqlite|csv|xml';

/** Folders inside a project: whatever follows them is a file name, which may contain spaces. */
const PROJECT_FOLDERS = 'media|renders|live|recordings?|segments|backups|exports';

/** A server name without `https://`, as network errors show it. */
const BARE_HOST =
  /(?<![\w.-])(?:[\w-]+\.)+(?:at|de|ch|li|it|com|net|org|eu|tv|io|info|biz|cloud|live|stream|video|sport|football|club|local|lan|example)(?![\w-])/gi;
const HOST_AFTER_KEYWORD =
  /\b((?:getaddrinfo|connect|query\w*) [A-Z_]+ |host(?:name)?["']?\s*[:=]?\s+["']?)([\w-]+(?:\.[\w-]+)*)/gi;

const redactHost = (host: string): string => (PUBLIC_HOSTS.test(host) ? host : '<host>');

const escapeRegExp = (text: string): string => text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');

function redactUrl(raw: string): string {
  try {
    const { protocol, hostname } = new URL(raw);
    return PUBLIC_HOSTS.test(hostname) ? `${protocol}//${hostname}/<…>` : '<url>';
  } catch {
    return '<url>';
  }
}

export function createRedactor({ privateWords, appRoot }: RedactContext): Redact {
  // Matches the root with either slash, as a path or as a file URL.
  const root = new RegExp(
    `(?:file:///)?${appRoot
      .split(/[\\/]+/)
      .filter(Boolean)
      .map((part) => escapeRegExp(part).replaceAll(' ', '(?: |%20)'))
      .join('[\\\\/]+')}(?=[\\\\/])`,
    'gi',
  );
  const words = privateWords
    .map((word) => word.trim())
    .filter((word) => word.length > 1)
    .sort((a, b) => b.length - a.length)
    .map(escapeRegExp);
  const word =
    words.length > 0
      ? new RegExp(`(?<![\\p{L}\\p{N}])(?:${words.join('|')})(?![\\p{L}\\p{N}])`, 'giu')
      : null;

  return (text) => {
    let out = text
      // Database errors repeat the values that were being saved: player names, notes.
      .replace(/\bparams: [\s\S]*?(?=\n\s+at .*:\d+:\d+\)?(?:\n|$)|$)/g, 'params: <removed>')
      // JSON.parse quotes the text it stumbled over, long texts as `..."part"...`.
      .replace(/"[\s\S]*"(?:\.{3})? is not valid JSON/g, '<text> is not valid JSON')
      .replace(/\b(cookies?|set-cookie|authorization)\b["']?\s*[:=,].*/gi, '$1: <secret>')
      .replace(/\bbearer\s+\S+/gi, 'Bearer <secret>')
      .replace(
        /\bGOCSPX-[\w-]+|\bya29\.[\w.-]+|\b1\/\/[\w-]{20,}|\beyJ[\w-]+\.[\w.-]+/g,
        '<secret>',
      )
      .replace(
        /\b([\w-]*(?:token|secret|password|passwd|api[_-]?key|signature|client_id))\b(["']?\s*[:=]\s*)["']?[^\s"',;&]+/gi,
        '$1$2<secret>',
      )
      .replace(root, '<app>')
      .replace(/\b(?!file:)[a-z][a-z\d+.-]*:\/\/[^\s"'<>]+/gi, redactUrl)
      // File names may contain spaces, quotes and brackets, so nothing after a path is safe.
      .replace(/(?:file:\/\/\/?|\b[a-z]:[\\/]|\\\\|(?<![:\w/])\/\/(?=\w))[^\n]*/gi, '<path>')
      .replace(new RegExp(`(?<![\\w>\\\\/.-])(?:${PROJECT_FOLDERS})[\\\\/][^\\n]*`, 'gi'), '<path>')
      .replace(new RegExp(`(["'\`])[^"'\`\\n]*\\.(${FILE_ENDINGS})\\1`, 'gi'), '<file>.$2')
      .replace(new RegExp(`[^\\s"'\`<>]+\\.(${MEDIA_ENDINGS})\\b(?!\\.\\w)`, 'gi'), '<file>.$1')
      .replace(/[\w.+-]+@[\w-]+(\.[\w-]+)+/g, '<email>')
      .replace(/\b(?!127\.0\.0\.1\b)\d{1,3}(\.\d{1,3}){3}\b/g, '<ip>')
      .replace(
        HOST_AFTER_KEYWORD,
        (_all, keyword: string, host: string) => keyword + redactHost(host),
      )
      .replace(BARE_HOST, redactHost);
    if (word) out = out.replace(word, '<private>');
    return out;
  };
}
