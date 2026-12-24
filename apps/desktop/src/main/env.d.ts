// SPDX-License-Identifier: GPL-3.0-only
// Build-time variables electron-vite exposes to the main bundle (`MAIN_VITE_` prefix, from
// `.env.local` or CI secrets; never committed).
interface ImportMetaEnv {
  readonly MAIN_VITE_GOOGLE_CLIENT_ID?: string;
  readonly MAIN_VITE_GOOGLE_CLIENT_SECRET?: string;
}

interface ImportMeta {
  readonly env: ImportMetaEnv;
}
