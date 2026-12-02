// SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
// SPDX-License-Identifier: MIT

import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';
const runner=fileURLToPath(new URL('./check-imports.mjs',import.meta.url));
const result=spawnSync(process.execPath,['--experimental-vm-modules','--disable-warning=ExperimentalWarning',runner],{stdio:'inherit'});
if(result.error){console.error(result.error);process.exit(1);}
process.exitCode=result.status??1;
