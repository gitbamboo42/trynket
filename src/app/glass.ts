// The round corners of the frosted glass. macOS can do this with a mask (a picture
// that says which parts of the blur show), but Electron has no function for it,
// so this calls macOS directly, through koffi.

import { type BrowserWindow, nativeImage } from "electron";

const CORNER = 10; // the system's own, for a window
const SCALE = 2; // picture pixels per point, for sharp corners

type Call = (...args: unknown[]) => unknown;
const mac = process.platform === "darwin" ? await loadMac() : null;

async function loadMac() {
  try {
    const { default: koffi } = await import("koffi");
    const objc = koffi.load("/usr/lib/libobjc.A.dylib");
    koffi.struct("NSSize", { width: "double", height: "double" });
    koffi.struct("NSEdgeInsets", { top: "double", left: "double", bottom: "double", right: "double" });
    const classOf = objc.func("void *objc_getClass(const char *name)");
    const selector = objc.func("void *sel_registerName(const char *name)");
    // Every call to macOS is objc_msgSend, declared once per kind of arguments.
    const send = (result: string, ...args: string[]): ((to: unknown, name: string, ...values: unknown[]) => any) => {
      const call: Call = objc.func("objc_msgSend", result, ["void *", "void *", ...args]);
      return (to, name, ...values) => call(to, selector(name), ...values);
    };
    return {
      classOf,
      get: send("void *"),
      getAt: send("void *", "uint64_t"),
      count: send("uint64_t"),
      isKind: send("bool", "void *"),
      data: send("void *", "const uint8_t *", "uint64_t"),
      give: send("void *", "void *"),
      set: send("void", "void *"),
      setNumber: send("void", "int64_t"),
      setSize: send("void", "NSSize"),
      setInsets: send("void", "NSEdgeInsets"),
      run: send("void"),
    };
  } catch (error) {
    console.error("The glass will have square corners:", error);
    return null;
  }
}

// Rounds the glass's corners. scale is what /size set. Where this cannot work,
// the glass stays as it is, with square corners.
export function roundGlass(win: BrowserWindow, height: number, scale: number): void {
  const corner = Math.round(CORNER * scale);
  if (!mac || height < 2 * corner) return;
  const blur = findBlur(win);
  if (!blur) return;
  const png = drawMask(height, corner);
  const data = mac.data(mac.classOf("NSData"), "dataWithBytes:length:", png, png.length);
  const image = mac.give(mac.get(mac.classOf("NSImage"), "alloc"), "initWithData:", data);
  if (!image) return;
  mac.setSize(image, "setSize:", { width: 2 * corner + 1, height });
  // The corners keep their shape; the middle column stretches to the chat's width.
  mac.setInsets(image, "setCapInsets:", { top: 0, left: corner, bottom: 0, right: corner });
  mac.setNumber(image, "setResizingMode:", 1); // stretch
  mac.set(blur, "setMaskImage:", image);
  mac.run(image, "release"); // the blur keeps it
}

// Electron puts the blur right inside the window, behind the page.
function findBlur(win: BrowserWindow): unknown {
  if (!mac) return null;
  const view = win.getNativeWindowHandle().readBigUInt64LE();
  const inside = mac.get(view, "subviews");
  const count = Number(mac.count(inside, "count"));
  for (let i = 0; i < count; i++) {
    const child = mac.getAt(inside, "objectAtIndex:", i);
    if (mac.isKind(child, "isKindOfClass:", mac.classOf("NSVisualEffectView"))) return child;
  }
  return null;
}

// A thin picture with round corners, solid everywhere else.
function drawMask(height: number, corner: number): Buffer {
  const w = (2 * corner + 1) * SCALE;
  const h = height * SCALE;
  const r = corner * SCALE;
  const pixels = Buffer.alloc(w * h * 4); // black; only how solid it is counts
  for (let y = 0; y < h; y++) {
    const dy = Math.max(r - y - 0.5, y + 0.5 - (h - r), 0);
    for (let x = 0; x < w; x++) {
      const dx = Math.max(r - x - 0.5, x + 0.5 - (w - r), 0);
      const inCorner = Math.min(1, Math.max(0, r - Math.hypot(dx, dy) + 0.5));
      pixels[(y * w + x) * 4 + 3] = Math.round(255 * inCorner);
    }
  }
  return nativeImage.createFromBitmap(pixels, { width: w, height: h }).toPNG();
}
