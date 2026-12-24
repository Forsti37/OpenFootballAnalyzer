// SPDX-License-Identifier: GPL-3.0-only
import { RuleTester } from 'eslint';
import { afterAll, describe, it } from 'vitest';
import { SPDX_HEADER, spdxHeaderRule } from './spdx-header.ts';

// RuleTester registers its cases through these static hooks; @types for eslint omit them.
Object.assign(RuleTester, { afterAll, describe, it });

new RuleTester().run('spdx-header', spdxHeaderRule, {
  valid: [
    { code: `${SPDX_HEADER}\nexport const a = 1;\n` },
    { code: `#!/usr/bin/env node\n${SPDX_HEADER}\nconsole.log(1);\n` },
  ],
  invalid: [
    {
      code: 'export const a = 1;\n',
      errors: [{ messageId: 'missing' }],
      output: `${SPDX_HEADER}\nexport const a = 1;\n`,
    },
    {
      code: '// SPDX-License-Identifier: MIT\nexport const a = 1;\n',
      errors: [{ messageId: 'missing' }],
      output: `${SPDX_HEADER}\nexport const a = 1;\n`,
    },
    {
      code: 'export const a = 1;\n// SPDX-License-Identifier: GPL-3.0-only\n',
      errors: [{ messageId: 'missing' }],
      output: `${SPDX_HEADER}\nexport const a = 1;\n// SPDX-License-Identifier: GPL-3.0-only\n`,
    },
    {
      code: '#!/usr/bin/env node\nconsole.log(1);\n',
      errors: [{ messageId: 'missing' }],
      output: `#!/usr/bin/env node\n${SPDX_HEADER}\nconsole.log(1);\n`,
    },
  ],
});
