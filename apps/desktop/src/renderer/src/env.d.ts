// SPDX-License-Identifier: GPL-3.0-only
/// <reference types="vite/client" />
import type { OfaApi } from '@ofa/ipc';

declare global {
  interface Window {
    readonly ofa: OfaApi;
  }
}
