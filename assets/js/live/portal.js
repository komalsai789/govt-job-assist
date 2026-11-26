/* ============================================================================
   The portal, on screen and under the person's hands.

   The runner streams the real Chromium as JPEG frames; this draws them and
   turns what the person does on the picture back into what the page would
   have received. The arithmetic is the only interesting part: the picture is
   letterboxed inside whatever box the layout gave it, so a click has to be
   un-letterboxed and then scaled by the page size the frame carries.

   A one-pixel transparent textarea holds the keyboard focus, because an Indic
   IME and a paste never arrive as key events — only as composition and
   clipboard events on a real editable element.
   ========================================================================== */

const MOVE_INTERVAL = 40;
const DOUBLE_CLICK_MS = 400;
const DOUBLE_CLICK_SLOP = 4;
const FALLBACK = { width: 1280, height: 800 };

const buttonName = (index) => (index === 1 ? "middle" : index === 2 ? "right" : "left");

export function mountPortal(root, { onPointer, onKey, onText }) {
  const image = root.querySelector("[data-portal-image]");
  const surface = root.querySelector("[data-portal-surface]");
  const catcher = root.querySelector("[data-portal-keys]");
  const urlSlot = root.querySelector("[data-portal-url]");
  const liveSlot = root.querySelector("[data-portal-live]");
  const captionSlot = root.querySelector("[data-portal-caption]");

  let page = { ...FALLBACK };
  let natural = null;
  let interactive = false;
  let over = false;

  /* --- Where a click on the picture lands on the page --------------------- */

  function pointOn(clientX, clientY, clamp) {
    const box = image.getBoundingClientRect();
    if (box.width === 0 || box.height === 0) return null;
    // `object-fit: contain` draws the frame centred with bars on two sides;
    // the fraction across the drawn part is what scales by the page size.
    const shapeWidth = natural?.width ?? page.width;
    const shapeHeight = natural?.height ?? page.height;
    const scale = Math.min(box.width / shapeWidth, box.height / shapeHeight);
    if (!Number.isFinite(scale) || scale <= 0) return null;
    const drawnWidth = shapeWidth * scale;
    const drawnHeight = shapeHeight * scale;
    const x = ((clientX - (box.left + (box.width - drawnWidth) / 2)) / drawnWidth) * page.width;
    const y = ((clientY - (box.top + (box.height - drawnHeight) / 2)) / drawnHeight) * page.height;
    if (!clamp && (x < 0 || y < 0 || x > page.width || y > page.height)) return null;
    return {
      x: Math.round(Math.min(Math.max(x, 0), page.width)),
      y: Math.round(Math.min(Math.max(y, 0), page.height)),
    };
  }

  /* --- Pointer ------------------------------------------------------------ */

  let lastMove = 0;
  let lastDown = { at: 0, x: 0, y: 0, count: 0 };

  surface.addEventListener("pointerdown", (event) => {
    if (!interactive) return;
    const point = pointOn(event.clientX, event.clientY, false);
    catcher.focus({ preventScroll: true });
    if (!point) return;
    surface.setPointerCapture(event.pointerId);
    // Browsers report `detail` inconsistently on pointer events, so a
    // double-click is counted here — it has to select a word on the real page
    // the way it would locally.
    const now = Date.now();
    const repeat =
      now - lastDown.at < DOUBLE_CLICK_MS &&
      Math.abs(point.x - lastDown.x) < DOUBLE_CLICK_SLOP &&
      Math.abs(point.y - lastDown.y) < DOUBLE_CLICK_SLOP;
    const count = repeat ? Math.min(lastDown.count + 1, 3) : 1;
    lastDown = { at: now, x: point.x, y: point.y, count };
    onPointer({ type: "pointer", action: "down", x: point.x, y: point.y, button: buttonName(event.button), clickCount: count });
  });

  surface.addEventListener("pointermove", (event) => {
    if (!interactive) return;
    const now = Date.now();
    if (now - lastMove < MOVE_INTERVAL) return;
    const point = pointOn(event.clientX, event.clientY, true);
    if (!point) return;
    lastMove = now;
    onPointer({ type: "pointer", action: "move", x: point.x, y: point.y });
  });

  surface.addEventListener("pointerup", (event) => {
    if (!interactive) return;
    if (surface.hasPointerCapture(event.pointerId)) surface.releasePointerCapture(event.pointerId);
    const point = pointOn(event.clientX, event.clientY, true);
    if (!point) return;
    onPointer({
      type: "pointer",
      action: "up",
      x: point.x,
      y: point.y,
      button: buttonName(event.button),
      clickCount: lastDown.count || 1,
    });
  });

  // Not passive: without preventDefault the whole NiyuktiAI page scrolls
  // instead of the portal.
  surface.addEventListener(
    "wheel",
    (event) => {
      if (!interactive) return;
      const point = pointOn(event.clientX, event.clientY, false);
      if (!point) return;
      event.preventDefault();
      onPointer({
        type: "pointer",
        action: "wheel",
        x: point.x,
        y: point.y,
        deltaX: Math.round(event.deltaX),
        deltaY: Math.round(event.deltaY),
      });
    },
    { passive: false },
  );

  /* --- Keyboard ----------------------------------------------------------- */

  let composing = false;
  const held = new Set();

  const printable = (event) =>
    event.key.length === 1 && !event.ctrlKey && !event.metaKey && !event.altKey;

  catcher.addEventListener("compositionstart", () => {
    composing = true;
  });
  catcher.addEventListener("compositionend", (event) => {
    composing = false;
    if (event.data) onText(event.data);
    catcher.value = "";
  });

  catcher.addEventListener("keydown", (event) => {
    if (!interactive || composing) return;
    event.preventDefault();
    if (printable(event)) {
      onText(event.key);
      return;
    }
    held.add(event.key);
    onKey("down", event.key);
  });

  catcher.addEventListener("keyup", (event) => {
    if (!interactive || composing) return;
    event.preventDefault();
    if (printable(event)) return;
    held.delete(event.key);
    onKey("up", event.key);
  });

  catcher.addEventListener("paste", (event) => {
    if (!interactive) return;
    event.preventDefault();
    const text = event.clipboardData?.getData("text");
    if (text) onText(text);
  });

  // A key held when focus leaves would stay held on the portal for ever.
  catcher.addEventListener("blur", () => {
    for (const key of held) onKey("up", key);
    held.clear();
    surface.classList.remove("is-focused");
  });
  catcher.addEventListener("focus", () => surface.classList.add("is-focused"));

  /* --- Frames ------------------------------------------------------------- */

  image.addEventListener("load", () => {
    if (image.naturalWidth) natural = { width: image.naturalWidth, height: image.naturalHeight };
  });

  /*
   * The card starts a few hundred pixels down the page, so the bottom strip of
   * the portal — where Save & Continue and Submit live — begins below the fold.
   * Scrolling to it is worse than it sounds: the wheel over the picture belongs
   * to the portal, so the person has to move the pointer off the portal first.
   * Bringing the card up once, when the portal first appears, means the form
   * they came here to work is whole in front of them.
   */
  let shown = false;
  function reveal() {
    if (shown) return;
    shown = true;
    root.scrollIntoView({ block: "center", behavior: "smooth" });
  }

  return {
    draw(frame) {
      if (frame.width && frame.height) {
        page = { width: frame.width, height: frame.height };
        surface.style.aspectRatio = `${frame.width} / ${frame.height}`;
      }
      image.src = `data:image/jpeg;base64,${frame.jpegBase64}`;
      image.classList.remove("is-blank");
      reveal();
      image.alt = `The portal, live: ${frame.title ?? ""}`;
      urlSlot.textContent = frame.url ?? "";
      urlSlot.title = frame.url ?? "";
      liveSlot.textContent = over ? "Last screen" : "Live";
      liveSlot.classList.toggle("is-live", !over);
      captionSlot.textContent = frame.action ?? "";
      captionSlot.hidden = !frame.action;
    },

    setInteractive(value) {
      interactive = value;
      surface.classList.toggle("is-interactive", value);
      catcher.disabled = !value;
    },

    setOver(value) {
      over = value;
      if (value) liveSlot.textContent = "Last screen";
      liveSlot.classList.toggle("is-live", !value);
    },

    setFallbackUrl(url) {
      if (!urlSlot.textContent) urlSlot.textContent = url ?? "";
    },
  };
}
