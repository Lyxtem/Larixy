// SPDX-License-Identifier: Apache-2.0

// The package is "type": "module", so the CommonJS output under dist/cjs
// needs an explicit marker (and dist/esm gets one for symmetry) for Node
// to load each tree with the right module system.
import {writeFileSync} from 'node:fs';

writeFileSync(new URL('../dist/esm/package.json', import.meta.url), '{"type": "module"}\n');
writeFileSync(new URL('../dist/cjs/package.json', import.meta.url), '{"type": "commonjs"}\n');
