/* ============================================================================
   Alerts.

   There is no alerts table anywhere, and there should not be: an alert is a
   fact about a deadline or a document, computed now. Inventing rows to fill
   this page would be the same mistake as a fabricated qualification.
   ========================================================================== */

import { allJobs, isOpen } from "../data/jobs.js";
import { loadProfile } from "../data/profile.js";
import { evaluateEligibility, daysUntil } from "../data/eligibility.js";
import { alertPreferences, escapeHtml, formatDate, icon } from "../core/ui.js";

const $ = (selector) => document.querySelector(selector);

function alertRow(alert) {
  return `
    <li>
      <a class="alert-row" href="${alert.href}">
        <span class="alert-icon alert-${alert.severity}">${icon(alert.iconName)}</span>
        <div style="min-width: 0; flex: 1 1 auto">
          <p class="alert-title">${escapeHtml(alert.title)}</p>
          <p class="alert-message">${escapeHtml(alert.message)}</p>
        </div>
        <span class="alert-when">${escapeHtml(alert.when)}</span>
      </a>
    </li>`;
}

async function main() {
  const host = $("[data-alerts]");
  const wanted = alertPreferences();
  let alerts = [];

  try {
    const [jobs, { profile, documents }] = await Promise.all([allJobs(), loadProfile()]);

    // Deadlines on recruitments this person actually matches. A closing date
    // for a job they cannot apply for is noise, not an alert.
    for (const job of wanted.deadlines ? jobs.filter(isOpen) : []) {
      if (job.lastDateKnown === false) continue;
      const left = daysUntil(job.lastDate);
      if (left < 0 || left > 14) continue;
      const result = evaluateEligibility(job, profile, documents);
      if (result.verdict === "not-eligible") continue;
      alerts.push({
        severity: left <= 2 ? "critical" : left <= 7 ? "warning" : "info",
        iconName: left <= 2 ? "calendar-clock" : "triangle-alert",
        title: `${job.title} closes ${left === 0 ? "today" : `in ${left} day${left === 1 ? "" : "s"}`}`,
        message: `${job.organization} — you match this one ${result.matchScore}%.`,
        href: `job.html?id=${encodeURIComponent(job.id)}`,
        when: formatDate(job.lastDate),
        order: left,
      });
    }

    const papers = wanted.documents ? documents : [];

    for (const document of papers.filter((d) => d.status === "needs-review")) {
      alerts.push({
        severity: "warning",
        iconName: "triangle-alert",
        title: `${document.name} needs your review`,
        message:
          "Some values could not be read confidently. Confirm them and this document can be attached and quoted.",
        href: "documents.html",
        when: formatDate(document.uploadedAt),
        order: -1,
      });
    }

    for (const document of papers.filter((d) => d.status === "expired")) {
      alerts.push({
        severity: "critical",
        iconName: "circle-alert",
        title: `${document.name} has expired`,
        message: "A fresh certificate is needed before it can be used to claim anything.",
        href: "documents.html",
        when: formatDate(document.expiresAt ?? document.uploadedAt),
        order: -2,
      });
    }

    alerts.sort((a, b) => a.order - b.order);
  } catch (error) {
    host.innerHTML = `<li class="text-danger-fg">${escapeHtml(
      error.message || "Your deadlines could not be checked just now.",
    )}</li>`;
    return;
  }

  // Silence because everything is switched off is not the same as silence
  // because nothing needs doing, and the page has to say which one this is.
  const muted = !wanted.deadlines && !wanted.documents;
  host.innerHTML = alerts.length
    ? alerts.map(alertRow).join("")
    : `<li><div class="empty-state">
         <span class="empty-state-icon">${icon("bell-off")}</span>
         <h3>${muted ? "Both kinds of alert are switched off" : "Nothing needs you right now"}</h3>
         <p>${
           muted
             ? "Nothing is being checked. Turn one back on in Settings and this page fills itself again."
             : "You will hear the moment a deadline nears or a document needs a second look."
         }</p>
         ${muted ? '<a class="btn btn-outline btn-sm" href="settings.html">Open settings</a>' : ""}
       </div></li>`;
}

void main();
