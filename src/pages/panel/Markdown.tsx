import DOMPurify from "dompurify";
import { Marked } from "marked";
import { createContext, memo, useContext, useLayoutEffect, useRef, useState } from "react";
import { copyHtml } from "./Copy.tsx";
import { looksLikeFile } from "./links.ts";

const escape = (text: string) =>
  text.replaceAll("&", "&amp;").replaceAll('"', "&quot;").replaceAll("<", "&lt;").replaceAll(">", "&gt;");

// Links to files, and `code` that names one, get a data-file (see links.ts).
// Returning false means: draw it the normal way.
const marked = new Marked({
  renderer: {
    link({ href, tokens }) {
      if (/^(https?:|mailto:|#)/i.test(href)) return false;
      const file = href.replace(/^file:\/\//i, "");
      return `<a href="#" data-file="${escape(file)}">${this.parser.parseInline(tokens)}</a>`;
    },
    // Only pictures on this computer. One from the web would tell its site that
    // you are reading this, so it stays a link.
    image({ href, text }) {
      if (/^(https?:|data:)/i.test(href)) return `<a href="${escape(href)}">${escape(text || href)}</a>`;
      return `<span class="copies picture"><img data-file="${escape(href.replace(/^file:\/\//i, ""))}" alt="${escape(text)}">${copyHtml("picture")}</span>`;
    },
    code({ text, escaped }) {
      return `<div class="copies"><pre><code>${escaped ? text : escape(text)}\n</code></pre>${copyHtml("code")}</div>`;
    },
    codespan({ text }) {
      if (!looksLikeFile(text)) return false;
      return `<code data-file="${escape(text)}">${escape(text)}</code>`;
    },
  },
});

// The slot whose chat this is. File names in it start from that chat's folder.
export const SlotContext = createContext(0);

let texts = 0;

// The agent's text, formatted. The look comes from typeset.css.
export const Markdown = memo(function Markdown({ text }: { text: string }) {
  const html = DOMPurify.sanitize(marked.parse(text, { async: false }));
  const ref = useRef<HTMLDivElement>(null);
  const slot = useContext(SlotContext);
  // In the address of its pictures: a plot that was made again has the same name
  // as the old one, and without this the old one would show again.
  const [textId] = useState(() => ++texts);
  // Each new word draws all of the text again. The pictures move over from the
  // text before, so they do not flicker.
  const pictures = useRef(new Map<string, HTMLElement>());
  useLayoutEffect(() => {
    ref.current!.querySelectorAll<HTMLImageElement>("img[data-file]").forEach((img, i) => {
      const file = img.dataset.file!;
      const key = `${i} ${file}`;
      const before = pictures.current.get(key);
      if (before) return img.replaceWith(before);
      pictures.current.set(key, img);
      img.onerror = () => {
        const link = document.createElement("a");
        link.href = "#";
        link.dataset.file = file;
        link.textContent = img.alt || file;
        img.replaceWith(link);
        pictures.current.set(key, link);
      };
      img.crossOrigin = "anonymous"; // so its pixels can be copied
      img.src = `picture:?${new URLSearchParams({ slot: `${slot}`, file, text: `${textId}` })}`;
    });
  }, [html]);
  return <div ref={ref} className="typeset typeset-chat" dangerouslySetInnerHTML={{ __html: html }} />;
});
