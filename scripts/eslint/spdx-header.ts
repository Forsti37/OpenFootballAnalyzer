// SPDX-License-Identifier: GPL-3.0-only
// ESLint rule: every source file starts with the project's SPDX header (CONTRIBUTING.md).
import type { Rule } from 'eslint';

export const SPDX_HEADER = '// SPDX-License-Identifier: GPL-3.0-only';

export const spdxHeaderRule: Rule.RuleModule = {
  meta: {
    type: 'problem',
    docs: { description: `Require "${SPDX_HEADER}" as the first line` },
    fixable: 'code',
    schema: [],
    messages: { missing: `First line must be "${SPDX_HEADER}".` },
  },
  create(context) {
    return {
      Program(node) {
        const lines = context.sourceCode.lines;
        // Allow a shebang above the header for executable scripts.
        const headerLine = lines[0]?.startsWith('#!') ? 1 : 0;
        const current = lines[headerLine] ?? '';
        if (current.trim() === SPDX_HEADER) return;
        const lineStart = context.sourceCode.getIndexFromLoc({ line: headerLine + 1, column: 0 });
        context.report({
          node,
          loc: { line: headerLine + 1, column: 0 },
          messageId: 'missing',
          fix: (fixer) =>
            // A different SPDX identifier is replaced, never stacked under ours.
            current.trimStart().startsWith('// SPDX-License-Identifier:')
              ? fixer.replaceTextRange([lineStart, lineStart + current.length], SPDX_HEADER)
              : fixer.insertTextBeforeRange([lineStart, lineStart], `${SPDX_HEADER}\n`),
        });
      },
    };
  },
};

export const ofaPlugin = { rules: { 'spdx-header': spdxHeaderRule } };
