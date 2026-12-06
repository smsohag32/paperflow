// Runs Vitest from the project's real on-disk path.
// On Windows a terminal opened as `e:\...` gives a lowercase drive letter, while
// Node resolves Vitest's own files to `E:\...`. Vitest then loads two copies of
// its runtime and every suite fails with "Cannot read properties of undefined
// (reading 'config')". Re-launching from the real path keeps all paths identical.
import { spawnSync } from 'node:child_process'
import { realpathSync } from 'node:fs'
import { join } from 'node:path'

const cwd = realpathSync.native(process.cwd())
const vitestBin = join(cwd, 'node_modules', 'vitest', 'vitest.mjs')
const result = spawnSync(process.execPath, [vitestBin, ...process.argv.slice(2)], { cwd, stdio: 'inherit' })
process.exit(result.status ?? 1)
