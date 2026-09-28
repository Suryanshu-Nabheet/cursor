import {
    executeToolCall,
    isExternalPathAction,
    isRiskyTerminalCommand,
} from '../src/features/ai/tools'
import {
    createWorkspaceDirectorySafely,
    createWorkspaceFile,
    deleteWorkspaceFile,
    listWorkspaceDirectory,
    readWorkspaceFile,
    replaceWorkspaceFile,
} from '../src/main/workspaceFileAccess'
import * as fs from 'fs'
import * as os from 'os'
import * as path from 'path'
import { resolveExtensionDirectory } from '../src/main/extensionPaths'
import { quoteRemoteArgument } from '../src/main/remoteShell'
import { execFileSync } from 'child_process'
import { extensionActivationManager } from '../src/features/extensions/extensionActivation'

describe('AI tool execution', () => {
    afterEach(() => {
        jest.restoreAllMocks()
        delete (global as any).window
    })

    it('marks terminal commands with non-zero exit codes as failed', async () => {
        let onExit:
            | ((
                  _event: unknown,
                  data: { id: string; exitCode: number }
              ) => void)
            | null = null

        ;(global as any).window = {
            connector: {
                terminalCreate: jest.fn(async () => ({ id: 'term-1' })),
                registerIncData: jest.fn(),
                deregisterIncData: jest.fn(),
                registerTerminalExited: jest.fn((callback) => {
                    onExit = callback
                }),
                deregisterTerminalExited: jest.fn(),
                terminalKill: jest.fn(async () => undefined),
                terminalInto: jest.fn(async () => {
                    onExit?.(null, { id: 'term-1', exitCode: 1 })
                }),
            },
        }

        const result = await executeToolCall(
            {
                id: 'call-1',
                name: 'run_terminal_command',
                arguments: { command: 'npm test' },
            },
            '/workspace'
        )

        expect(result.success).toBe(false)
        expect(result.result).toContain('[exit code: 1]')
    })

    describe('workspace boundary guard (isExternalPathAction)', () => {
        const root = '/Users/test/project'

        it('identifies internal relative and absolute paths as non-external', () => {
            expect(
                isExternalPathAction(root, {
                    name: 'write_file',
                    arguments: { path: 'src/index.ts' },
                })
            ).toBe(false)

            expect(
                isExternalPathAction(root, {
                    name: 'read_file',
                    arguments: { path: '/Users/test/project/package.json' },
                })
            ).toBe(false)
        })

        it('flags paths outside workspace or targeting root/system as external', () => {
            expect(
                isExternalPathAction(root, {
                    name: 'write_file',
                    arguments: { path: '/etc/hosts' },
                })
            ).toBe(true)

            expect(
                isExternalPathAction(root, {
                    name: 'delete_file',
                    arguments: { path: '../../other-project/secret.key' },
                })
            ).toBe(true)

            expect(
                isExternalPathAction(root, {
                    name: 'edit_file',
                    arguments: { path: '/Users/test/other/file.ts' },
                })
            ).toBe(true)
        })

        it('flags actions when workspace root is empty/unset', () => {
            expect(
                isExternalPathAction('', {
                    name: 'read_file',
                    arguments: { path: 'file.txt' },
                })
            ).toBe(true)
        })
    })

    describe('risky terminal command detection (isRiskyTerminalCommand)', () => {
        it('allows normal development commands', () => {
            expect(isRiskyTerminalCommand('npm test')).toBe(false)
            expect(isRiskyTerminalCommand('git status')).toBe(false)
            expect(isRiskyTerminalCommand('cargo build --release')).toBe(false)
            expect(isRiskyTerminalCommand('ls -la src/')).toBe(false)
        })

        it('flags dangerous commands targeting root or system destruction', () => {
            expect(isRiskyTerminalCommand('rm -rf /')).toBe(true)
            expect(isRiskyTerminalCommand('rm -rf /*')).toBe(true)
            expect(isRiskyTerminalCommand('sudo rm -rf /etc')).toBe(true)
            expect(isRiskyTerminalCommand('mkfs.ext4 /dev/sda1')).toBe(true)
            expect(isRiskyTerminalCommand('chmod -R 777 /')).toBe(true)
            expect(isRiskyTerminalCommand('dd if=/dev/zero of=/dev/sda')).toBe(
                true
            )
            expect(isRiskyTerminalCommand(':(){ :|:& };:')).toBe(true)
        })
    })
})

describe('AI workspace file access', () => {
    let root: string
    let outside: string

    beforeEach(() => {
        root = fs.mkdtempSync(path.join(os.tmpdir(), 'cursor-workspace-'))
        outside = fs.mkdtempSync(path.join(os.tmpdir(), 'cursor-outside-'))
    })

    afterEach(() => {
        fs.rmSync(root, { recursive: true, force: true })
        fs.rmSync(outside, { recursive: true, force: true })
    })

    it('creates new nested files without overwriting existing files', () => {
        const target = path.join(root, 'new', 'file.txt')
        createWorkspaceFile(root, target, 'created')
        expect(fs.readFileSync(target, 'utf8')).toBe('created')

        expect(() => createWorkspaceFile(root, target, 'replacement')).toThrow()
        expect(fs.readFileSync(target, 'utf8')).toBe('created')
    })

    it('allows reads and replacements within the workspace', () => {
        const target = path.join(root, 'file.txt')
        fs.writeFileSync(target, 'before')

        expect(readWorkspaceFile(root, target)).toBe('before')
        replaceWorkspaceFile(root, target, 'after')
        expect(fs.readFileSync(target, 'utf8')).toBe('after')
    })

    it('rejects a workspace symlink that resolves outside the workspace', () => {
        const outsideFile = path.join(outside, 'secret.txt')
        fs.writeFileSync(outsideFile, 'secret')
        fs.symlinkSync(outsideFile, path.join(root, 'link.txt'))

        expect(() =>
            readWorkspaceFile(root, path.join(root, 'link.txt'))
        ).toThrow(/outside the opened workspace/)
        expect(() =>
            replaceWorkspaceFile(root, path.join(root, 'link.txt'), 'changed')
        ).toThrow(/outside the opened workspace/)
        expect(fs.readFileSync(outsideFile, 'utf8')).toBe('secret')
    })

    it('lists only regular files and directories and rejects symlinked directories', () => {
        fs.writeFileSync(path.join(root, 'visible.txt'), 'ok')
        fs.symlinkSync(outside, path.join(root, 'outside-link'))

        expect(listWorkspaceDirectory(root, root)).toEqual({
            files: ['visible.txt'],
            folders: [],
        })
        expect(() =>
            listWorkspaceDirectory(root, path.join(root, 'outside-link'))
        ).toThrow(/outside the opened workspace/)
    })

    it('creates contained directories and safely unlinks external symlinks', () => {
        createWorkspaceDirectorySafely(root, path.join(root, 'new', 'nested'))
        expect(
            fs.statSync(path.join(root, 'new', 'nested')).isDirectory()
        ).toBe(true)

        const outsideFile = path.join(outside, 'preserved.txt')
        const link = path.join(root, 'link.txt')
        fs.writeFileSync(outsideFile, 'preserved')
        fs.symlinkSync(outsideFile, link)
        deleteWorkspaceFile(root, link)

        expect(fs.existsSync(link)).toBe(false)
        expect(fs.readFileSync(outsideFile, 'utf8')).toBe('preserved')
    })
})

describe('extension install paths', () => {
    it('keeps valid extension identifiers beneath the extensions directory', () => {
        expect(
            resolveExtensionDirectory('/extensions', 'publisher.extension')
        ).toBe(path.join('/extensions', 'publisher.extension'))
    })

    it.each(['../outside', 'publisher/../../outside', '/tmp/outside', ''])(
        'rejects unsafe extension identifier %s',
        (extensionId) => {
            expect(() =>
                resolveExtensionDirectory('/extensions', extensionId)
            ).toThrow()
        }
    )
})

describe('remote shell argument quoting', () => {
    it('preserves metacharacters as literal path data', () => {
        const value = '/tmp/a b;$(touch nope)\'"'
        const result = execFileSync(
            'sh',
            ['-c', `printf '%s' ${quoteRemoteArgument(value)}`],
            { encoding: 'utf8' }
        )
        expect(result).toBe(value)
    })

    it('rejects newlines that can split the persistent SSH shell protocol', () => {
        expect(() => quoteRemoteArgument('/tmp/a\nwhoami')).toThrow()
    })
})

describe('extension execution boundary', () => {
    it('keeps executable extension entrypoints disabled', async () => {
        expect(extensionActivationManager.getActiveExtensions()).toEqual([])
        expect(extensionActivationManager.getCommands()).toEqual([])
        await expect(
            extensionActivationManager.executeCommand('publisher.command')
        ).rejects.toThrow(/unavailable/)
    })
})
