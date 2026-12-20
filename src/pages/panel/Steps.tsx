// What the agent does between its words: one quiet line per step. Click a line
// to see what came out of it.

import {
  ArrowLeftRightIcon, BrainIcon, CheckIcon, CircleDashedIcon, CircleIcon, FileTextIcon, FolderInputIcon,
  GlobeIcon, ListChecksIcon, type LucideIcon, PencilIcon, SearchIcon, SparklesIcon, TerminalIcon, TrashIcon, WrenchIcon,
} from "lucide-react";
import { memo, type ReactNode } from "react";
import type { Item, ItemOf, Plan, Step as StepData } from "../../types.ts";
import { Bubble, BubbleContent } from "@/components/ui/bubble";
import {
  Trace, TraceCollapsible, TraceCollapsibleContent, TraceCollapsibleTrigger, TraceDescription, TraceIcon, TraceLine, TraceTitle,
} from "@/components/ui/trace";
import { Changes, counts, FileName } from "./Changes.tsx";
import { CopyButton } from "./Copy.tsx";
import { Markdown } from "./Markdown.tsx";

export type StepItem = ItemOf<"tool" | "thought">;

export function isStep(item: Item): item is StepItem {
  return item.kind === "tool" || item.kind === "thought";
}

const SHOWN = 3; // how many of the newest steps show; the earlier ones are folded

// The kinds of steps in ACP.
const ICONS: Partial<Record<StepData["toolKind"], LucideIcon>> = {
  read: FileTextIcon,
  edit: PencilIcon,
  delete: TrashIcon,
  move: FolderInputIcon,
  search: SearchIcon,
  execute: TerminalIcon,
  think: SparklesIcon,
  fetch: GlobeIcon,
  switch_mode: ArrowLeftRightIcon,
};

// live: the agent is still busy with the last of these steps.
export function Steps({ items, live }: { items: StepItem[]; live: boolean }) {
  const earlier = items.length > SHOWN + 1 ? items.slice(0, -SHOWN) : [];
  const rows = (list: StepItem[]) => list.map((item) => <Step key={item.id} item={item} live={live && item === items.at(-1)} />);
  return (
    <Bubble>
      <BubbleContent>
        <Trace>
          {earlier.length > 0 && (
            <Row title={`${earlier.length} earlier steps`} Icon={ListChecksIcon}>
              <Trace>{rows(earlier)}</Trace>
            </Row>
          )}
          {rows(items.slice(earlier.length))}
        </Trace>
      </BubbleContent>
    </Bubble>
  );
}

const Step = memo(function Step({ item, live }: { item: StepItem; live: boolean }) {
  if (item.kind === "thought") {
    return (
      <Row title={live ? "Thinking" : "Thought"} Icon={BrainIcon} status={live ? "running" : undefined}>
        <Markdown text={item.text} />
      </Row>
    );
  }
  return <Tool step={item} />;
});

function Tool({ step }: { step: StepData }) {
  const failed = step.status === "failed";
  const running = step.status === "pending" || step.status === "in_progress";
  // The command behind a step, or a title that does not fit in its line.
  const full = step.command ?? (step.title.length > 45 ? step.title : "");
  const changed = step.changes.length > 0;
  const hasMore = step.detail || step.steps.length > 0 || full || changed || step.file;
  const about = failed
    ? "failed"
    : step.status === "stopped"
      ? "stopped"
      : step.steps.length > 0
        ? `${step.steps.length} steps`
        : counts(step.changes);
  return (
    <Row
      title={step.title}
      about={about}
      Icon={ICONS[step.toolKind] ?? WrenchIcon}
      status={failed ? "error" : running ? "running" : undefined}
    >
      {hasMore && (
        <div className="flex max-h-80 flex-col gap-2 overflow-auto">
          {full && (
            <div className="copies">
              <div className="pr-7 font-mono text-code whitespace-pre-wrap text-foreground">{full}</div>
              {step.command && <CopyButton what="command" text={step.command} className="over line" />}
            </div>
          )}
          {step.steps.length > 0 && (
            <Trace>
              {step.steps.map((each) => (
                <Tool key={each.toolId} step={each} />
              ))}
            </Trace>
          )}
          {changed ? <Changes changes={step.changes} /> : step.file && <div className="flex"><FileName file={step.file} /></div>}
          {step.detail && <Markdown text={step.detail} />}
        </div>
      )}
    </Row>
  );
}

// One line. With something inside, it folds open.
interface RowProps {
  title: string;
  about?: string | null;
  Icon: LucideIcon;
  status?: "running" | "error";
  children?: ReactNode;
}

function Row({ title, about, Icon, status, children }: RowProps) {
  const line = (
    <TraceLine status={status}>
      <TraceIcon>
        <Icon />
      </TraceIcon>
      <TraceTitle>{title}</TraceTitle>
      {about && <TraceDescription>{about}</TraceDescription>}
    </TraceLine>
  );
  if (!children) return line;
  return (
    <TraceCollapsible>
      <TraceCollapsibleTrigger>{line}</TraceCollapsibleTrigger>
      <TraceCollapsibleContent>{children}</TraceCollapsibleContent>
    </TraceCollapsible>
  );
}

// The agent's to-do list, just above the input box. Folded, it shows where the
// agent is.
export function PlanBubble({ entries }: { entries: Plan }) {
  const done = entries.filter((entry) => entry.status === "completed").length;
  const current = entries.find((entry) => entry.status === "in_progress");
  return (
    <Bubble className="mx-1.5 flex-none">
      <BubbleContent
        onMouseDown={(e) => {
          if ((e.target as Element).closest("button")) e.preventDefault();
        }}
      >
        <Row title={current?.content ?? "To do"} about={`${done}/${entries.length}`} Icon={ListChecksIcon}>
          <div className="max-h-60 overflow-auto">
            <Trace>
              {entries.map((entry, i) => (
                <TraceLine key={i} status={entry.status === "pending" ? "pending" : undefined}>
                  <TraceIcon>
                    {entry.status === "completed" ? <CheckIcon /> : entry.status === "in_progress" ? <CircleDashedIcon /> : <CircleIcon />}
                  </TraceIcon>
                  <TraceTitle className={`whitespace-normal ${entry.status === "in_progress" ? "text-foreground" : ""}`}>{entry.content}</TraceTitle>
                </TraceLine>
              ))}
            </Trace>
          </div>
        </Row>
      </BubbleContent>
    </Bubble>
  );
}
