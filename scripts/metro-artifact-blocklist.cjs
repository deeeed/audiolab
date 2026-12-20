const fs = require('node:fs')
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

// Blocking one of these would hide the app itself from Metro.
const holdsSources = (dir) =>
    dir === '.' ||
    /(^|[\\/])(\.\.|node_modules)([\\/]|$)/.test(dir) ||
    /^apps([\\/][^\\/]+)?$/.test(dir)

function additionalDirs() {
    return (process.env.METRO_ADDITIONAL_ARTIFACT_DIRS ?? '')
        .split(',')
        .map((dir) => dir.trim())
        .filter(Boolean)
        .map((dir) => {
            const normalized = path.normalize(dir).replace(/[\\/]+$/, '')
            if (
                path.isAbsolute(dir) ||
                holdsSources(dir) ||
                holdsSources(normalized)
            ) {
                throw new Error(
                    `METRO_ADDITIONAL_ARTIFACT_DIRS takes artifact folders relative to the repo, got "${dir}"`
                )
            }
            return normalized
        })
}

function recipeArtifactsDir() {
    const value = process.env.FARMSLOT_RECIPE_ARTIFACTS_DIR
    if (!value) return []
    const resolved = path.resolve(value)
    // Check this before resolving symlinks: node_modules links to our packages.
    if (/[\\/]node_modules([\\/]|$)/i.test(resolved)) return []
    // Resolve symlinks and letter case, so the path matches the one Metro reports.
    // The folder may not exist yet, so resolve its nearest existing parent.
    let existing = resolved
    while (!fs.existsSync(existing)) existing = path.dirname(existing)
    const dir = path.relative(
        fs.realpathSync.native(monorepoRoot),
        path.join(
            fs.realpathSync.native(existing),
            path.relative(existing, resolved)
        )
    )
    // Metro doesn't watch folders outside the repo.
    return !dir || path.isAbsolute(dir) || holdsSources(dir) ? [] : [dir]
}

/**
 * Adds the artifact folders to a Metro blockList, so that writing to them doesn't
 * trigger Fast Refresh. They are blocked at the repo root and directly inside each
 * app, because every app's Metro watches the whole repo. A source folder called
 * `temp` deeper in the tree still works.
 *
 * METRO_ADDITIONAL_ARTIFACT_DIRS adds folders to block in those same places
 * (comma-separated, relative). FARMSLOT_RECIPE_ARTIFACTS_DIR blocks that one path.
 */
function withArtifactBlockList(blockList) {
    const existing = [blockList ?? []].flat()
    const sharedDirs = [...ARTIFACT_DIRS, ...additionalDirs()]
        .map(escapeRegExp)
        .join('|')
    const places = [
        `(?:apps[\\\\/][^\\\\/]+[\\\\/])?(?:${sharedDirs})`,
        ...recipeArtifactsDir().map(escapeRegExp),
    ]
    const pattern = new RegExp(
        `^${escapeRegExp(monorepoRoot)}[\\\\/](?:${places.join('|')})(?:[\\\\/]|$)`,
        // Metro refuses to combine patterns whose flags differ.
        existing[0]?.flags ?? ''
    )
    return [...existing, pattern]
}

module.exports = { withArtifactBlockList }
