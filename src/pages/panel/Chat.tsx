// One chat: its messages, steps, approvals and cards. The kinds of items are
// listed at the top of src/types.ts.

import { FileTextIcon, FolderIcon } from "lucide-react";
import { memo, useEffect, useLayoutEffect, useRef } from "react";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import { Button } from "@/components/ui/button";
import { Changes, FileName } from "./Changes.tsx";
import { CopyButton } from "./Copy.tsx";
import { Markdown, SlotContext } from "./Markdown.tsx";
import { Question } from "./Question.tsx";
import { isStep, PlanBubble, type StepItem, Steps } from "./Steps.tsx";
import type { Item, ItemOf, View } from "../../types.ts";
import { whenSaid, whereAndWhen } from "../when.ts";
import { api } from "./store.ts";

export function Chat({ slot, chat, open }: { slot: number; chat: View; open: boolean }) {
  const ref = useRef<HTMLElement>(null);
  const stick = useRef(true); // stay at the bottom, unless the user scrolled up
  const last = chat.items.at(-1);
  const answers = finalAnswers(chat);
  const today = new Date().toDateString();

  const toBottom = () => {
    if (stick.current && ref.current) ref.current.scrollTop = ref.current.scrollHeight;
  };

  // Opening a chat, or saying something, brings the newest into view.
  const saidId = chat.items.findLast((item) => item.kind === "user" || item.kind === "command")?.id;
  useLayoutEffect(() => {
    stick.current = true;
    toBottom();
  }, [open, saidId]);
  useLayoutEffect(toBottom);

  // A row that folds open, or a wider column, also changes the height.
  useEffect(() => {
    const observer = new ResizeObserver(toBottom);
    observer.observe(ref.current!);
    observer.observe(ref.current!.firstElementChild!);
    return () => observer.disconnect();
  }, []);

  return (
    <SlotContext value={slot}>
      <main
        ref={ref}
        hidden={!open}
        onScroll={(e) => {
          const m = e.currentTarget;
          stick.current = m.scrollHeight - m.scrollTop - m.clientHeight < 80;
        }}
        // A click on a button leaves the cursor in the input box.
        onMouseDown={(e) => {
          if ((e.target as Element).closest("button")) e.preventDefault();
        }}
      >
        <div className="messages">
          {groups(chat.items).map((group) =>
            "stepItems" in group ? (
              <Steps key={group.id} items={group.stepItems} live={chat.busy && group.stepItems.at(-1) === last} />
            ) : (
              <ItemView key={group.id} slot={slot} item={group} final={answers.has(group.id)} today={today} />
            ),
          )}
          {chat.thinking && <Typing />}
        </div>
      </main>
      {open && chat.plan.length > 0 && <PlanBubble entries={chat.plan} />}
    </SlotContext>
  );
}

// Steps that follow each other share one bubble.
type OtherItem = Exclude<Item, StepItem>;

function groups(items: Item[]): (OtherItem | { id: number; stepItems: StepItem[] })[] {
  const out: ReturnType<typeof groups> = [];
  for (const item of items) {
    const last = out.at(-1);
    if (!isStep(item)) out.push(item);
    else if (last && "stepItems" in last) last.stepItems.push(item);
    else out.push({ id: item.id, stepItems: [item] });
  }
  return out;
}

// The replies that end the agent's work on a message. What it says between its
// steps is not one of them, and neither is a reply that is still being written.
function finalAnswers({ items, busy }: View): Set<number> {
  const out = new Set<number>();
  let open = !busy; // still looking for the last thing the agent did for this message
  for (const item of items.toReversed()) {
    if (item.kind === "user") open = true;
    else if (item.kind === "reply" || isStep(item)) {
      if (open && item.kind === "reply") out.add(item.id);
      open = false;
    }
  }
  return out;
}

// The last line of a question or an answer: when it was said, and a button to copy it.
function Foot({ at, what, text }: { at?: number; what: string; text: string }) {
  return (
    <div className="foot copy-row">
      {at && <time title={new Date(at).toLocaleString()}>{whenSaid(at)}</time>}
      {text && <CopyButton what={what} text={text} />}
    </div>
  );
}

// The main process sends a new object only for an item that changed, so memo
// keeps the rest as it is. today: a new day changes how the times are written.
interface ItemProps {
  slot: number;
  item: OtherItem;
  final: boolean;
  today: string;
}

const ItemView = memo(function ItemView({ slot, item, final }: ItemProps) {
  switch (item.kind) {
    case "user":
      return (
        <Bubble variant="user" align="end">
          <BubbleContent className="copies whitespace-pre-wrap">
            {!!item.images?.length && (
              <div className="mb-1 flex flex-wrap gap-1.5">
                {item.images.map((image, i) => (
                  <img key={i} className="max-h-40 max-w-full rounded-lg" alt="Attached image" src={`data:${image.mimeType};base64,${image.data}`} />
                ))}
              </div>
            )}
            {item.text}
            {item.files?.map((file, i) => (
              <div key={i} className="mt-1 flex items-center gap-1 text-muted-foreground">
                {file.folder ? <FolderIcon className="size-3 flex-none" /> : <FileTextIcon className="size-3 flex-none" />}
                <FileName file={file.path} />
              </div>
            ))}
            {item.file && (
              <div className="mt-1 flex items-center gap-1 text-muted-foreground">
                <FileTextIcon className="size-3 flex-none" />
                <FileName file={item.file} />
              </div>
            )}
            <Foot at={item.at} what="question" text={item.text} />
          </BubbleContent>
        </Bubble>
      );
    case "command":
      return (
        <Bubble variant="user" align="end">
          <BubbleContent className="text-muted-foreground">{item.text}</BubbleContent>
        </Bubble>
      );
    case "reply":
      // replies use the full width, easier to read
      return (
        <Bubble className="w-full max-w-full">
          <BubbleContent className="copies w-full">
            <Markdown text={item.text} />
            {final && <Foot at={item.at} what="answer" text={item.text} />}
          </BubbleContent>
        </Bubble>
      );
    case "permission":
      return <Permission slot={slot} item={item} />;
    case "question":
      return <Question slot={slot} item={item} />;
    case "themes":
      return <Themes slot={slot} item={item} />;
    case "history":
      return <History slot={slot} item={item} />;
    default: // note, error
      return (
        <Bubble>
          <BubbleContent className={`whitespace-pre-wrap ${item.kind === "error" ? "text-destructive" : "text-muted-foreground"}`}>
            {item.text}
          </BubbleContent>
        </Bubble>
      );
  }
});

function Typing() {
  return (
    <Bubble>
      <BubbleContent className="typing" aria-label="Thinking">
        <span />
        <span />
        <span />
      </BubbleContent>
    </Bubble>
  );
}

function Permission({ slot, item }: { slot: number; item: ItemOf<"permission"> }) {
  // code needs all the room there is
  const wide = item.changes.length > 0;
  return (
    <Bubble variant="needs" className={wide ? "w-full max-w-full" : undefined}>
      <BubbleContent className={wide ? "w-full" : undefined}>
        <div className="max-h-40 overflow-auto font-medium whitespace-pre-wrap">{item.title}</div>
        {item.detail && (
          <div className="mt-1 max-h-72 overflow-auto text-muted-foreground">
            <Markdown text={item.detail} />
          </div>
        )}
        {wide && (
          <div className="mt-2 flex max-h-96 flex-col gap-2 overflow-auto">
            <Changes changes={item.changes} />
          </div>
        )}
        {item.answer ? (
          <div className="mt-1 text-muted-foreground">{item.answer}</div>
        ) : (
          <div className="mt-2 flex flex-wrap gap-1.5">
            {item.options.map((option) => (
              <Button
                key={option.optionId}
                size="sm"
                variant={option.reject ? "outline" : "default"}
                onClick={() => api.send("panel:permission", { slot, id: item.id, optionId: option.optionId })}
              >
                {option.name}
              </Button>
            ))}
          </div>
        )}
      </BubbleContent>
    </Bubble>
  );
}

function Themes({ slot, item }: { slot: number; item: ItemOf<"themes"> }) {
  return (
    <Bubble>
      <BubbleContent>
        {item.answer ? (
          <span className="text-muted-foreground">{item.answer}</span>
        ) : (
          <div className="flex flex-wrap gap-1">
            {item.choices.map((theme) => (
              <Button
                key={theme.key}
                size="sm"
                variant={theme.key === item.current ? "outline" : "ghost"}
                onClick={() => api.send("theme:set", { slot, id: item.id, key: theme.key })}
              >
                {theme.name}
              </Button>
            ))}
          </div>
        )}
      </BubbleContent>
    </Bubble>
  );
}

function History({ slot, item }: { slot: number; item: ItemOf<"history"> }) {
  return (
    <Bubble>
      <BubbleContent className="flex flex-col p-1.5">
        {item.chats.map((past) => (
          <button
            key={past.sessionId}
            type="button"
            className="cursor-pointer rounded-lg px-2 py-1 text-left hover:bg-muted"
            onClick={() => api.send("panel:load", { slot, sessionId: past.sessionId, cwd: past.cwd })}
          >
            {past.title}
            <span className="ml-2 text-xs text-muted-foreground">
              {whereAndWhen(past)}
            </span>
          </button>
        ))}
      </BubbleContent>
    </Bubble>
  );
}
