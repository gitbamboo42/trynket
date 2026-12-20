// What the agent changed in files, or wants to change: new lines in green, old
// ones in red. A click on the file's name opens it in VS Code (see src/files.ts).

import type { Change } from "../../types.ts";
import { CopyButton } from "./Copy.tsx";

export function Changes({ changes }: { changes: Change[] }) {
  return changes.map((change, i) => (
    <div key={i} className="change copies">
      <div className="copy-row flex items-center gap-2 py-1 pr-1 pl-2">
        <FileName file={change.file} />
        <span className="ml-auto shrink-0 text-xs tabular-nums">{counts([change])}</span>
        <CopyButton what="changes" text={toText(change)} />
      </div>
      {change.parts.map((lines, k) => (
        <div key={k} className="part">
          {lines.map((line, n) => (
            <div key={n} className={line.startsWith("+") ? "added" : line.startsWith("-") ? "removed" : undefined}>
              <span className="sign">{line[0]}</span>
              <span className="min-w-0 flex-1">{line.slice(1)}</span>
            </div>
          ))}
        </div>
      ))}
      {change.parts.length === 0 && <div className="px-2 pb-1 text-xs">No lines changed</div>}
      {change.hidden > 0 && <div className="px-2 py-1 text-xs">{change.hidden} more lines are not shown</div>}
    </div>
  ));
}

// Every line, also the ones that are not shown, with "..." where the file goes on
// in between.
function toText({ parts, all = parts }: Change): string {
  return all.map((lines) => lines.join("\n")).join("\n...\n");
}

// The name without its folders, then the lines, which stay readable when the name
// is cut. selected: something is selected, even if the lines are not known.
// Clicks on it are handled in links.ts.
export function FileName({ file, selected = false }: { file: string; selected?: boolean }) {
  const [, name, lines = ""] = /([^\\/]*?)(:\d+(?:-\d+)?)?$/.exec(file)!;
  return (
    <button type="button" data-file={file} title={`Open ${file} in VS Code`} className="flex min-w-0 font-mono text-code text-foreground">
      <span className="truncate">{name}</span>
      <span className="flex-none whitespace-pre">{lines || (selected && " · selection")}</span>
    </button>
  );
}

// For example "+3 −1".
export function counts(changes: Change[]): string {
  const added = changes.reduce((sum, change) => sum + change.added, 0);
  const removed = changes.reduce((sum, change) => sum + change.removed, 0);
  return [added > 0 && `+${added}`, removed > 0 && `−${removed}`].filter(Boolean).join(" ");
}
