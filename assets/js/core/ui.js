/* ============================================================================
   The shell's own behaviour: the rail's collapse, the theme, the search
   shortcut, and the two helpers every page uses (icons and toasts).

   Deliberately small. The navigation is real links and real page loads, so
   there is no router here and no state to keep across pages beyond the two
   preferences below.
   ========================================================================== */

import { account } from "./api.js";

/* --- Preferences that outlive the page ------------------------------------ */

const RAIL_KEY = "niyukti.rail.collapsed";
const THEME_KEY = "niyukti.theme";
const ALERTS_KEY = "niyukti.alerts";

/** Read a stored preference without letting a locked-down browser break the
    page — private windows can throw on the very first access. */
function stored(key) {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function remember(key, value) {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* the preference simply will not persist; the page still works */
  }
}

/**
 * Which kinds of alert this person wants. Settings writes these; the alerts
 * page and the dashboard read them — which nothing did before, so the two
 * switches saved, said "Saved.", and changed nothing anywhere.
 */
export function alertPreferences() {
  let stored_ = {};
  try {
    stored_ = JSON.parse(stored(ALERTS_KEY) ?? "{}") ?? {};
  } catch {
    /* an unreadable preference is no preference; both kinds stay on */
  }
  return { deadlines: stored_.deadlines !== false, documents: stored_.documents !== false };
}

export const ALERT_PREFS_KEY = ALERTS_KEY;

/* --- Icons ---------------------------------------------------------------- *
 * Font Awesome, by the short names the pages use rather than the class pairs,
 * so a page that builds rows in script writes `icon("radio")` and never has
 * to remember whether that one is `fa-tower-broadcast` or `fa-signal`. Same
 * markup the static HTML carries.                                            */

const ICONS = {
  "arrow-right": "fa-solid fa-arrow-right",
  "arrow-left": "fa-solid fa-arrow-left",
  bell: "fa-solid fa-bell",
  "bell-off": "fa-solid fa-bell-slash",
  bot: "fa-solid fa-robot",
  briefcase: "fa-solid fa-briefcase",
  building: "fa-solid fa-building",
  "calendar-clock": "fa-solid fa-calendar-day",
  "calendar-days": "fa-solid fa-calendar-days",
  check: "fa-solid fa-check",
  "chevron-right": "fa-solid fa-chevron-right",
  "circle-alert": "fa-solid fa-circle-exclamation",
  "circle-check": "fa-solid fa-circle-check",
  download: "fa-solid fa-download",
  "external-link": "fa-solid fa-arrow-up-right-from-square",
  "file-text": "fa-solid fa-file-lines",
  "folder-open": "fa-solid fa-folder-open",
  "graduation-cap": "fa-solid fa-graduation-cap",
  inbox: "fa-solid fa-inbox",
  "indian-rupee": "fa-solid fa-indian-rupee-sign",
  "life-buoy": "fa-solid fa-life-ring",
  "map-pin": "fa-solid fa-location-dot",
  pause: "fa-solid fa-pause",
  sliders: "fa-solid fa-sliders",
  stop: "fa-solid fa-stop",
  spinner: "fa-solid fa-spinner fa-spin",
  play: "fa-solid fa-play",
  plus: "fa-solid fa-plus",
  radar: "fa-solid fa-satellite-dish",
  radio: "fa-solid fa-tower-broadcast",
  search: "fa-solid fa-magnifying-glass",
  send: "fa-solid fa-paper-plane",
  settings: "fa-solid fa-gear",
  sparkles: "fa-solid fa-wand-magic-sparkles",
  "square-pen": "fa-solid fa-pen-to-square",
  trash: "fa-solid fa-trash",
  "triangle-alert": "fa-solid fa-triangle-exclamation",
  upload: "fa-solid fa-upload",
  user: "fa-solid fa-user",
  users: "fa-solid fa-users",
  x: "fa-solid fa-xmark",
};

export function icon(name, className = "") {
  // An unknown name gets a visible question mark rather than an empty box —
  // a missing icon that looks like nothing is a bug nobody reports.
  const classes = ICONS[name] ?? "fa-solid fa-circle-question";
  return `<i class="${classes}${className ? ` ${className}` : ""}" aria-hidden="true"></i>`;
}

/* --- Toasts --------------------------------------------------------------- */

export function toast(message, variant = "neutral") {
  let tray = document.querySelector(".toast-tray");
  if (!tray) {
    tray = document.createElement("div");
    tray.className = "toast-tray";
    tray.setAttribute("aria-live", "polite");
    document.body.append(tray);
  }
  const node = document.createElement("div");
  node.className = `toast-item toast-${variant}`;
  node.textContent = message;
  tray.append(node);
  // Let it paint at the start state before moving to the end state.
  requestAnimationFrame(() => node.classList.add("is-shown"));
  setTimeout(() => {
    node.classList.remove("is-shown");
    node.addEventListener("transitionend", () => node.remove(), { once: true });
  }, 4200);
}

/* --- The rail ------------------------------------------------------------- */

function wireRail() {
  const rail = document.querySelector(".rail");
  if (!rail) return;
  if (stored(RAIL_KEY) === "1") rail.dataset.collapsed = "true";

  for (const button of document.querySelectorAll("[data-rail-toggle]")) {
    button.addEventListener("click", () => {
      const collapsed = rail.dataset.collapsed !== "true";
      rail.dataset.collapsed = String(collapsed);
      remember(RAIL_KEY, collapsed ? "1" : "0");
    });
  }
}

/* --- The mobile menu ------------------------------------------------------ *
 * Every app page carries a hamburger pointed at `#mobile-rail`, and no page
 * has ever contained one — so on a phone the button did nothing and Profile,
 * Alerts, Settings and Documents were unreachable from most screens. The rail
 * is already in the document (the stylesheet just hides it under 992px), so
 * the drawer is built from it here rather than pasted into a dozen files,
 * which also means the two can never drift apart.                            */

function buildMobileMenu() {
  const rail = document.querySelector(".rail");
  if (!rail || document.getElementById("mobile-rail")) return;

  const drawer = document.createElement("div");
  drawer.className = "offcanvas offcanvas-start mobile-rail";
  drawer.id = "mobile-rail";
  drawer.tabIndex = -1;
  drawer.setAttribute("aria-label", "Main menu");
  drawer.innerHTML = `
    <div class="offcanvas-header">
      <span class="logo">
        <span class="logo-word">NiyuktiAI</span>
      </span>
      <button class="btn btn-ghost btn-icon" type="button" data-bs-dismiss="offcanvas"
              aria-label="Close menu">
        <i class="fa-solid fa-xmark" aria-hidden="true"></i>
      </button>
    </div>
    <div class="offcanvas-body">
      <nav class="rail-nav" aria-label="Main"></nav>
    </div>`;

  const list = rail.querySelector(".rail-nav ul");
  if (list) drawer.querySelector(".rail-nav").append(list.cloneNode(true));

  // The footer's real links only — the rail's collapse buttons and the
  // account dropdown belong to a rail that is not on screen here.
  const foot = document.createElement("div");
  foot.className = "rail-foot";
  for (const link of rail.querySelectorAll(".rail-foot a.rail-link")) foot.append(link.cloneNode(true));
  if (foot.childElementCount > 0) drawer.append(foot);

  // Bootstrap's data-api resolves the target when the button is clicked, so
  // the drawer only has to exist by then.
  document.body.append(drawer);
}

/* --- Theme ---------------------------------------------------------------- */

function wireTheme() {
  const apply = (theme) => {
    document.documentElement.classList.toggle("dark", theme === "dark");
    document.documentElement.style.colorScheme = theme;
  };
  apply(stored(THEME_KEY) ?? "light");

  for (const button of document.querySelectorAll("[data-theme-toggle]")) {
    button.addEventListener("click", () => {
      const next = document.documentElement.classList.contains("dark") ? "light" : "dark";
      apply(next);
      remember(THEME_KEY, next);
    });
  }
}

/* --- Who is signed in ----------------------------------------------------- */

async function wireIdentity() {
  const slots = document.querySelectorAll("[data-user-name], [data-user-email], [data-user-initial]");
  if (slots.length === 0) return;
  const me = await account();
  // The chip's markup reads "Signed in" so a signed-in name has something to
  // replace. Leaving it there when nobody is signed in states the one thing
  // this page can be certain is untrue.
  if (!me) {
    for (const slot of document.querySelectorAll("[data-user-name]")) {
      slot.textContent = "Not signed in";
    }
    return;
  }
  for (const slot of document.querySelectorAll("[data-user-name]")) slot.textContent = me.name ?? "Signed in";
  for (const slot of document.querySelectorAll("[data-user-email]")) slot.textContent = me.email ?? "";
  for (const slot of document.querySelectorAll("[data-user-initial]")) {
    slot.textContent = (me.name ?? me.email ?? "?").trim().charAt(0).toUpperCase();
  }
}

/* --- Search shortcut ------------------------------------------------------ */

function wireSearch() {
  const input = document.querySelector(".topbar-search input");
  if (!input) return;
  document.addEventListener("keydown", (event) => {
    if ((event.ctrlKey || event.metaKey) && event.key.toLowerCase() === "k") {
      event.preventDefault();
      input.focus();
      input.select();
    }
  });
  input.form?.addEventListener("submit", (event) => {
    event.preventDefault();
    const query = input.value.trim();
    if (query) location.href = `/jobs.html?q=${encodeURIComponent(query)}`;
  });
}

/* --- Small shared formatters ---------------------------------------------- */

export function formatDate(value) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return String(value);
  return date.toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" });
}

/** "45 days left", "Closes today", "Closed" — the phrasing the cards use. */
export function daysLeft(value) {
  if (!value) return null;
  const end = new Date(value);
  if (Number.isNaN(end.getTime())) return null;
  const days = Math.ceil((end - new Date()) / 86_400_000);
  if (days < 0) return { days, label: "Closed", tone: "neutral" };
  if (days === 0) return { days, label: "Closes today", tone: "danger" };
  if (days === 1) return { days, label: "1 day left", tone: "danger" };
  return { days, label: `${days} days left`, tone: days <= 7 ? "warning" : "neutral" };
}

export function escapeHtml(value) {
  return String(value ?? "").replace(/[&<>"']/g, (character) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[character],
  );
}

/* --- Go ------------------------------------------------------------------- */

wireRail();
buildMobileMenu();
wireTheme();
wireSearch();
void wireIdentity();
