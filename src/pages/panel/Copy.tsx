// The copy buttons. Each one copies the thing around it (.copies): it is hidden
// until you point there, and shows a tick when it is done. See .copy in panel.css.

import { api } from "./store.ts";

const TICK = 1500; // ms
const SVG_SIZE = 2000; // px of the longer side; an SVG has no size of its own that is right

export function CopyButton({ what, text, className = "" }: { what: string; text: string; className?: string }) {
  return (
    <button
      type="button"
      className={`copy ${className}`}
      aria-label={`Copy ${what}`}
      title={`Copy ${what}`}
      onClick={(e) => {
        api.send("panel:copy", text);
        tick(e.currentTarget);
      }}
    />
  );
}

// The same button for the code and pictures in the agent's text, which is not
// drawn by React (see Markdown.tsx).
export const copyHtml = (what: "code" | "picture") =>
  `<button type="button" class="copy over" data-copy="${what}" aria-label="Copy ${what}" title="Copy ${what}"></button>`;

window.addEventListener("click", async (e) => {
  const button = e.target instanceof Element && e.target.closest<HTMLElement>("[data-copy]");
  if (!button) return;
  const code = button.parentElement!.querySelector("pre");
  const picture = button.parentElement!.querySelector("img");
  if (code) api.send("panel:copy", code.textContent.replace(/\n$/, ""));
  else if (picture) api.send("panel:copy-picture", await toPng(picture));
  else return;
  tick(button);
});

function tick(button: HTMLElement): void {
  button.classList.add("done");
  setTimeout(() => button.classList.remove("done"), TICK);
}

// The clipboard takes only PNG, so draw the picture again as one.
async function toPng(picture: HTMLImageElement): Promise<Uint8Array<ArrayBuffer>> {
  const { naturalWidth, naturalHeight } = picture;
  const isSvg = /\.svg$/i.test(picture.dataset.file ?? "");
  const scale = isSvg ? Math.max(1, SVG_SIZE / Math.max(naturalWidth, naturalHeight)) : 1;
  const canvas = new OffscreenCanvas(Math.round(naturalWidth * scale), Math.round(naturalHeight * scale));
  canvas.getContext("2d")!.drawImage(picture, 0, 0, canvas.width, canvas.height);
  const png = await canvas.convertToBlob({ type: "image/png" });
  return new Uint8Array(await png.arrayBuffer());
}
