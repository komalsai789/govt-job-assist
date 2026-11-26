/* ============================================================================
   My Applications.

   One row per application the person started, with the live session's own
   status where there is one. Nothing here claims an application was submitted
   — that word only appears when the run itself finished.
   ========================================================================== */

import { readApplications, removeApplication } from "../data/applications.js";
import { runner } from "../core/api.js";
import { escapeHtml, formatDate, icon, toast } from "../core/ui.js";

const $ = (selector) => document.querySelector(selector);

// The bar carries the badge's own colour: a finished application drawn in the
// same in-progress purple as a half-done one said the opposite of the badge
// beside it.
const STATUS = {
  draft: ["Draft", "badge-neutral", ""],
  "in-progress": ["In progress", "badge-brand", ""],
  "action-required": ["Needs you", "badge-warning", "progress-warning"],
  "payment-pending": ["Payment pending", "badge-warning", "progress-warning"],
  submitted: ["Submitted", "badge-success", "progress-success"],
  failed: ["Stopped", "badge-danger", "progress-danger"],
};

let live = new Set();

function row(application) {
  const [label, tone, barTone] = STATUS[application.status] ?? STATUS.draft;
  const isLive = application.sessionId && live.has(application.sessionId);
  const monogram = (application.organizationShort ?? "")
    .replace(/[^A-Za-z ]/g, "")
    .split(/\s+/)
    .map((part) => part.charAt(0))
    .join("")
    .slice(0, 3)
    .toUpperCase();

  return `
    <article class="application-row">
      <span class="crest" aria-hidden="true">${escapeHtml(monogram)}</span>
      <div class="application-row-main">
        <div class="row-center" style="gap: 0.5rem; flex-wrap: wrap">
          <p class="app-row-title">${escapeHtml(application.jobTitle)}</p>
          <span class="badge ${tone}">${escapeHtml(label)}</span>
          ${isLive ? '<span class="badge badge-success"><span class="live-dot"></span>LIVE</span>' : ""}
        </div>
        <p class="app-row-sub">
          ${escapeHtml(application.organization)} · started ${escapeHtml(formatDate(application.startedAt))}
        </p>
        <div class="row-center" style="gap: 0.75rem; margin-top: 0.625rem">
          <div class="progress progress-sm ${barTone}" style="flex: 1 1 auto; max-width: 22rem">
            <div class="progress-bar" style="width: ${application.progressPercent ?? 0}%"></div>
          </div>
          <span class="text-muted-fg tabular" style="font-size: var(--text-xs)">
            ${application.progressPercent ?? 0}%
          </span>
        </div>
      </div>
      <div class="row-center application-row-actions" style="gap: 0.5rem">
        ${
          isLive
            ? `<a class="btn btn-primary btn-sm" href="live.html">${icon("radio")}Watch live</a>`
            : `<a class="btn btn-outline btn-sm" href="job.html?id=${encodeURIComponent(
                application.jobId,
              )}">The job</a>`
        }
        <button class="btn btn-ghost btn-icon btn-sm" type="button" data-forget="${escapeHtml(
          application.id,
        )}" aria-label="Remove from this list">${icon("trash")}</button>
      </div>
    </article>`;
}

function draw() {
  const tab = new URLSearchParams(location.search).get("tab") ?? "";
  for (const button of document.querySelectorAll("[data-tab]")) {
    button.classList.toggle("active", button.dataset.tab === tab);
  }

  const all = readApplications();
  const shown = tab
    ? all.filter((application) =>
        tab === "action-required"
          ? application.status === "action-required" || application.status === "payment-pending"
          : application.status === tab,
      )
    : all;

  $("[data-applications]").innerHTML = shown.length
    ? shown.map(row).join("")
    : `<div class="card"><div class="empty-state">
         <span class="empty-state-icon">${icon("inbox")}</span>
         <h3>${tab ? "Nothing in this list" : "No application started yet"}</h3>
         <p>${
           tab
             ? "Applications move between these lists as they progress."
             : "Pick a job and press Apply — the portal opens in Live Working and NiyuktiAI fills the form."
         }</p>
         <a class="btn btn-primary btn-sm" href="jobs.html">Find a job</a>
       </div></div>`;
}

async function main() {
  try {
    const history = await runner.history();
    live = new Set((history ?? []).filter((entry) => entry.live).map((entry) => entry.id));
  } catch {
    /* the runner being down only means no LIVE badge */
  }
  draw();

  $("[data-tabs]").addEventListener("click", (event) => {
    const button = event.target.closest("[data-tab]");
    if (!button) return;
    const tab = button.dataset.tab;
    history.replaceState(null, "", tab ? `?tab=${tab}` : location.pathname);
    draw();
  });

  $("[data-applications]").addEventListener("click", (event) => {
    const button = event.target.closest("[data-forget]");
    if (!button) return;
    if (!confirm("Remove this from your list? The portal keeps whatever it already saved.")) return;
    removeApplication(button.dataset.forget);
    toast("Removed from your list.");
    draw();
  });

  window.addEventListener("popstate", draw);
}

void main();
