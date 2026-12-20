// Installs trynket's extension (the vscode/ folder) into VS Code. The part for
// servers (src/remote, built into dist/remote) is packed inside it, because it is
// that extension that installs it on a server.

import { execFile } from "node:child_process";
import { createHash } from "node:crypto";
import { existsSync, mkdtempSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { homedir, tmpdir } from "node:os";
import { join, relative } from "node:path";
import { promisify } from "node:util";
import { strFromU8, strToU8, zipSync } from "fflate";

const run = promisify(execFile);
const windows = process.platform === "win32";

// VS Code's own command. It is often not on the PATH, so look where VS Code is.
function findVsCode(): string {
  const mac = "Visual Studio Code.app/Contents/Resources/app/bin/code";
  const places = windows
    ? [process.env.LOCALAPPDATA && join(process.env.LOCALAPPDATA, "Programs"), process.env.ProgramFiles]
        .flatMap((dir) => (dir ? [join(dir, "Microsoft VS Code", "bin", "code.cmd")] : []))
    : [join("/Applications", mac), join(homedir(), "Applications", mac)];
  return places.find((place) => existsSync(place)) ?? "code";
}

// Returns what to tell the user. Throws if it did not work.
export async function installVsCodeSupport(appRoot: string, key: string, extraArgs: string[] = []): Promise<string> {
  const packed = packAll(appRoot, key); // not below: a file missing here does not mean that VS Code is
  const dir = mkdtempSync(join(tmpdir(), "trynket-"));
  try {
    const vsix = join(dir, "trynket.vsix");
    writeFileSync(vsix, packed);
    const args = ["--install-extension", vsix, "--force", ...extraArgs];
    const code = findVsCode();
    // Windows only starts a .cmd through its shell, which needs the quotes.
    if (windows) await run(`"${code}"`, args.map((arg) => `"${arg}"`), { shell: true, timeout: 60_000 });
    else await run(code, args, { timeout: 60_000 });
  } catch (err) {
    const { code, stderr, message } = err as { code?: unknown; stderr?: string; message: string };
    if (code === "ENOENT") throw new Error("VS Code was not found on this computer.");
    throw new Error(`VS Code could not install the extension: ${stderr?.trim() || message}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
  return "VS Code support is installed. Open a file in VS Code, and its name shows in the input box.";
}

// key: see windowConnects in remote.ts.
export function packAll(appRoot: string, key: string): Uint8Array {
  const server = readFolder(join(appRoot, "dist", "remote"));
  // Another version for each change, so the extension can tell when a server has an old one.
  const sum = createHash("sha256");
  for (const name of Object.keys(server).sort()) sum.update(name).update(server[name]);
  const about = { ...JSON.parse(strFromU8(server["package.json"])), version: `0.1.${sum.digest().readUInt32BE()}` };
  server["package.json"] = strToU8(JSON.stringify(about));
  const own = readFolder(join(appRoot, "vscode"));
  // Later is newer, so a running one goes on with this one (see findNewer in extension.js).
  const ownAbout = JSON.parse(strFromU8(own["package.json"]));
  ownAbout.version = ownAbout.version.replace(/\d+$/, Math.floor(Date.now() / 1000));
  own["package.json"] = strToU8(JSON.stringify(ownAbout));
  return pack({
    ...own,
    "server.vsix": pack(server),
    "trynket.json": strToU8(JSON.stringify({ key, server: about.version })),
  });
}

function readFolder(folder: string): Record<string, Uint8Array> {
  const files = readdirSync(folder, { recursive: true, withFileTypes: true }).filter((entry) => entry.isFile());
  return Object.fromEntries(files.map(({ parentPath, name }) => {
    const path = join(parentPath, name);
    return [relative(folder, path).replaceAll("\\", "/"), readFileSync(path)];
  }));
}

// A .vsix is a zip of the extension and two files that describe it.
export function pack(files: Record<string, Uint8Array>): Uint8Array {
  const about = JSON.parse(strFromU8(files["package.json"])) as { name: string; version: string; publisher: string; description: string; engines: { vscode: string } };
  const types = `<?xml version="1.0" encoding="utf-8"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension=".json" ContentType="application/json"/><Default Extension=".js" ContentType="application/javascript"/><Default Extension=".vsix" ContentType="application/zip"/><Default Extension=".vsixmanifest" ContentType="text/xml"/></Types>`;
  const description = `<?xml version="1.0" encoding="utf-8"?>
<PackageManifest Version="2.0.0" xmlns="http://schemas.microsoft.com/developer/vsx-schema/2011">
  <Metadata>
    <Identity Language="en-US" Id="${about.name}" Version="${about.version}" Publisher="${about.publisher}"/>
    <DisplayName>${about.name}</DisplayName>
    <Description xml:space="preserve">${about.description}</Description>
    <Properties><Property Id="Microsoft.VisualStudio.Code.Engine" Value="${about.engines.vscode}"/></Properties>
  </Metadata>
  <Installation><InstallationTarget Id="Microsoft.VisualStudio.Code"/></Installation>
  <Dependencies/>
  <Assets><Asset Type="Microsoft.VisualStudio.Code.Manifest" Path="extension/package.json" Addressable="true"/></Assets>
</PackageManifest>`;
  return zipSync({
    "[Content_Types].xml": strToU8(types),
    "extension.vsixmanifest": strToU8(description),
    ...Object.fromEntries(Object.entries(files).map(([name, data]) => [`extension/${name}`, data])),
  });
}
