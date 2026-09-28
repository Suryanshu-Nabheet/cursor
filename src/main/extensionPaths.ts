import * as path from 'path'

const EXTENSION_ID_PATTERN = /^[A-Za-z0-9_-]+(?:\.[A-Za-z0-9_-]+)+$/

export function resolveExtensionDirectory(
    extensionsRoot: string,
    extensionId: unknown
): string {
    if (
        typeof extensionId !== 'string' ||
        !EXTENSION_ID_PATTERN.test(extensionId)
    ) {
        throw new Error('Invalid extension identifier')
    }

    const root = path.resolve(extensionsRoot)
    const target = path.resolve(root, extensionId)
    const relative = path.relative(root, target)
    if (
        !relative ||
        relative === '..' ||
        relative.startsWith(`..${path.sep}`) ||
        path.isAbsolute(relative)
    ) {
        throw new Error('Invalid extension install path')
    }

    return target
}
