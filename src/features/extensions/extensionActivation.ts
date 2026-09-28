/**
 * Executable extension support is suspended until extensions can run in an
 * isolated process with an explicitly scoped API. Extension themes are loaded
 * as declarative JSON by extensionsSlice and do not use this module.
 */
class ExtensionActivationManager {
    getCommands(): string[] {
        return []
    }

    async executeCommand(commandId: string): Promise<never> {
        throw new Error(`Extension command is unavailable: ${commandId}`)
    }

    getCompletionProviders(_language: string): any[] {
        return []
    }

    getHoverProviders(_language: string): any[] {
        return []
    }

    getCodeActionProviders(_language: string): any[] {
        return []
    }

    getActiveExtensions(): string[] {
        return []
    }
}

export const extensionActivationManager = new ExtensionActivationManager()
