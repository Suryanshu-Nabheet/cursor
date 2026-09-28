import {
    BrowserWindow,
    IpcMainInvokeEvent,
    app,
    globalShortcut,
    ipcMain,
    shell,
} from 'electron'
import log from 'electron-log'
import { loadAppIconImage, resolveAppIconPath } from './appIcon'
import { META_KEY } from './utils'

export const MAIN_WINDOW_WIDTH = 1500
export const MAIN_WINDOW_HEIGHT = 800

class MainWindow {
    public win: BrowserWindow | null = null

    create() {
        const iconImage = loadAppIconImage()
        const iconPath = resolveAppIconPath()

        this.win = new BrowserWindow({
            ...(process.platform === 'darwin'
                ? {
                      titleBarStyle: 'hidden',
                      titleBarOverlay: true,
                      trafficLightPosition: { x: 10, y: 10 },
                  }
                : { frame: false }),
            width: MAIN_WINDOW_WIDTH,
            height: MAIN_WINDOW_HEIGHT,
            minWidth: MAIN_WINDOW_WIDTH / 2,
            minHeight: MAIN_WINDOW_HEIGHT / 2,
            title: 'Cursor',
            // Windows/Linux window icon; macOS uses the .icns from the app bundle when packaged
            ...(iconImage ? { icon: iconImage } : { icon: iconPath }),
            webPreferences: {
                // @ts-ignore
                preload: MAIN_WINDOW_PRELOAD_WEBPACK_ENTRY,
                contextIsolation: true,
                nodeIntegration: false,
                sandbox: true,
                webSecurity: true,
            },
        })

        if (process.platform === 'darwin' && iconImage) {
            app.dock?.setIcon(iconImage)
            app.setAboutPanelOptions({
                applicationName: 'Cursor',
                applicationVersion: app.getVersion() || '1.0.0',
                version: app.getVersion() || '1.0.0',
                copyright: 'Copyright (c) 2026 Suryanshu Nabheet',
                iconPath: resolveAppIconPath(),
            })
        }
    }

    setup() {
        this.win?.webContents.setWindowOpenHandler(({ url }) => {
            this.openExternalWebUrl(url)
            return { action: 'deny' }
        })
        this.win?.webContents.on('will-navigate', (event) => {
            event.preventDefault()
        })
        if (!app.isPackaged) {
            this.win?.webContents.openDevTools()
        }

        this.setupIpc()
        this.setupGlobalcuts()
    }

    private openExternalWebUrl(url: string) {
        try {
            const parsed = new URL(url)
            if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
                void shell.openExternal(parsed.toString())
            }
        } catch {
            // Ignore malformed or non-web URLs from renderer content.
        }
    }

    load() {
        log.info('Made main window')
        // and load the index.html of the app.
        // @ts-ignore
        this.win.loadURL(MAIN_WINDOW_WEBPACK_ENTRY)
        this.win?.setTitle('Cursor')
        this.win?.on('page-title-updated', (event) => {
            event.preventDefault()
            this.win?.setTitle('Cursor')
        })
    }

    hasCrated() {
        return !!this.win
    }

    private setupIpc() {
        ipcMain.handle('maximize', () => {
            // First check if this is maximized
            if (this.win?.isMaximized()) {
                // If it is, unmaximize it
                this.win.unmaximize()
            } else {
                // If it isn't, maximize it
                this.win?.maximize()
            }
        })
        // add minimize and close functionality to the window buttons
        ipcMain.handle('close', () => {
            app.quit()
        })

        ipcMain.handle(
            'setCookies',
            async (
                _event: IpcMainInvokeEvent,
                cookieObject: { url: string; name: string; value: string }
            ) => {
                await this.win?.webContents.session.cookies.set(cookieObject)
            }
        )

        ipcMain.handle('minimize', () => {
            this.win?.minimize()
        })
    }

    private setupGlobalcuts() {
        globalShortcut.register(META_KEY + '+M', () => {
            this.win?.minimize()
        })

        globalShortcut.register(META_KEY + '+Shift+M', () => {
            if (this.win?.isMaximized()) {
                this.win.restore()
            } else {
                this.win?.maximize()
            }
        })
    }
}

export default new MainWindow()
