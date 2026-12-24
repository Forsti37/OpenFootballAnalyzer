// SPDX-License-Identifier: GPL-3.0-only
// Vite `?raw` imports (used by the golden-file tests to read files without node types).
declare module '*?raw' {
  const content: string;
  export default content;
}
