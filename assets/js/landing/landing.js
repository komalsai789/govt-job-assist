/* ============================================================================
   The landing page.

   The repeated sections (features, the document belt, portals, the FAQ) are
   built from the lists below rather than written out twelve times, which is
   also how the React build held them. Everything else is real markup in
   index.html.

   The reveal animations are an IntersectionObserver adding one class; the
   navbar's pill is written straight to the element inside an animation frame.
   No animation library, and nothing that has to load before the page reads.
   ========================================================================== */

import { LEGAL } from "./legal.js";

const $ = (selector) => document.querySelector(selector);
const escape = (value) =>
  String(value ?? "").replace(/[&<>"']/g, (c) =>
    ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c],
  );

/* --- The content the sections are built from ------------------------------ */

const FEATURES = [
  {
    icon: "fa-file-arrow-up",
    title: "Reads any document you own",
    body: "Scans, phone photos, PDFs and DigiLocker exports all work. Skewed pages are straightened and low-light images cleaned up before anything is read.",
    points: ["Aadhaar & PAN", "10th / Inter / Degree memos", "Caste & income certificates", "Handwritten older certificates", "DigiLocker exports"],
  },
  {
    icon: "fa-circle-check",
    title: "Cross-checked, not guessed",
    body: "Every value is verified against a second document before it is written into a field. Where two sources disagree, it stops and asks.",
    points: ["Two-source verification", "Spelling & date mismatch alerts", "Roll number validation", "Flagged before submission", "Nothing auto-corrected silently"],
  },
  {
    icon: "fa-clone",
    title: "Works across every portal",
    body: "One verified profile fills SSC, UPSC, Railway, banking and the state commissions. Nothing is re-entered per site.",
    points: ["SSC, UPSC, RRB, IBPS", "TSPSC & APPSC", "NTA, ESIC, India Post", "New portals by description", "No code change per site"],
  },
  {
    icon: "fa-crop-simple",
    title: "Photo & signature ready",
    body: "Every board publishes its own pixel dimensions and file-size ceiling. Your images are cropped and compressed to whichever one you are applying to.",
    points: ["Exact pixel dimensions", "Compressed to 20–50 KB", "Background cleaned", "Signature auto-cropped", "Per-portal presets"],
  },
  {
    icon: "fa-lock",
    title: "Your data never leaves you",
    body: "Extraction runs locally on your machine. Nothing is uploaded to a server, and nothing is retained once the form is filled.",
    points: ["Private by design", "No server upload", "Nothing retained after filling", "Saved profile stays local", "No third-party sharing"],
  },
  {
    icon: "fa-rotate",
    title: "Fill once, reuse forever",
    body: "Your verified profile is saved. Every notification after the first one is filled from details you have already confirmed.",
    points: ["One-click refill", "Profile versioning", "Multiple applicants", "Edit and re-verify", "Works offline"],
  },
];

const DOCS_A = [
  ["Aadhaar card", "Name, DOB, address, Aadhaar number"],
  ["10th marks memo", "Hall ticket no., school, marks, year"],
  ["Intermediate memo", "Group, board, percentage, year"],
  ["Degree certificate", "University, course, class, year"],
  ["Caste certificate", "Category, issuing authority, number"],
  ["Income certificate", "Annual income, MRO number, validity"],
];

const DOCS_B = [
  ["Residence certificate", "District, mandal, years of residence"],
  ["PwD / Ex-serviceman", "Reservation category, proof number"],
  ["Passport photo", "Cropped and sized per portal"],
  ["Signature", "Trimmed, contrast-cleaned, resized"],
  ["PAN card", "PAN number, name as per PAN"],
  ["Transfer certificate", "Last school, leaving date"],
];

const PORTALS = [
  ["SSC", "Staff Selection Commission"],
  ["UPSC", "Union Public Service Commission"],
  ["RRB", "Railway Recruitment Board"],
  ["IBPS", "Banking personnel selection"],
  ["TSPSC", "Telangana PSC"],
  ["APPSC", "Andhra Pradesh PSC"],
  ["NTA", "National Testing Agency"],
  ["ESIC", "Employees State Insurance"],
  ["India Post", "GDS & postal recruitment"],
  ["DRDO", "Defence R&D recruitment"],
  ["ISRO", "Space centre recruitment"],
  ["State Police", "Constable & SI boards"],
];

const QA = [
  ["Do my documents get uploaded anywhere?", "No. Extraction runs on your own machine and nothing is retained once the form is filled. The assistant only ever writes into the portal you opened."],
  ["What if it reads something wrong?", "Every field is cross-checked against a second document, and anything it is unsure about is flagged for you before submission. You always review the filled form before it is submitted."],
  ["Does it submit the application for me?", "It stops at review. Fees, captchas and the final submit stay in your hands — deliberately, so nothing is filed without you seeing it."],
  ["Which portals are supported today?", "SSC, UPSC, RRB, IBPS, NTA, ESIC, India Post, DRDO, ISRO and the Telangana and Andhra Pradesh commissions, plus state police boards. More are added by describing their fields."],
  ["What does it cost?", "Free while in beta. No card is required to join the early access list."],
];

/* --- Building them -------------------------------------------------------- */

function buildFeatures() {
  $("[data-features]").innerHTML = FEATURES.map(
    (feature) => `
    <article class="reveal-scale card feature-card">
      <span class="tile"><i class="fa-solid ${feature.icon}" aria-hidden="true"></i></span>
      <h3 class="font-display">${escape(feature.title)}</h3>
      <p class="text-mute">${escape(feature.body)}</p>
      <ul class="feature-points">
        ${feature.points
          .map((point) => `<li><i class="fa-solid fa-check" aria-hidden="true"></i>${escape(point)}</li>`)
          .join("")}
      </ul>
    </article>`,
  ).join("");
}

/*
 * Four runs of the same six cards, and the marquee slides through exactly
 * half of them. Two runs would be enough for the loop to close, but half of
 * two runs is only one run wide — on a monitor wider than that, the end of the
 * cycle would show bare track. Half of four clears any screen.
 *
 * Only the first run is read out: the rest are the same six cards again, and a
 * screen reader has no way to see that they are scenery.
 */
const BELT_RUNS = 4;

function buildBelt() {
  const card = ([name, takes]) => `
      <article class="card doc-card">
        <b class="font-display">${escape(name)}</b>
        <span class="text-mute">${escape(takes)}</span>
      </article>`;
  const track = (items) =>
    Array.from({ length: BELT_RUNS }, (_, run) =>
      run === 0
        ? items.map(card).join("")
        : `<div class="doc-run" aria-hidden="true">${items.map(card).join("")}</div>`,
    ).join("");
  $('[data-belt="a"]').innerHTML = track(DOCS_A);
  $('[data-belt="b"]').innerHTML = track(DOCS_B);
}

function buildPortals() {
  $("[data-portals]").innerHTML = PORTALS.map(
    ([name, description]) => `
    <div class="reveal-scale portal-cell">
      <div class="font-display portal-name">${escape(name)}</div>
      <div class="text-mute portal-desc">${escape(description)}</div>
    </div>`,
  ).join("");
}

function buildFaq() {
  $("[data-faq]").innerHTML = QA.map(
    ([question, answer], index) => `
    <div class="faq-item${index === 0 ? " is-open" : ""}">
      <button type="button" class="faq-q" aria-expanded="${index === 0}">
        <span>${escape(question)}</span>
        <i class="fa-solid fa-chevron-down" aria-hidden="true"></i>
      </button>
      <div class="faq-a"><p class="text-mute">${escape(answer)}</p></div>
    </div>`,
  ).join("");

  $("[data-faq]").addEventListener("click", (event) => {
    const button = event.target.closest(".faq-q");
    if (!button) return;
    const item = button.parentElement;
    const open = item.classList.contains("is-open");
    for (const other of $("[data-faq]").children) {
      other.classList.remove("is-open");
      other.querySelector(".faq-q").setAttribute("aria-expanded", "false");
    }
    if (!open) {
      item.classList.add("is-open");
      button.setAttribute("aria-expanded", "true");
    }
  });
}

/* --- The legal documents -------------------------------------------------- */

function buildLegal() {
  const list = $("[data-legal-links]");
  list.innerHTML = Object.entries(LEGAL)
    .map(([key, doc]) => `<li><a href="#" data-legal-open="${key}">${escape(doc.title)}</a></li>`)
    .join("");

  const modal = new bootstrap.Modal($("#legal"));
  const open = (key) => {
    const doc = LEGAL[key];
    if (!doc) return;
    $("#legal-title").textContent = doc.title;
    $("[data-legal-body]").innerHTML = doc.body;
    modal.show();
  };

  document.addEventListener("click", (event) => {
    const link = event.target.closest("[data-legal-open]");
    if (!link) return;
    event.preventDefault();
    open(link.dataset.legalOpen);
  });

  // The sign-in page has no legal modal of its own and sends people here.
  try {
    const wanted = sessionStorage.getItem("niyukti.openLegal");
    if (wanted) {
      sessionStorage.removeItem("niyukti.openLegal");
      open(wanted);
    }
  } catch {
    /* nothing to read it from; the footer links still work */
  }
}

/* --- The navbar ----------------------------------------------------------- */

function wireNav() {
  const nav = $("[data-nav]");
  const bar = $("[data-progress]");
  const pill = $("[data-nav-pill]");
  const links = $("[data-nav-links]");
  const sections = [...links.querySelectorAll("a")].map((a) =>
    document.querySelector(a.getAttribute("href")),
  );

  let current = -1;
  const measure = () => {
    const height = document.documentElement.scrollHeight - window.innerHeight;
    bar.style.transform = `scaleX(${height > 0 ? window.scrollY / height : 0})`;
    nav.classList.toggle("is-lifted", window.scrollY > 24);

    // Whichever section owns the upper third of the viewport is the one being
    // read — measuring against the middle picks the next one far too early.
    const line = window.innerHeight * 0.36;
    let active = -1;
    sections.forEach((section, index) => {
      if (!section) return;
      const box = section.getBoundingClientRect();
      if (box.top <= line && box.bottom > line) active = index;
    });

    if (active !== current) {
      current = active;
      const target = active >= 0 ? links.children[active] : null;
      if (target) {
        pill.style.opacity = "1";
        pill.style.width = `${target.offsetWidth}px`;
        pill.style.transform = `translateX(${target.offsetLeft}px)`;
      } else {
        pill.style.opacity = "0";
      }
    }
  };

  /*
   * Driven by the events that can actually change the answer, not by a frame
   * loop: measuring six sections forces a layout, and doing that sixty times a
   * second forever taxes a page whose panels are all backdrop-filtered even
   * while nobody is touching it. The frame is only there to coalesce a burst
   * of scroll events into one measurement.
   */
  let queued = false;
  const schedule = () => {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      measure();
    });
  };
  addEventListener("scroll", schedule, { passive: true });
  // The pill is placed from its link's own box, so anything that moves that
  // box — a resize, or the display face landing and the widths shifting — has
  // to place it again even when the section being read has not changed.
  const replace = () => {
    current = -1;
    schedule();
  };
  addEventListener("resize", replace);
  document.fonts?.ready.then(replace);
  measure();
}

/** Below the capsule's link breakpoint, the sections live behind a button. */
function wireMenu() {
  const button = $("[data-nav-toggle]");
  const menu = $("[data-nav-menu]");
  const wide = matchMedia("(min-width: 992px)");

  const set = (open) => {
    menu.hidden = !open;
    button.setAttribute("aria-expanded", String(open));
    button.setAttribute("aria-label", open ? "Close the menu" : "Open the menu");
    button.firstElementChild.className = `fa-solid fa-${open ? "xmark" : "bars"}`;
  };

  button.addEventListener("click", () => set(menu.hidden));
  // A chosen link is already scrolling the page behind the sheet.
  menu.addEventListener("click", (event) => {
    if (event.target.closest("a")) set(false);
  });
  document.addEventListener("click", (event) => {
    if (!menu.hidden && !event.target.closest("[data-nav-menu], [data-nav-toggle]")) set(false);
  });
  document.addEventListener("keydown", (event) => {
    if (event.key === "Escape" && !menu.hidden) {
      set(false);
      button.focus();
    }
  });
  // Widened past the breakpoint the links are back in the bar, and a sheet
  // left open would reopen itself on the way back down.
  wide.addEventListener("change", (event) => {
    if (event.matches) set(false);
  });
}

/* --- Reveals -------------------------------------------------------------- */

function wireReveals() {
  const targets = document.querySelectorAll(".reveal, .reveal-scale, .reveal-soft, .reveal-rule");
  // Without IntersectionObserver everything is simply shown; a page that
  // animates is nicer, but a page that never appears is broken.
  if (!("IntersectionObserver" in window)) {
    for (const node of targets) node.classList.add("is-in");
    return;
  }
  const observer = new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        entry.target.classList.add("is-in");
        observer.unobserve(entry.target);
      }
    },
    { rootMargin: "0px 0px -12% 0px", threshold: 0.08 },
  );
  for (const node of targets) observer.observe(node);
}

/** The hero headline, word by word. */
function wireHeadline() {
  const beat = 0.055;
  for (const line of document.querySelectorAll("[data-blur]")) {
    const from = Number.parseFloat(line.dataset.blur) || 0;
    const words = line.textContent.trim().split(/\s+/);
    line.innerHTML = words
      .map(
        (word, index) =>
          `<span class="hero-word" style="animation-delay:${(from + index * beat).toFixed(3)}s">${escape(word)}</span>`,
      )
      .join(" ");
  }
}

/* --- Consent -------------------------------------------------------------- */

function wireConsent() {
  const banner = $("[data-consent]");
  const KEY = "niyukti.consent";
  let answered = null;
  try {
    answered = localStorage.getItem(KEY);
  } catch {
    /* a private window is asked every time, which is the safe way round */
  }
  if (!answered) banner.hidden = false;

  const answer = (value) => {
    try {
      localStorage.setItem(KEY, value);
    } catch {
      /* nothing to remember it with; the page works either way */
    }
    banner.hidden = true;
  };
  $("[data-consent-yes]").addEventListener("click", () => answer("all"));
  $("[data-consent-no]").addEventListener("click", () => answer("essential"));
}

/* --- Contact -------------------------------------------------------------- */

function wireContact() {
  const form = $("[data-contact]");
  const error = $("[data-contact-error]");
  const sent = $("[data-contact-sent]");
  const note = $("[data-contact-sent-note]");
  const dialog = $("#contact");

  // Reopening the dialog has to put the form back, not the receipt.
  dialog.addEventListener("hidden.bs.modal", () => {
    sent.hidden = true;
    form.hidden = false;
    error.hidden = true;
  });

  form.addEventListener("submit", async (event) => {
    event.preventDefault();
    error.hidden = true;
    const data = Object.fromEntries(new FormData(form));
    const button = form.querySelector('button[type="submit"]');
    button.disabled = true;
    try {
      const response = await fetch("/v1/contact", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(data),
      });
      if (!response.ok) throw new Error(`The message could not be sent (${response.status}).`);
      // The service says what happened to the message; say that rather than
      // inventing a second wording for the same thing.
      const body = await response.json().catch(() => null);
      note.textContent = body?.detail || "We read every one, and will reply to the address you gave.";
      form.reset();
      form.hidden = true;
      sent.hidden = false;
    } catch (failure) {
      error.hidden = false;
      error.textContent = failure.message;
    } finally {
      button.disabled = false;
    }
  });
}

/* --- Who is looking ------------------------------------------------------- */

/** Signed in, the buttons say so — the page itself is open to everyone. */
async function wireIdentity() {
  try {
    const me = await fetch("/v1/auth/me", { credentials: "same-origin" }).then((r) =>
      r.ok ? r.json() : null,
    );
    if (!me?.email) return;
    for (const link of document.querySelectorAll("[data-cta]")) {
      link.href = "dashboard.html";
      link.childNodes[0].nodeValue = "Open the app ";
    }
    for (const link of document.querySelectorAll("[data-signed-out]")) link.hidden = true;
  } catch {
    /* signed out is the default the markup already shows */
  }
}

/* --- Go ------------------------------------------------------------------- */

buildFeatures();
buildBelt();
buildPortals();
buildFaq();
buildLegal();
wireHeadline();
wireNav();
wireMenu();
wireReveals();
wireConsent();
wireContact();
void wireIdentity();
$("[data-year]").textContent = String(new Date().getFullYear());
