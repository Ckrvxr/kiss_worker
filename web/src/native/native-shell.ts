export type StartupWindowMode = "restore-last" | "default";

export interface NativeShell {
  bootstrapToken?: string;
  getBootstrapToken?: (
    callback?: (token: string) => void,
  ) => string | Promise<string>;
  pickProjectDirectory?: () => string | null | Promise<string | null>;
  beginWindowMove?: () => void | Promise<void>;
  minimizeWindow?: () => void;
  hideWindow?: () => void;
  quitApp?: () => void;
  applyStartupWindowMode?: (mode: StartupWindowMode) => void | Promise<void>;
  setLaunchAtLogin?: (enabled: boolean) => boolean | Promise<boolean>;
  setTrayVisible?: (visible: boolean) => void | Promise<void>;
  setTrayPreviewEnabled?: (enabled: boolean) => void | Promise<void>;
  openUserSkillsDirectory?: () => boolean | void | Promise<boolean | void>;
  openApplicationSkillsDirectory?: () =>
    boolean | void | Promise<boolean | void>;
}

interface WebChannelTransport {
  send(message: string): void;
}

interface WebChannelObjectMap {
  nativeShell?: NativeShell;
}

interface WebChannel {
  objects?: WebChannelObjectMap;
}

type WebChannelConstructor = new (
  transport: WebChannelTransport,
  callback: (channel: WebChannel) => void,
) => unknown;

declare global {
  interface Window {
    nativeShell?: NativeShell;
    QWebChannel?: WebChannelConstructor;
    qt?: { webChannelTransport?: WebChannelTransport };
  }
}

export async function resolveNativeShell(): Promise<NativeShell | undefined> {
  if (typeof window === "undefined") return undefined;
  if (window.nativeShell) return window.nativeShell;

  for (let attempt = 0; attempt < 20; attempt += 1) {
    if (window.nativeShell) return window.nativeShell;
    const transport = window.qt?.webChannelTransport;
    const WebChannel = window.QWebChannel;
    if (transport && WebChannel) {
      const shell = await new Promise<NativeShell | undefined>((resolve) => {
        try {
          new WebChannel(transport, (channel) => {
            if (channel.objects?.nativeShell) {
              window.nativeShell = channel.objects.nativeShell;
              resolve(window.nativeShell);
            } else {
              resolve(undefined);
            }
          });
        } catch {
          resolve(undefined);
        }
      });
      if (shell) return shell;
    }
    await new Promise((resolve) => setTimeout(resolve, 30));
  }
  return undefined;
}
