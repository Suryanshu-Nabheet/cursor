import { ipcMain } from 'electron'
import * as cp from 'child_process'
import log from 'electron-log'

const execFile = cp.execFile

function runGit(
    args: string[],
    cwd?: string
): Promise<{ stdout: string; stderr: string }> {
    return new Promise((resolve, reject) => {
        execFile(
            'git',
            args,
            { cwd, encoding: 'utf8' },
            (error, stdout, stderr) => {
                if (error) reject(error)
                else resolve({ stdout, stderr })
            }
        )
    })
}

async function assertBranchName(
    rootPath: string,
    branch: unknown
): Promise<string> {
    if (typeof branch !== 'string' || !branch) {
        throw new Error('A branch name is required')
    }
    await runGit(['check-ref-format', '--branch', branch], rootPath)
    return branch
}

function assertRemoteName(remote: unknown): string {
    if (
        typeof remote !== 'string' ||
        !/^[A-Za-z0-9][A-Za-z0-9._-]*$/.test(remote)
    ) {
        throw new Error('Invalid Git remote name')
    }
    return remote
}

export default function setupGitIpcs() {
    // Initialize a new Git repository
    ipcMain.handle('git_init', async (event, { rootPath }) => {
        try {
            log.info(`Initializing git repository in ${rootPath}`)
            await runGit(['init'], rootPath)
            return { success: true }
        } catch (error: any) {
            log.error('Git init error:', error)
            return { success: false, error: error.message }
        }
    })

    // Clone a repository
    ipcMain.handle('git_clone', async (event, { url, path: localPath }) => {
        try {
            log.info(`Cloning ${url} into ${localPath}`)
            await runGit(['clone', '--', url, localPath])
            return { success: true }
        } catch (error: any) {
            log.error('Git clone error:', error)
            return { success: false, error: error.message }
        }
    })

    // Get repository status
    ipcMain.handle('git_status', async (event, { rootPath }) => {
        try {
            const { stdout } = await runGit(['status', '--porcelain'], rootPath)
            return stdout
                .split('\n')
                .filter(Boolean)
                .map((line) => {
                    const status = line.substring(0, 2)
                    const file = line.substring(3)
                    return { status, file }
                })
        } catch (error) {
            return []
        }
    })

    // Get current branch name
    ipcMain.handle('git_current_branch', async (event, { rootPath }) => {
        try {
            const { stdout } = await runGit(
                ['rev-parse', '--abbrev-ref', 'HEAD'],
                rootPath
            )
            return { success: true, branch: stdout.trim() }
        } catch (error: any) {
            return { success: false, branch: null, error: error.message }
        }
    })

    // Get all branches
    ipcMain.handle('git_branches', async (event, { rootPath }) => {
        try {
            const { stdout } = await runGit(['branch', '-a'], rootPath)
            const branches = stdout
                .split('\n')
                .filter(Boolean)
                .map((line) => ({
                    name: line.replace('*', '').trim(),
                    current: line.startsWith('*'),
                }))
            return { success: true, branches }
        } catch (error: any) {
            return { success: false, branches: [], error: error.message }
        }
    })

    // Create a new branch
    ipcMain.handle('git_create_branch', async (event, { rootPath, name }) => {
        try {
            await runGit(
                ['checkout', '-b', await assertBranchName(rootPath, name)],
                rootPath
            )
            return { success: true }
        } catch (error: any) {
            return { success: false, error: error.message }
        }
    })

    // Switch to a branch
    ipcMain.handle('git_checkout', async (event, { rootPath, branch }) => {
        try {
            await runGit(
                ['checkout', await assertBranchName(rootPath, branch)],
                rootPath
            )
            return { success: true }
        } catch (error: any) {
            return { success: false, error: error.message }
        }
    })

    // Delete a branch
    ipcMain.handle('git_delete_branch', async (event, { rootPath, branch }) => {
        try {
            await runGit(
                ['branch', '-d', await assertBranchName(rootPath, branch)],
                rootPath
            )
            return { success: true }
        } catch (error: any) {
            return { success: false, error: error.message }
        }
    })

    // Stage files
    ipcMain.handle('git_add', async (event, { rootPath, files }) => {
        try {
            const fileList = Array.isArray(files) ? files : [files]
            await runGit(['add', '--', ...fileList], rootPath)
            return { success: true }
        } catch (error: any) {
            return { success: false, error: error.message }
        }
    })

    // Unstage files
    ipcMain.handle('git_unstage', async (event, { rootPath, files }) => {
        try {
            const fileList = Array.isArray(files) ? files : [files]
            await runGit(['reset', '--', ...fileList], rootPath)
            return { success: true }
        } catch (error: any) {
            return { success: false, error: error.message }
        }
    })

    // Commit changes
    ipcMain.handle('git_commit', async (event, { rootPath, message }) => {
        try {
            await runGit(['commit', '-m', message], rootPath)
            return { success: true }
        } catch (error: any) {
            return { success: false, error: error.message }
        }
    })

    // Push to remote
    ipcMain.handle('git_push', async (event, { rootPath, remote, branch }) => {
        try {
            const remoteName = assertRemoteName(remote || 'origin')
            const branchName = branch || 'HEAD'
            log.info(`Pushing to ${remoteName} ${branchName}`)
            const { stdout, stderr } = await runGit(
                ['push', '--', remoteName, branchName],
                rootPath
            )
            return { success: true, output: stdout || stderr }
        } catch (error: any) {
            log.error('Git push error:', error)
            return { success: false, error: error.message }
        }
    })

    // Pull from remote
    ipcMain.handle('git_pull', async (event, { rootPath, remote, branch }) => {
        try {
            const remoteName = assertRemoteName(remote || 'origin')
            const branchName = branch || ''
            log.info(`Pulling from ${remoteName} ${branchName}`)
            const args = ['pull', '--', remoteName]
            if (branchName) args.push(branchName)
            const { stdout, stderr } = await runGit(args, rootPath)
            return { success: true, output: stdout || stderr }
        } catch (error: any) {
            log.error('Git pull error:', error)
            return { success: false, error: error.message }
        }
    })

    // Fetch from remote
    ipcMain.handle('git_fetch', async (event, { rootPath }) => {
        try {
            await runGit(['fetch', '--all'], rootPath)
            return { success: true }
        } catch (error: any) {
            return { success: false, error: error.message }
        }
    })

    // Get remotes
    ipcMain.handle('git_remotes', async (event, { rootPath }) => {
        try {
            const { stdout } = await runGit(['remote', '-v'], rootPath)
            const remotes = stdout
                .split('\n')
                .filter(Boolean)
                .map((line) => {
                    const [name, url, type] = line.split(/\s+/)
                    return { name, url, type: type?.replace(/[()]/g, '') }
                })
            return { success: true, remotes }
        } catch (error: any) {
            return { success: false, remotes: [], error: error.message }
        }
    })

    // Add remote
    ipcMain.handle('git_add_remote', async (event, { rootPath, name, url }) => {
        try {
            await runGit(
                ['remote', 'add', '--', assertRemoteName(name), url],
                rootPath
            )
            return { success: true }
        } catch (error: any) {
            return { success: false, error: error.message }
        }
    })

    // Remove remote
    ipcMain.handle('git_remove_remote', async (event, { rootPath, name }) => {
        try {
            await runGit(['remote', 'remove', assertRemoteName(name)], rootPath)
            return { success: true }
        } catch (error: any) {
            return { success: false, error: error.message }
        }
    })

    // Get commit log
    ipcMain.handle('git_log', async (event, { rootPath, limit }) => {
        try {
            const maxCount =
                Number.isInteger(limit) && limit > 0
                    ? Math.min(limit, 1000)
                    : 10
            const { stdout } = await runGit(
                ['log', '--oneline', '-n', String(maxCount)],
                rootPath
            )
            return stdout
                .split('\n')
                .filter(Boolean)
                .map((line) => {
                    const [hash, ...msg] = line.split(' ')
                    return { hash, message: msg.join(' ') }
                })
        } catch (error) {
            return []
        }
    })

    // Check if directory is a git repository
    ipcMain.handle('git_is_repo', async (event, { rootPath }) => {
        try {
            await runGit(['rev-parse', '--git-dir'], rootPath)
            return { success: true, isRepo: true }
        } catch (error) {
            return { success: true, isRepo: false }
        }
    })

    // Get git config
    ipcMain.handle('git_config_get', async (event, { rootPath, key }) => {
        try {
            const { stdout } = await runGit(['config', '--get', key], rootPath)
            return { success: true, value: stdout.trim() }
        } catch (error: any) {
            return { success: false, value: null, error: error.message }
        }
    })

    // Set git config
    ipcMain.handle(
        'git_config_set',
        async (event, { rootPath, key, value }) => {
            try {
                await runGit(['config', key, value], rootPath)
                return { success: true }
            } catch (error: any) {
                return { success: false, error: error.message }
            }
        }
    )

    // Get diff
    ipcMain.handle('git_diff', async (event, { rootPath, file, mode }) => {
        try {
            const args = ['diff']
            if (mode === 'staged') args.push('--cached')
            else if (mode === 'head') args.push('HEAD')
            if (file) args.push('--', file)
            const { stdout } = await runGit(args, rootPath)
            return { success: true, diff: stdout }
        } catch (error: any) {
            return { success: false, diff: '', error: error.message }
        }
    })

    // Stash changes
    ipcMain.handle('git_stash', async (event, { rootPath, message }) => {
        try {
            const args = ['stash']
            if (message) args.push('push', '-m', message)
            await runGit(args, rootPath)
            return { success: true }
        } catch (error: any) {
            return { success: false, error: error.message }
        }
    })

    // Apply stash
    ipcMain.handle('git_stash_pop', async (event, { rootPath }) => {
        try {
            await runGit(['stash', 'pop'], rootPath)
            return { success: true }
        } catch (error: any) {
            return { success: false, error: error.message }
        }
    })
}
