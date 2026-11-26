/* ============================================================================
   One application, and the run that produced it.

   The steps come from the runner's own history for that session — what
   actually happened on the portal, not a story assembled here.
   ========================================================================== */

import { findApplication } from "../data/applications.js";
import { runner } from "../core/api.js";
import { escapeHtml, formatDate, icon } from "../core/ui.js";

const $ = (selector) => document.querySelector(selector);

// The fourth entry is the bar's tone, so it agrees with the badge above it.
const STATUS = {
  draft: ["Draft", "badge-neutral", "Started, but the portal has not been opened yet.", ""],
  "in-progress": ["In progress", "badge-brand", "The portal is open and the form is being worked through.", ""],
  "action-required": ["Needs you", "badge-warning", "Waiting on something only you can do.", "progress-warning"],
  "payment-pending": ["Payment pending", "badge-warning", "The fee is yours to pay, on the portal.", "progress-warning"],
  submitted: ["Submitted", "badge-success", "The run finished. Whatever the portal saved is saved.", "progress-success"],
  failed: ["Stopped", "badge-danger", "The run was stopped before it finished.", "progress-danger"],
};

const STEP_MARK = {
  running: ["spinner", "step-running"],
  done: ["check", "step-done"],
  waiting: ["triangle-alert", "step-waiting"],
  failed: ["circle-alert", "step-failed"],
  skipped: ["chevron-right", "step-skipped"],
};

async function main() {
  const id = new URLSearchParams(location.search).get("id");
  const application = id ? findApplication(id) : null;
  if (!application) {
    $("[data-loading]").hidden = true;
    $("[data-missing]").hidden = false;
    return;
  }

  document.title = `${application.jobTitle} · NiyuktiAI`;
  const [label, tone, explain, barTone] = STATUS[application.status] ?? STATUS.draft;

  $("[data-crest]").textContent = (application.organizationShort ?? "")
    .replace(/[^A-Za-z ]/g, "")
    .split(/\s+/)
    .map((part) => part.charAt(0))
    .join("")
    .slice(0, 3)
    .toUpperCase();
  $("[data-title]").textContent = application.jobTitle;
  $("[data-org]").textContent = `${application.organization} · started ${formatDate(application.startedAt)}`;
  $("[data-badges]").innerHTML = `<span class="badge ${tone}">${escapeHtml(label)}</span>`;
  $("[data-percent]").textContent = `${application.progressPercent ?? 0}%`;
  $("[data-bar]").style.width = `${application.progressPercent ?? 0}%`;
  if (barTone) $("[data-bar]").closest(".progress").classList.add(barTone);
  $("[data-explain]").textContent = explain;

  $("[data-actions]").innerHTML = `
    <a class="btn btn-outline btn-sm" href="job.html?id=${encodeURIComponent(application.jobId)}">The job</a>
    ${
      application.portalUrl
        ? `<a class="btn btn-ghost btn-sm" href="${encodeURI(application.portalUrl)}" target="_blank" rel="noreferrer">
             ${icon("external-link")}The portal
           </a>`
        : ""
    }`;

  const show = () => {
    $("[data-loading]").hidden = true;
    $("[data-application]").hidden = false;
  };

  // The run itself, if the runner still remembers it.
  if (!application.sessionId) {
    show();
    return;
  }

  try {
    const history = await runner.history();
    const entry = (history ?? []).find((row) => row.id === application.sessionId);
    if (entry?.steps?.length) {
      $("[data-steps]").innerHTML = entry.steps
        .map((step) => {
          const [name, stepTone] = STEP_MARK[step.status] ?? STEP_MARK.done;
          return `
            <li class="step ${stepTone}">
              <span class="step-mark">${icon(name)}</span>
              <div style="min-width: 0">
                <p class="step-title">${escapeHtml(step.title)}</p>
                ${step.detail ? `<p class="step-detail">${escapeHtml(step.detail)}</p>` : ""}
              </div>
            </li>`;
        })
        .join("");
    }
    if (entry?.live) {
      $("[data-badges]").insertAdjacentHTML(
        "beforeend",
        '<span class="badge badge-success"><span class="live-dot"></span>LIVE</span>',
      );
      $("[data-actions]").insertAdjacentHTML(
        "afterbegin",
        `<a class="btn btn-primary btn-sm" href="live.html">${icon("radio")}Watch live</a>`,
      );
    }
  } catch {
    /* the runner being down just means no step list */
  } finally {
    show();
  }
}

void main();
