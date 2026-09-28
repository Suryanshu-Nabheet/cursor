import * as fs from 'fs'
import * as path from 'path'

function assertContained(rootPath: string, targetPath: string): string {
    const root = fs.realpathSync(rootPath)
    const lexicalRoot = path.resolve(rootPath)
    const inputTarget = path.isAbsolute(targetPath)
        ? path.resolve(targetPath)
        : path.resolve(root, targetPath)
    let relative = path.relative(lexicalRoot, inputTarget)

    if (
        relative === '..' ||
        relative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relative)
    ) {
        relative = path.relative(root, inputTarget)
    }

    if (
        relative === '..' ||
        relative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relative)
    ) {
        throw new Error('File path is outside the opened workspace')
    }

    return path.resolve(root, relative)
}

function assertRealPathContained(rootPath: string, targetPath: string): string {
    const root = fs.realpathSync(rootPath)
    const realTarget = fs.realpathSync(targetPath)
    const relative = path.relative(root, realTarget)

    if (
        relative === '..' ||
        relative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relative)
    ) {
        throw new Error('File path resolves outside the opened workspace')
    }

    return realTarget
}

function createWorkspaceDirectory(
    rootPath: string,
    targetPath: string
): string {
    const root = fs.realpathSync(rootPath)
    const target = assertContained(rootPath, targetPath)
    const relative = path.relative(root, target)
    let current = root

    for (const segment of relative.split(path.sep).filter(Boolean)) {
        current = path.join(current, segment)
        try {
            fs.mkdirSync(current)
        } catch (error: any) {
            if (error.code !== 'EEXIST') throw error
        }
        current = assertRealPathContained(root, current)
        if (!fs.statSync(current).isDirectory()) {
            throw new Error('Workspace path parent is not a directory')
        }
    }

    return current
}

export function readWorkspaceFile(
    rootPath: string,
    targetPath: string
): string {
    const target = assertContained(rootPath, targetPath)
    const realTarget = assertRealPathContained(rootPath, target)
    return fs.readFileSync(realTarget, 'utf8')
}

export function listWorkspaceDirectory(
    rootPath: string,
    targetPath: string
): { files: string[]; folders: string[] } {
    const target = assertContained(rootPath, targetPath)
    const realTarget = assertRealPathContained(rootPath, target)
    const entries = fs.readdirSync(realTarget, { withFileTypes: true })
    return {
        files: entries
            .filter((entry) => entry.isFile())
            .map((entry) => entry.name),
        folders: entries
            .filter((entry) => entry.isDirectory())
            .map((entry) => entry.name),
    }
}

export function createWorkspaceDirectorySafely(
    rootPath: string,
    targetPath: string
): void {
    createWorkspaceDirectory(rootPath, targetPath)
}

export function deleteWorkspaceFile(
    rootPath: string,
    targetPath: string
): void {
    const target = assertContained(rootPath, targetPath)
    const stat = fs.lstatSync(target)
    if (stat.isSymbolicLink()) {
        fs.unlinkSync(target)
        return
    }
    fs.unlinkSync(assertRealPathContained(rootPath, target))
}

export function validateWorkspaceFile(
    rootPath: string,
    targetPath: string
): string {
    return assertRealPathContained(
        rootPath,
        assertContained(rootPath, targetPath)
    )
}

export function createWorkspaceFile(
    rootPath: string,
    targetPath: string,
    content: string
): void {
    const target = assertContained(rootPath, targetPath)
    const parent = createWorkspaceDirectory(rootPath, path.dirname(target))
    const safeTarget = path.join(parent, path.basename(target))

    // Exclusive creation prevents overwriting existing files and symlinks.
    const descriptor = fs.openSync(safeTarget, 'wx')
    try {
        fs.writeFileSync(descriptor, content, 'utf8')
    } finally {
        fs.closeSync(descriptor)
    }
}

export function replaceWorkspaceFile(
    rootPath: string,
    targetPath: string,
    content: string
): void {
    const target = assertContained(rootPath, targetPath)
    const realTarget = assertRealPathContained(rootPath, target)
    const noFollow = fs.constants.O_NOFOLLOW || 0
    const descriptor = fs.openSync(realTarget, fs.constants.O_WRONLY | noFollow)
    try {
        fs.ftruncateSync(descriptor, 0)
        fs.writeFileSync(descriptor, content, 'utf8')
    } finally {
        fs.closeSync(descriptor)
    }
}
