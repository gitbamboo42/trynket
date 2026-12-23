// The line inside the input box: the model, what the agent may do without
// asking, the file that goes along, a stop button, how full the chat is, and the gear.
// The lists come from the agent; an agent that sends none gets no buttons.

import { ChevronDownIcon, FileTextIcon, MessageSquareTextIcon, SettingsIcon, SquareIcon, XIcon } from "lucide-react";
import { type ReactNode, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuLabel, DropdownMenuRadioGroup, DropdownMenuRadioItem,
  DropdownMenuSub, DropdownMenuSubContent, DropdownMenuSubTrigger, DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import type { Choice, EditorLabel, Menu, Setting, View } from "../../types.ts";
import { FileName } from "./Changes.tsx";
import { api, useStore } from "./store.ts";

const MODELS_SHOWN = 5; // the rest, older ones, are under "More models"

interface ChatLineProps {
  slot: number;
  chat: View;
  attached: EditorLabel | null;
  onTakeOff: () => void;
}

export function ChatLine({ slot, chat, attached, onTakeOff }: ChatLineProps) {
  const find = (kind: string) => chat.settings.find((s) => s.kind === kind);
  const model = find("model");
  const effort = find("thought_level");
  const mode = find("mode");
  const pick = (setting: Setting) => (value: string) => api.send("panel:setting", { slot, id: setting.id, value });

  return (
    // In a narrow box, the file and the ring move to a second line.
    <div className="flex min-h-8 flex-wrap items-center pr-3.5 pb-1.5 pl-1.5">
      <span className="agent-name" title={chat.agentName}>{chat.agentName}</span>
      {model && (
        <Picker label={[nameOf(model), effort && effort.value !== "default" && nameOf(effort)].filter(Boolean).join(" · ")}>
          <DropdownMenuGroup>
            <DropdownMenuLabel>{model.name}</DropdownMenuLabel>
            <Choices setting={model} choices={model.choices.slice(0, MODELS_SHOWN)} onPick={pick(model)} />
            {model.choices.length > MODELS_SHOWN && (
              <DropdownMenuSub>
                <DropdownMenuSubTrigger>More models</DropdownMenuSubTrigger>
                <DropdownMenuSubContent className="w-80" finalFocus={inputBox}>
                  <Choices setting={model} choices={model.choices.slice(MODELS_SHOWN)} onPick={pick(model)} />
                </DropdownMenuSubContent>
              </DropdownMenuSub>
            )}
          </DropdownMenuGroup>
          {effort && (
            <DropdownMenuGroup className="mt-1 border-t pt-1">
              <DropdownMenuLabel>{effort.name}</DropdownMenuLabel>
              <DropdownMenuRadioGroup value={effort.value} onValueChange={pick(effort)} className="mx-1 mb-1 flex rounded-xl bg-muted p-0.5">
                {effort.choices.map((c) => (
                  <DropdownMenuRadioItem
                    key={c.value}
                    value={c.value}
                    className="flex-1 justify-center rounded-lg px-1 text-xs data-checked:bg-background data-checked:font-semibold data-checked:shadow-sm [&>[data-slot$=indicator]]:hidden"
                  >
                    {c.label}
                  </DropdownMenuRadioItem>
                ))}
              </DropdownMenuRadioGroup>
            </DropdownMenuGroup>
          )}
        </Picker>
      )}
      {mode && (
        <Picker label={nameOf(mode)}>
          <DropdownMenuGroup>
            <DropdownMenuLabel>{mode.name}</DropdownMenuLabel>
            <Choices setting={mode} choices={mode.choices} onPick={pick(mode)} />
          </DropdownMenuGroup>
        </Picker>
      )}
      <div className="flex max-w-full min-w-0 grow items-center">
        {attached && (
          <span className="flex min-w-0 items-center gap-1 pl-2 text-muted-foreground">
            <FileTextIcon className="size-3 flex-none" />
            <FileName file={attached.file} selected={attached.selected} />
            <Button
              variant="ghost"
              size="icon-xs"
              className="flex-none"
              aria-label="Do not send this file along"
              title="Do not send this file along"
              onMouseDown={(e) => e.preventDefault()} // keep the focus in the input box
              onClick={onTakeOff}
            >
              <XIcon />
            </Button>
          </span>
        )}
        <div className="ml-auto flex flex-none items-center">
          {chat.busy && <Stop slot={slot} />}
          {chat.full !== null && <Fullness slot={slot} full={chat.full} canRelease={chat.commands.some((c) => c.name === "compact")} />}
          <MenuButton name="chats" />
          <MenuButton name="settings" />
        </div>
      </div>
    </div>
  );
}

// Where the cursor goes when a list closes.
const inputBox = () => document.getElementById("input");
// The lists open above the whole input box, like the list of / commands.
const aboveInput = () => inputBox()?.closest("[data-slot=bubble-content]") ?? null;

// The name of what is picked. Claude's default model is only called "Default";
// its description says which one that is.
function nameOf({ value, choices }: Setting): string {
  const choice = choices.find((c) => c.value === value);
  return (value === "default" && choice?.description.length && choice.description.length < 20 && choice.description) || (choice?.label ?? value);
}

function Picker({ label, children }: { label: string; children: ReactNode }) {
  const [open, setOpen] = useState(false);
  // A click on another app does not reach this page, so close when it loses the focus.
  useEffect(() => {
    const close = () => setOpen(false);
    window.addEventListener("blur", close);
    return () => window.removeEventListener("blur", close);
  }, []);
  return (
    <DropdownMenu modal={false} open={open} onOpenChange={setOpen}>
      <DropdownMenuTrigger render={<Button variant="ghost" size="xs" className="min-w-0 text-muted-foreground" />}>
        <span className="truncate">{label}</span>
        <ChevronDownIcon />
      </DropdownMenuTrigger>
      <DropdownMenuContent side="top" sideOffset={8} anchor={aboveInput} className="max-w-96" finalFocus={inputBox}>
        {children}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

function Choices({ setting, choices, onPick }: { setting: Setting; choices: Choice[]; onPick: (value: string) => void }) {
  return (
    <DropdownMenuRadioGroup value={setting.value} onValueChange={onPick}>
      {choices.map((c) => (
        <DropdownMenuRadioItem key={c.value} value={c.value} closeOnClick>
          <span className="flex-none">{c.label}</span>
          <span className="truncate text-xs text-muted-foreground">{c.description}</span>
        </DropdownMenuRadioItem>
      ))}
    </DropdownMenuRadioGroup>
  );
}

// Only there while the agent works. Esc does the same (main.tsx).
function Stop({ slot }: { slot: number }) {
  return (
    <Button
      variant="ghost"
      size="xs"
      className="text-muted-foreground"
      title="Stop (Esc)"
      onMouseDown={(e) => e.preventDefault()} // keep the focus in the input box
      onClick={() => api.send("panel:cancel", slot)}
    >
      <SquareIcon className="size-2" fill="currentColor" />
      Stop
    </Button>
  );
}

// Both menus live in the entrance window, above the input box.
function MenuButton({ name }: { name: Menu }) {
  const { menu } = useStore();
  const label = name === "chats" ? "Chats" : "Settings";
  const Icon = name === "chats" ? MessageSquareTextIcon : SettingsIcon;
  return (
    <Button
      variant="ghost"
      size="icon-xs"
      className="chat-menu"
      aria-label={label}
      aria-expanded={menu === name}
      title={label}
      onClick={() => api.send("panel:menu", { menu: name, above: window.innerHeight - (aboveInput()?.getBoundingClientRect().top ?? 0) })}
    >
      <Icon />
    </Button>
  );
}

const ROUND = 2 * Math.PI * 8;

// A ring that fills up. A click asks the agent to make the chat shorter.
function Fullness({ slot, full, canRelease }: { slot: number; full: number; canRelease: boolean }) {
  return (
    <Button
      variant="ghost"
      size="xs"
      className="text-muted-foreground"
      disabled={!canRelease}
      title={canRelease ? "How full this chat is. Click to free up space." : "How full this chat is"}
      onMouseDown={(e) => e.preventDefault()} // keep the focus in the input box
      onClick={() => api.send("panel:release", slot)}
    >
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="3" aria-hidden className="size-3.5">
        <circle cx="10" cy="10" r="8" opacity="0.3" />
        <circle cx="10" cy="10" r="8" strokeDasharray={`${Math.min(full, 1) * ROUND} ${ROUND}`} transform="rotate(-90 10 10)" />
      </svg>
      {Math.min(Math.round(full * 100), 100)}%
    </Button>
  );
}
