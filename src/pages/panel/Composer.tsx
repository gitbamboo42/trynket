// The input box, the list of / commands above it, the pictures and
// files that were dropped or pasted, and the messages that wait until the agent is done.

import { ClockIcon, DownloadIcon, FileTextIcon, FolderIcon, PencilIcon, XIcon } from "lucide-react";
import { type ClipboardEvent, type KeyboardEvent, type ReactNode, useEffect, useLayoutEffect, useRef, useState } from "react";
import { Attachment, AttachmentAction, AttachmentActions, AttachmentContent, AttachmentMedia, AttachmentTitle } from "@/components/ui/attachment";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import type { Command, EditorLabel, View, Waiting } from "../../types.ts";
import { ChatLine } from "./ChatLine.tsx";
import { canTake, take } from "./drop.ts";
import { api, getStore, keepDraft } from "./store.ts";

const THIS = navigator.platform.startsWith("Mac") ? "this Mac" : "this computer";

type ListedCommand = Command & { group: string };

export function focusInput(): void {
  document.getElementById("input")?.focus();
}

interface ComposerProps {
  slot: number;
  chat: View;
  ownCommands: Record<string, string>;
  editor: EditorLabel | null;
}

export function Composer({ slot, chat, ownCommands, editor }: ComposerProps) {
  const [text, setText] = useState(() => getStore().draft.text);
  const [images, setImages] = useState(() => getStore().draft.images);
  const [files, setFiles] = useState(() => getStore().draft.files);
  // What is typed stays when you go to a chat on another computer, but these files cannot go there.
  const here = files.filter((file) => file.server === chat.server?.id);
  const away = files.filter((file) => !here.includes(file));
  const [picked, setPicked] = useState(0);
  const [dismissed, setDismissed] = useState(false); // Esc closed the list; it stays closed until you type
  // The editor's file goes along with a message, unless the user took it off.
  // It stays off until something else is open or selected.
  const [takenOff, setTakenOff] = useState<string | null>(null);
  const open = JSON.stringify(editor);
  if (takenOff !== null && takenOff !== open) setTakenOff(null);
  const attached = takenOff === open ? null : editor;
  const input = useRef<HTMLTextAreaElement>(null);

  useEffect(focusInput, [slot]);
  useEffect(() => keepDraft({ text, images, files }), [text, images, files]);

  // As tall as its text.
  useLayoutEffect(() => {
    const box = input.current!;
    box.style.height = "auto";
    box.style.height = `${box.scrollHeight}px`;
  }, [text]);

  // What's typed, if it is the start of a / command: "/" then letters, no space yet.
  const typed = /^\/(\S*)$/.exec(text)?.[1].toLowerCase();
  const shown = typed === undefined || dismissed ? [] : allCommands(ownCommands, chat.commands).filter((c) => c.name.toLowerCase().startsWith(typed));
  const on = Math.min(picked, shown.length - 1);

  const change = (value: string) => {
    setText(value);
    setPicked(0);
    setDismissed(false);
  };
  const complete = (command: Command) => change(`/${command.name} `);

  const send = () => {
    const message = text.trim();
    // After an error, Enter in an empty box sends the message that still waits.
    if (!message && !images.length && !here.length && (chat.busy || !chat.waiting.length)) return;
    const m = /^\/(\S+)\s*([\s\S]*)$/.exec(message);
    if (m && m[1].toLowerCase() in ownCommands) {
      // trynket's own commands run even while the agent is busy or stuck
      api.send("panel:command", { slot, name: m[1].toLowerCase(), arg: m[2].trim() });
      return change("");
    }
    api.send("panel:send", { slot, text: message, images, files: here, withFile: attached !== null });
    change("");
    setImages([]);
    setFiles([]);
  };

  // Put a waiting message back in the box, above what is typed there.
  const edit = (message: Waiting) => {
    api.send("panel:take-back", { slot, id: message.id });
    change([message.text, text].filter(Boolean).join("\n"));
    setImages([...message.images, ...images]);
    setFiles([...message.files, ...files]);
    focusInput();
  };

  const onKeyDown = (e: KeyboardEvent) => {
    // isComposing: keys that belong to an IME (Chinese, Japanese, ...).
    if (e.nativeEvent.isComposing) return;
    const listOpen = shown.length > 0;
    if (listOpen && (e.key === "ArrowDown" || e.key === "ArrowUp")) {
      e.preventDefault();
      setPicked((on + (e.key === "ArrowDown" ? 1 : shown.length - 1)) % shown.length);
    } else if (listOpen && e.key === "Tab") {
      e.preventDefault();
      complete(shown[on]);
    } else if (listOpen && e.key === "Escape") {
      e.preventDefault();
      setDismissed(true);
    } else if (e.key === "Enter" && !e.shiftKey) {
      e.preventDefault();
      // Enter on a half-typed command picks it; on a whole one, runs it.
      if (listOpen && shown[on].name.toLowerCase() !== typed) complete(shown[on]);
      else send();
    }
  };

  const add = async (data: DataTransfer) => {
    const taken = await take(data);
    setImages((before) => [...before, ...taken.images]);
    setFiles((before) => [...before, ...taken.files.filter((file) => !before.some((old) => old.path === file.path && old.server === file.server))]);
  };
  const dropping = useDrop(add);

  const onPaste = (e: ClipboardEvent) => {
    if (!e.clipboardData.files.length) return;
    e.preventDefault();
    add(e.clipboardData);
  };

  return (
    <div className="relative mx-1.5 flex flex-none flex-col gap-2">
      {chat.waiting.length > 0 && <WaitingList slot={slot} chat={chat} onEdit={edit} />}
      {shown.length > 0 && <Commands shown={shown} on={on} onPick={complete} />}
      <Bubble className="w-full max-w-full">
        <BubbleContent className="relative w-full p-0">
          {images.length + here.length > 0 && (
            <div className="flex max-h-32 flex-wrap gap-1.5 overflow-y-auto px-3 pt-3">
              {images.map((image, i) => (
                <Added key={`image ${i}`} name={image.path && nameOf(image.path)} title={image.path} onRemove={() => setImages(images.toSpliced(i, 1))}>
                  <AttachmentMedia variant="image">
                    <img alt="Picture" src={`data:${image.mimeType};base64,${image.data}`} />
                  </AttachmentMedia>
                </Added>
              ))}
              {here.map((file) => (
                <Added key={file.path} name={nameOf(file.path)} title={file.path} onRemove={() => setFiles(files.filter((each) => each !== file))}>
                  <AttachmentMedia>{file.folder ? <FolderIcon /> : <FileTextIcon />}</AttachmentMedia>
                </Added>
              ))}
            </div>
          )}
          {away.length > 0 && (
            <div className="flex items-start gap-1 px-3.5 pt-2.5 text-xs">
              <span className="min-w-0 flex-1 wrap-break-word">
                {nameOf(away[0].path)}
                {away.length > 1 ? ` and ${away.length - 1} more are` : " is"} not on {chat.server?.name ?? THIS}, where this chat runs, so Claude can’t open {away.length > 1 ? "them" : "it"}.
              </span>
              <Button variant="ghost" size="icon-xs" className="-mt-0.5 -mr-1" aria-label="Take off" title="Take off" onClick={() => setFiles(here)}>
                <XIcon />
              </Button>
            </div>
          )}
          <textarea
            id="input"
            ref={input}
            rows={1}
            placeholder="Ask anything, or type / for commands"
            value={text}
            onChange={(e) => change(e.target.value)}
            onKeyDown={onKeyDown}
            onPaste={onPaste}
          />
          {dropping && (
            <div className="drop-here">
              <DownloadIcon className="size-4" />
              Drop to add
            </div>
          )}
          <ChatLine key={slot} slot={slot} chat={chat} attached={attached} onTakeOff={() => setTakenOff(open)} />
        </BubbleContent>
      </Bubble>
    </div>
  );
}

const nameOf = (path: string) => path.split(/[\\/]/).findLast(Boolean) ?? path;

// A picture or file that goes along with the message. A screenshot has no name worth showing.
function Added({ name, title, onRemove, children }: { name?: string; title?: string; onRemove: () => void; children: ReactNode }) {
  return (
    <Attachment size="xs" className="min-w-0 max-w-52" title={title}>
      {children}
      {name && (
        <AttachmentContent className="px-0!">
          <AttachmentTitle>{name}</AttachmentTitle>
        </AttachmentContent>
      )}
      <AttachmentActions>
        <AttachmentAction aria-label={`Remove ${name ?? "picture"}`} onMouseDown={(e) => e.preventDefault()} onClick={onRemove}>
          <XIcon />
        </AttachmentAction>
      </AttachmentActions>
    </Attachment>
  );
}

// You can drop things anywhere on the chat. Tells if something is held over it now.
function useDrop(onDrop: (data: DataTransfer) => void): boolean {
  const [over, setOver] = useState(false);
  const latest = useRef(onDrop);
  useEffect(() => {
    latest.current = onDrop;
  });
  useEffect(() => {
    let own = false; // a picture or text from this page
    const stop = new AbortController();
    const on = <K extends "dragstart" | "dragend" | "dragover" | "dragleave" | "drop">(name: K, handler: (e: DragEvent) => void) =>
      window.addEventListener(name, handler, { signal: stop.signal });
    on("dragstart", () => (own = true));
    on("dragend", () => (own = false));
    on("dragover", (e) => {
      const takes = !own && !!e.dataTransfer && canTake(e.dataTransfer) && e.target instanceof Element && !!e.target.closest("#root");
      setOver(takes);
      if (!takes) return;
      e.preventDefault();
      e.dataTransfer!.dropEffect = "copy";
    });
    on("dragleave", (e) => {
      if (!e.relatedTarget) setOver(false);
    });
    on("drop", (e) => {
      setOver(false);
      if (own || !e.dataTransfer || !canTake(e.dataTransfer)) return;
      e.preventDefault();
      latest.current(e.dataTransfer);
      api.send("panel:focus");
      focusInput();
    });
    return () => stop.abort();
  }, []);
  return over;
}

function WaitingList({ slot, chat, onEdit }: { slot: number; chat: View; onEdit: (message: Waiting) => void }) {
  return (
    <Bubble variant="solid" align="end">
      <BubbleContent className="max-h-40 overflow-y-auto border border-dashed border-muted-foreground py-1.5">
        {chat.waiting.map((message) => (
          <div key={message.id} className="flex items-center gap-1">
            <span className="mr-auto truncate">{message.text || (message.files[0] ? nameOf(message.files[0].path) : "Picture")}</span>
            <Button variant="ghost" size="icon-xs" aria-label="Change this message" title="Change" onClick={() => onEdit(message)}>
              <PencilIcon />
            </Button>
            <Button
              variant="ghost"
              size="icon-xs"
              aria-label="Remove this message"
              title="Remove"
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => api.send("panel:take-back", { slot, id: message.id })}
            >
              <XIcon />
            </Button>
          </div>
        ))}
        <div className="flex items-center gap-1 text-xs text-muted-foreground">
          <ClockIcon className="size-3" />
          {chat.busy ? "Sends when the agent is done" : "Not sent yet. Press Enter to send."}
        </div>
      </BubbleContent>
    </Bubble>
  );
}

function allCommands(ownCommands: Record<string, string>, agentCommands: Command[]): ListedCommand[] {
  const own = Object.entries(ownCommands).map(([name, description]) => ({ name, description, group: "trynket" }));
  // trynket's names win if the agent ever has a command with the same name
  const theirs = agentCommands.filter((c) => !(c.name in ownCommands)).map((c) => ({ ...c, group: "Claude Code" }));
  return [...own, ...theirs];
}

function Commands({ shown, on, onPick }: { shown: ListedCommand[]; on: number; onPick: (command: Command) => void }) {
  const onRow = useRef<HTMLDivElement>(null);
  useEffect(() => {
    onRow.current?.scrollIntoView({ block: "nearest" });
  }, [on, shown.length]);
  return (
    <Bubble variant="solid" className="absolute right-0 bottom-full left-0 mb-2 w-full max-w-full">
      <BubbleContent className="max-h-[60vh] w-full overflow-y-auto p-1.5">
        {shown.map((c, k) => (
          <div key={`${c.group}/${c.name}`}>
            {c.group !== shown[k - 1]?.group && <div className="px-2 pt-1 pb-0.5 text-xs text-muted-foreground">{c.group}</div>}
            <div
              ref={k === on ? onRow : null}
              className={`flex cursor-pointer items-baseline gap-3 rounded-lg px-2 py-1 ${k === on ? "bg-muted" : ""}`}
              onMouseDown={(e) => {
                e.preventDefault(); // keep the focus in the input box
                onPick(c);
              }}
            >
              <span className="min-w-18 flex-none font-mono text-code leading-relaxed">/{c.name}</span>
              <span className="truncate text-muted-foreground">{c.description}</span>
            </div>
          </div>
        ))}
      </BubbleContent>
    </Bubble>
  );
}
