import { existsSync, readFileSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const read = (...segments: string[]) => readFileSync(join(...segments), 'utf-8').trim()

/** Reads the checked-out commit from the git files, without running git. */
export function readBuildCommit(repoRoot: string): string | undefined {
    try {
        // In a linked worktree, .git is a file that points to the worktree's git directory.
        let gitDir = join(repoRoot, '.git')
        if (statSync(gitDir).isFile()) {
            gitDir = resolve(repoRoot, read(gitDir).replace(/^gitdir: /, ''))
        }
        const head = read(gitDir, 'HEAD')
        if (!head.startsWith('ref: ')) return head

        // Branches live in the main git directory, which worktrees share.
        const ref = head.slice('ref: '.length)
        const commonDir = existsSync(join(gitDir, 'commondir'))
            ? resolve(gitDir, read(gitDir, 'commondir'))
            : gitDir
        if (existsSync(join(commonDir, ref))) return read(commonDir, ref)

        const packed = read(commonDir, 'packed-refs')
            .split('\n')
            .find((line) => line.endsWith(` ${ref}`))
        return packed?.split(' ')[0]
    } catch {
        return undefined
    }
}
