// The floating chat: all chats of the list, shown one at a time. This page only draws.

import "./panel.css";
import "./links.ts";
import { createRoot } from "react-dom/client";
import { Chat } from "./Chat.tsx";
import { ownFile } from "../../chat/notes.ts";
import { Composer, focusInput } from "./Composer.tsx";
import { api, getStore, loadStore, useStore } from "./store.ts";
import { startWindow } from "./window.ts";

function App() {
  const { active, chats, commands, editor } = useStore();
  const chat = active === null ? undefined : chats[active];
  if (active === null || !chat) return null;
  return (
    <>
      {/* All chats stay on the page, so a half-answered question is still there when you come back. */}
      {Object.entries(chats).map(([slot, each]) => (
        <Chat key={slot} slot={Number(slot)} chat={each} open={Number(slot) === active} />
      ))}
      <Composer key={`${active}:${chat.chatKey}`} slot={active} chat={chat} ownCommands={commands} editor={ownFile(editor, chat.cwd, chat.server)} />
    </>
  );
}

// Esc stops a running turn, then closes. (The / list takes it first, see Composer.)
window.addEventListener("keydown", (e) => {
  if (e.key !== "Escape" || e.defaultPrevented || e.isComposing) return;
  const { active, chats } = getStore();
  if (active !== null && chats[active]?.busy) api.send("panel:cancel", active);
  else api.send("panel:collapse");
});

window.addEventListener("focus", () => {
  if (document.activeElement === document.body) focusInput();
});

const init = await loadStore();
startWindow(init);
createRoot(document.getElementById("root")!).render(<App />);
