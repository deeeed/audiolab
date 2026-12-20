const path = require('node:path')

const monorepoRoot = path.resolve(__dirname, '..')

// Folders that recipe runs and agent tools write to.
// Keep in sync with ignore_dirs in the root .watchmanconfig.
const ARTIFACT_DIRS = [
    '.task',
    'temp',
    '.farmslot',
    '.agent',
    '.runs',
    '.omx',
    'test-artifacts',
]

const escapeRegExp = (value) => value.replace(/[\\^$.*+?()[\]{}|]/g, '\\$&')

/**
 * Adds the artifact folders to a Metro blockList, so that writing to them doesn't
 * trigger Fast Refresh. They are blocked at the repo root and directly inside each
 * app, because every app's Metro watches the whole repo. A source folder called
 * `temp` deeper in the tree still works.
 *
 * Extra folders, absolute or relative to those same places:
 * - METRO_ADDITIONAL_ARTIFACT_DIRS: comma-separated list
 * - FARMSLOT_RECIPE_ARTIFACTS_DIR: one folder
 */
function withArtifactBlockList(blockList) {
    const existing = [blockList ?? []].flat()
    const dirs = [
        ...ARTIFACT_DIRS,
        ...(process.env.METRO_ADDITIONAL_ARTIFACT_DIRS ?? '').split(','),
        process.env.FARMSLOT_RECIPE_ARTIFACTS_DIR ?? '',
    ]
        .map((dir) => dir.trim())
        .filter(Boolean)

    const anchor = `${escapeRegExp(monorepoRoot)}[\\\\/](?:apps[\\\\/][^\\\\/]+[\\\\/])?`
    const patterns = dirs.map((dir) => {
        const normalized = escapeRegExp(path.normalize(dir).replace(/[\\/]+$/, ''))
        return `^${path.isAbsolute(dir) ? '' : anchor}${normalized}(?:[\\\\/]|$)`
    })

    // Metro refuses to combine patterns whose flags differ.
    const flags = existing[0]?.flags ?? ''
    return [...existing, new RegExp(patterns.join('|'), flags)]
}

module.exports = { withArtifactBlockList }
