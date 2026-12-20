// The little of VS Code's API that main.ts uses.
declare module "vscode" {
  export const commands: {
    registerCommand(name: string, run: (...args: never[]) => unknown): { dispose(): void };
    executeCommand(name: string, ...args: unknown[]): Promise<unknown>;
  };
  export const extensions: { getExtension(id: string): { extensionPath: string } | undefined };
}
