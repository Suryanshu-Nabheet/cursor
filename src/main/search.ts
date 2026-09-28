import * as cp from 'child_process'
import { IpcMainInvokeEvent, ipcMain } from 'electron'
import { promisify } from 'util'
import * as fs from 'fs'
import * as path from 'path'
import { PLATFORM_INFO, rgLoc } from './utils'
import { store } from './storeHandler'

const execFile = promisify(cp.execFile)

// Helper to check if rg exists
const hasRg = fs.existsSync(rgLoc)

export const resolveProjectRoot = (rootPath?: string): string => {
    if (
        rootPath &&
        typeof rootPath === 'string' &&
        rootPath.trim() !== '' &&
        fs.existsSync(rootPath)
    ) {
        return rootPath
    }
    const projectPathObj = store.get('projectPath') as any
    const savedRoot =
        typeof projectPathObj === 'string'
            ? projectPathObj
            : projectPathObj?.defaultFolder
    if (
        savedRoot &&
        typeof savedRoot === 'string' &&
        fs.existsSync(savedRoot)
    ) {
        return savedRoot
    }
    return rootPath || ''
}

const searchRipGrep = async (
    event: IpcMainInvokeEvent,
    arg: {
        query: string
        rootPath: string
        badPaths: string[]
        caseSensitive: boolean
        matchWholeWord?: boolean
        useRegex?: boolean
    }
) => {
    const effectiveRoot = resolveProjectRoot(arg.rootPath)
    if (!effectiveRoot) {
        return []
    }
    const effectiveArg = { ...arg, rootPath: effectiveRoot }
    if (hasRg) {
        return searchWithRg(effectiveArg)
    } else {
        return searchWithGrep(effectiveArg)
    }
}

const searchWithRg = async (arg: any) => {
    if (!arg.rootPath) {
        return []
    }
    const cmd = ['--json', '--line-number', '--with-filename', '--sort-files']
    if (arg.caseSensitive) {
        cmd.push('--case-sensitive')
    } else {
        cmd.push('-i')
    }
    if (!arg.useRegex) {
        cmd.push('--fixed-strings')
    }
    if (arg.matchWholeWord) {
        cmd.push('--word-regexp')
    }

    for (const badPath of arg.badPaths) {
        cmd.push('--ignore-file', badPath)
    }

    // Keep user-controlled search text and paths out of ripgrep's option parser.
    cmd.push('--', arg.query, arg.rootPath)
    const childProcess = cp.spawn(rgLoc, cmd)

    const rawData: string[] = []
    let overflowBuffer = ''

    const trimLines = (lines: string) => {
        lines = overflowBuffer + lines
        overflowBuffer = ''

        return lines
            .trim()
            .split('\n')
            .filter((match) => {
                try {
                    const data = JSON.parse(match)
                    if (data.type === 'match') {
                        return match
                    }
                } catch (e: any) {
                    overflowBuffer += match
                }
            })
    }

    childProcess.stdout.on('data', (chunk) => {
        rawData.push(...(trimLines(chunk.toString()) || []))
        if (rawData.length > 500) {
            childProcess.kill()
        }
    })

    await new Promise((resolve) => {
        childProcess.on('close', (code) => {
            resolve(code)
        })
    })

    return rawData
}

const searchWithGrep = async (arg: any) => {
    // Fallback to grep
    // grep -rnI "query" rootPath
    const cmdArgs = ['-rnI'] // recursive, line-number, binary-files=without-match
    if (!arg.caseSensitive) {
        cmdArgs.push('-i')
    }
    if (!arg.useRegex) {
        cmdArgs.push('-F')
    }
    if (arg.matchWholeWord) {
        cmdArgs.push('-w')
    }
    // Exclude .git and node_modules
    cmdArgs.push(
        '--exclude-dir=.git',
        '--exclude-dir=node_modules',
        '--exclude-dir=.webpack'
    )

    // Explicitly add user provided bad paths
    // Explicitly add user provided bad paths
    for (const badPath of arg.badPaths) {
        cmdArgs.push(`--exclude-dir=${path.basename(badPath)}`)
    }

    if (!arg.rootPath) {
        return []
    }

    // Use -- to separate flags from query/path
    cmdArgs.push('--', arg.query, arg.rootPath)

    // Using spawn to stream results
    // Try adding --line-buffered if available, but be careful with BSD/GNU diffs
    // macOS (BSD) supports --line-buffered
    if (process.platform === 'darwin' || process.platform === 'linux') {
        cmdArgs.unshift('--line-buffered')
    }

    const childProcess = cp.spawn('grep', cmdArgs)
    const rawData: string[] = []

    // Buffer for handling partial lines
    let buffer = ''

    childProcess.stdout.on('data', (chunk) => {
        buffer += chunk.toString()
        const lines = buffer.split('\n')
        buffer = lines.pop() || '' // Keep the last partial line

        for (const line of lines) {
            if (rawData.length > 500) {
                childProcess.kill()
                break
            }

            // Parse grep output: path:line:content
            // Note: path might contain colons, so limit split
            // Implementation details: grep outputs "file:line:content"
            const parts = line.split(':')
            if (parts.length < 3) continue

            // Reconstruct path (parts[0]) and content (rest)
            // But simpler strategy:
            // path is everything up to the first colon followed by a number

            // A safer regex to parse grep output: ^(.*?):(\d+):(.*)$
            const match = line.match(/^(.*?):(\d+):(.*)$/)
            if (match) {
                const [_, filePath, lineNumStr, content] = match
                const lineNum = parseInt(lineNumStr, 10)

                // Construct pseudo-ripgrep JSON
                const matchIndex = arg.caseSensitive
                    ? content.indexOf(arg.query)
                    : content.toLowerCase().indexOf(arg.query.toLowerCase())

                if (matchIndex === -1) continue

                const jsonResult = {
                    type: 'match',
                    data: {
                        path: { text: filePath },
                        lines: { text: content },
                        line_number: lineNum,
                        absolute_offset: 0, // Not easily available, mocking
                        submatches: [
                            {
                                match: { text: arg.query }, // Approximation
                                start: matchIndex,
                                end: matchIndex + arg.query.length,
                            },
                        ],
                    },
                }
                rawData.push(JSON.stringify(jsonResult))
            }
        }
    })

    await new Promise((resolve) => {
        childProcess.on('close', (code) => {
            resolve(code)
        })
        childProcess.on('error', (_err) => {
            resolve(1)
        })
        if (childProcess.stderr) {
            childProcess.stderr.on('data', (_data) => {
                // Grep stderr - silent
            })
        }
    })

    return rawData
}

const customDebounce = (func: any, wait = 0) => {
    let timeout: any
    let lastCall = 0

    return (...args: any[]) => {
        const now = Date.now()
        if (now - lastCall < wait) {
            clearTimeout(timeout)
            return new Promise((resolve) => {
                timeout = setTimeout(() => {
                    lastCall = now
                    const out = func(...args)
                    return resolve(out)
                }, wait)
            })
        } else {
            lastCall = now
            return func(...args)
        }
    }
}

const searchFilesName = async (
    event: IpcMainInvokeEvent,
    {
        query,
        rootPath,
        topResults = 50,
    }: {
        query: string
        rootPath: string
        topResults?: number
    }
) => {
    const effectiveRoot = resolveProjectRoot(rootPath)
    if (!effectiveRoot) {
        return []
    }
    try {
        const limit = Math.max(0, Math.min(Number(topResults) || 50, 500))
        const results: string[] = []
        const visit = (directory: string) => {
            for (const entry of fs.readdirSync(directory, {
                withFileTypes: true,
            })) {
                if (entry.name.startsWith('.') || entry.name === 'node_modules')
                    continue
                const fullPath = path.join(directory, entry.name)
                if (entry.isDirectory()) visit(fullPath)
                else if (
                    entry.isFile() &&
                    entry.name.toLowerCase().includes(query.toLowerCase())
                ) {
                    results.push(path.relative(effectiveRoot, fullPath))
                    if (results.length >= limit) return
                }
                if (results.length >= limit) return
            }
        }
        visit(effectiveRoot)
        return results
    } catch (error) {
        // Search files failed
        return []
    }
}

const searchFilesPath = async (
    event: IpcMainInvokeEvent,
    {
        query,
        rootPath,
        topResults = 50,
    }: {
        query: string
        rootPath: string
        topResults?: number
    }
) => {
    return searchFilesName(event, { query, rootPath, topResults })
}

const searchFilesPathGit = async (
    event: IpcMainInvokeEvent,
    {
        query,
        rootPath,
        topResults = 50,
    }: {
        query: string
        rootPath: string
        topResults?: number
    }
) => {
    const effectiveRoot = resolveProjectRoot(rootPath)
    if (!effectiveRoot) return []

    if (await doesCommandSucceed(['ls-files'], effectiveRoot)) {
        try {
            const { stdout } = await execFile('git', ['ls-files'], {
                cwd: effectiveRoot,
                encoding: 'utf8',
            })
            return stdout
                .split('\n')
                .filter(
                    (file) =>
                        file && file.toLowerCase().includes(query.toLowerCase())
                )
                .slice(0, Math.max(0, Math.min(Number(topResults) || 50, 500)))
                .map((file) =>
                    file.replace(/\//g, PLATFORM_INFO.PLATFORM_DELIMITER)
                )
        } catch (e) {
            // ignore errors
        }
    }
    return await searchFilesPath(event, {
        query,
        rootPath: effectiveRoot,
        topResults,
    })
}

const doesCommandSucceed = async (args: string[], rootPath: string) => {
    try {
        await execFile('git', args, { cwd: rootPath, encoding: 'utf8' })
        return true
    } catch (e) {
        return false
    }
}

const searchFilesNameGit = async (
    event: IpcMainInvokeEvent,
    {
        query,
        rootPath,
        topResults = 50,
    }: {
        query: string
        rootPath: string
        topResults?: number
    }
) => {
    const effectiveRoot = resolveProjectRoot(rootPath)
    if (!effectiveRoot) return []

    if (await doesCommandSucceed(['ls-files'], effectiveRoot)) {
        try {
            const { stdout } = await execFile('git', ['ls-files'], {
                cwd: effectiveRoot,
                encoding: 'utf8',
            })
            return stdout
                .split('\n')
                .filter(
                    (file) =>
                        file && file.toLowerCase().includes(query.toLowerCase())
                )
                .filter((file) => !file.startsWith('node_modules/'))
                .slice(0, Math.max(0, Math.min(Number(topResults) || 50, 500)))
                .map((file) =>
                    file.replace(/\//g, PLATFORM_INFO.PLATFORM_DELIMITER)
                )
        } catch (e) {
            // ignore
        }
    }
    return await searchFilesName(event, {
        query,
        rootPath: effectiveRoot,
        topResults,
    })
}

export const setupSearch = () => {
    ipcMain.handle('searchRipGrep', customDebounce(searchRipGrep))
    ipcMain.handle('searchFilesName', customDebounce(searchFilesName))
    ipcMain.handle('searchFilesPath', customDebounce(searchFilesPath))
    ipcMain.handle('searchFilesPathGit', customDebounce(searchFilesPathGit))
    ipcMain.handle('searchFilesNameGit', customDebounce(searchFilesNameGit))
}
