/* ============================================================================
   The dashboard, filled in.

   Everything on this page is read from the two services — the jobs from the
   scan, the documents and details from the vault, the live session from the
   runner. Nothing is seeded, and nothing is a placeholder that survives a
   failed request: when a call fails the card says so rather than showing a
   confident zero.
   ========================================================================== */

import { jobs as jobsApi, runner } from "../core/api.js";
import { allJobs, isOpen, ageText } from "../data/jobs.js";
import { loadProfile } from "../data/profile.js";
import { evaluateEligibility, daysUntil, ringTone } from "../data/eligibility.js";
import { alertPreferences, escapeHtml, formatDate, icon, toast } from "../core/ui.js";
import { readApplications } from "../data/applications.js";

const $ = (selector) => document.querySelector(selector);
const $$ = (selector) => [...document.querySelectorAll(selector)];

/* --- Small pieces the page draws repeatedly ------------------------------- */

function greeting(now = new Date()) {
  const hour = now.getHours();
  if (hour < 12) return "Good morning";
  if (hour < 17) return "Good afternoon";
  return "Good evening";
}

/** The circular match meter — one SVG, the arc set by stroke-dasharray. */
function ring(value, size = 46, stroke = 4) {
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const filled = (Math.max(0, Math.min(100, value)) / 100) * circumference;
  return `
    <span class="ring ring-${ringTone(value)}" style="width:${size}px;height:${size}px"
          role="img" aria-label="${value}% match">
      <svg viewBox="0 0 ${size} ${size}">
        <circle class="ring-track" cx="${size / 2}" cy="${size / 2}" r="${radius}" stroke-width="${stroke}" />
        <circle class="ring-value" cx="${size / 2}" cy="${size / 2}" r="${radius}" stroke-width="${stroke}"
                stroke-dasharray="${filled} ${circumference}" />
      </svg>
      <span class="ring-label">${value}</span>
    </span>`;
}

function orgInitials(job) {
  return job.organizationShort
    .replace(/[^A-Za-z ]/g, "")
    .split(/\s+/)
    .map((part) => part.charAt(0))
    .join("")
    .slice(0, 3)
    .toUpperCase();
}

function matchRow(job) {
  const remaining = daysUntil(job.lastDate);
  /*
   * A listing with no closing date carries a placeholder one so the list can
   * still be ordered. The row printed it — "LAST DATE 12 Oct 2026" — directly
   * above its own "Last date: see notification", which is both a date nobody
   * published and a plain contradiction.
   */
  const known = job.lastDateKnown !== false;
  const closingClass = !known
    ? "text-muted-fg"
    : remaining <= 3
      ? "text-danger-fg"
      : remaining <= 10
        ? "text-warning-fg"
        : "text-success-fg";
  const closingText = !known ? "Not stated" : remaining >= 0 ? `${remaining} days left` : "Closed";

  return `
    <li class="match-row">
      <div class="match-main">
        <span class="crest" aria-hidden="true">${escapeHtml(orgInitials(job))}</span>
        <div style="min-width: 0">
          <h3>${escapeHtml(job.title)}</h3>
          <p class="match-org">${escapeHtml(job.organization)}</p>
          <div class="match-facts">
            <span>${icon("graduation-cap")}${escapeHtml(
              job.qualificationKnown === false ? "See notification" : job.qualification,
            )}</span>
            <span>${icon("users")}${escapeHtml(ageText(job))}</span>
          </div>
        </div>
      </div>
      <div class="match-meter">
        ${ring(job.matchScore)}
        <span>Match</span>
      </div>
      <div class="match-date">
        <p class="match-date-label">${icon("calendar-days")}Last date</p>
        <p class="match-date-value">${
          known
            ? escapeHtml(formatDate(job.lastDate))
            : '<span class="fact-unstated">See notification</span>'
        }</p>
        <p class="match-date-left ${closingClass}">${escapeHtml(closingText)}</p>
      </div>
      <a class="btn btn-outline btn-sm" href="job.html?id=${encodeURIComponent(job.id)}">View &amp; Apply</a>
    </li>`;
}

function emptyState(iconName, title, description, action = "") {
  return `
    <div class="empty-state">
      <span class="empty-state-icon">${icon(iconName)}</span>
      <h3>${escapeHtml(title)}</h3>
      <p>${escapeHtml(description)}</p>
      ${action}
    </div>`;
}

/* --- The page ------------------------------------------------------------- */

async function fillGreeting() {
  $("[data-greeting]").textContent = greeting();
  try {
    const { profile } = await loadProfile();
    const first = (profile.fullName || "").split(" ").slice(0, 2).join(" ");
    $("[data-first-name]").textContent = first || "there";
  } catch {
    $("[data-first-name]").textContent = "there";
  }
}

async function fillJobsAndStats() {
  let scored = [];
  try {
    const [list, { profile, documents }] = await Promise.all([allJobs(), loadProfile()]);
    const open = list.filter(isOpen);
    // The score is the eligibility engine's, computed here from the person's
    // own details — the same number the job page and the checklist will show.
    scored = open
      .map((job) => ({ ...job, matchScore: evaluateEligibility(job, profile, documents).matchScore }))
      .sort((a, b) => b.matchScore - a.matchScore);

    const week = open.filter((job) => {
      const left = daysUntil(job.lastDate);
      return job.lastDateKnown !== false && left >= 0 && left <= 7;
    }).length;

    $('[data-stat="open"]').textContent = String(open.length);
    $('[data-stat="deadlines"]').textContent = String(week);

    // `postedAt` is the day the scan first saw the listing, not the day the
    // issuer released it — the boards do not carry that. The caption said
    // "posted this week" for all of them, which was a claim about the issuer.
    const seenThisWeek = open.filter((job) => daysUntil(job.postedAt) >= -7).length;
    if (seenThisWeek > 0) {
      $('[data-caption="open"]').textContent = `${seenThisWeek} first seen this week`;
    }

    const matches = $("[data-matches]");
    // Six, not three: the status cards beside this one run to roughly twice
    // the height of a three-row list, and the column ended in half a screen
    // of nothing. There are over a hundred open recruitments to draw from.
    matches.innerHTML = scored.length
      ? scored.slice(0, 6).map(matchRow).join("")
      : `<li>${emptyState(
          "briefcase",
          "No matching jobs right now",
          "Complete your profile so we can match you against more recruitments.",
          '<a class="btn btn-primary btn-sm" href="profile.html">Complete profile</a>',
        )}</li>`;
  } catch (error) {
    $('[data-stat="open"]').textContent = "—";
    $('[data-stat="deadlines"]').textContent = "—";
    $("[data-matches]").innerHTML = `<li>${emptyState(
      "circle-alert",
      "The job list could not be loaded",
      error.message || "The document service did not answer.",
    )}</li>`;
  }
  return scored;
}

function fillApplications() {
  const applications = readApplications();
  const tracked = applications.filter((a) => a.status !== "failed").slice(0, 3);
  const counts = applications.reduce((tally, a) => {
    tally[a.status] = (tally[a.status] ?? 0) + 1;
    return tally;
  }, {});

  $('[data-stat="applications"]').textContent = String(applications.length);
  const action = (counts["action-required"] ?? 0) + (counts["payment-pending"] ?? 0);
  $('[data-stat="action"]').textContent = String(action);
  if (action > 0) {
    $('[data-caption="action"]').textContent = "Needs your attention";
    $("[data-action-tile]").classList.replace("tone-info", "tone-danger");
  }
  const inProgress = counts["in-progress"] ?? 0;
  const submitted = counts.submitted ?? 0;
  if (inProgress > 0) $('[data-caption="applications"]').textContent = `${inProgress} in progress`;
  else if (submitted > 0) $('[data-caption="applications"]').textContent = `${submitted} submitted so far`;

  const host = $("[data-applications]");
  if (tracked.length === 0) {
    host.innerHTML = emptyState(
      "inbox",
      "No application started yet",
      "Pick a job and NiyuktiAI prepares the form.",
      '<a class="btn btn-primary btn-sm" href="jobs.html">Explore Jobs</a>',
    );
    return;
  }

  host.innerHTML = tracked
    .map((application) => {
      const tone =
        application.status === "submitted"
          ? "progress-success"
          : application.status === "action-required" || application.status === "payment-pending"
            ? "progress-warning"
            : "";
      const sub =
        application.status === "submitted"
          ? "Application submitted"
          : application.status === "action-required" || application.status === "payment-pending"
            ? "Waiting for your action"
            : application.status === "draft"
              ? "Draft saved"
              : "Application in progress";
      return `
        <a class="app-row" href="application.html?id=${encodeURIComponent(application.id)}">
          <div class="row-center" style="align-items: flex-start; gap: 0.75rem">
            <span class="crest" style="width:2.25rem;height:2.25rem">${escapeHtml(
              (application.organizationShort ?? "").slice(0, 3).toUpperCase(),
            )}</span>
            <div style="min-width: 0; flex: 1 1 auto">
              <p class="app-row-title">${escapeHtml(application.jobTitle)}</p>
              <p class="app-row-sub">${escapeHtml(sub)}</p>
            </div>
            <span class="badge badge-neutral">${escapeHtml(application.status.replace(/-/g, " "))}</span>
          </div>
          <div class="row-center" style="gap: 0.75rem; margin-top: 0.75rem">
            <div class="progress progress-sm ${tone}" style="flex: 1 1 auto">
              <div class="progress-bar" style="width: ${application.progressPercent ?? 0}%"></div>
            </div>
            <span class="text-muted-fg tabular" style="width: 2.25rem; text-align: right; font-size: var(--text-xs)">
              ${application.progressPercent ?? 0}%
            </span>
          </div>
        </a>`;
    })
    .join("");
}

/**
 * Alerts are raised from real deadlines and real document issues — there is
 * no alerts table anywhere, and inventing one would be the same mistake as a
 * fabricated qualification.
 */
function fillAlerts(scored, documents) {
  const alerts = [];
  // The same two switches the alerts page reads — this card is the same feed.
  const wanted = alertPreferences();

  for (const job of wanted.deadlines ? scored.slice(0, 20) : []) {
    if (job.lastDateKnown === false) continue;
    const left = daysUntil(job.lastDate);
    if (left < 0 || left > 7) continue;
    alerts.push({
      severity: left <= 2 ? "critical" : "warning",
      iconName: left <= 2 ? "calendar-clock" : "triangle-alert",
      title: `${job.title} closes ${left === 0 ? "today" : `in ${left} day${left === 1 ? "" : "s"}`}`,
      message: `${job.organization} — you match this one ${job.matchScore}%.`,
      href: `job.html?id=${encodeURIComponent(job.id)}`,
      when: formatDate(job.lastDate),
    });
  }

  const papers = wanted.documents ? documents : [];
  for (const document of papers.filter((d) => d.status === "needs-review").slice(0, 3)) {
    alerts.push({
      severity: "warning",
      iconName: "triangle-alert",
      title: `${document.name} needs your review`,
      message: "Some values could not be read confidently. Check them before this is attached.",
      href: "documents.html",
      when: formatDate(document.uploadedAt),
    });
  }

  const host = $("[data-alerts]");
  if (alerts.length === 0) {
    host.innerHTML = `<li>${emptyState(
      "bell-off",
      "No alerts yet",
      "You will hear the moment a deadline nears.",
    )}</li>`;
    return;
  }

  host.innerHTML = alerts
    .slice(0, 4)
    .map(
      (alert) => `
      <li>
        <a class="alert-row" href="${alert.href}">
          <span class="alert-icon alert-${alert.severity}">${icon(alert.iconName)}</span>
          <div style="min-width: 0; flex: 1 1 auto">
            <p class="alert-title">${escapeHtml(alert.title)}</p>
            <p class="alert-message">${escapeHtml(alert.message)}</p>
          </div>
          <span class="alert-when">${escapeHtml(alert.when)}</span>
        </a>
      </li>`,
    )
    .join("");
}

function fillDocuments(documents) {
  const verified = documents.filter((d) => d.status === "verified").length;
  const total = documents.length;
  const percent = total > 0 ? Math.round((verified / total) * 100) : 0;
  $("[data-doc-verified]").textContent = String(verified);
  $("[data-doc-of]").textContent = `of ${total} document${total === 1 ? "" : "s"} verified`;
  $("[data-doc-bar]").style.width = `${percent}%`;
}

/*
 * The next scan is an hour away, so a date on its own said "it scans again on
 * 4 Sept 2026" — today, which reads as though nothing more is coming. A time
 * answers the question the sentence is actually asking.
 */
function nextScanPhrase(iso) {
  if (!iso) return "every hour";
  const next = new Date(iso);
  if (Number.isNaN(next.getTime())) return "every hour";
  const clock = next.toLocaleTimeString("en-IN", { hour: "numeric", minute: "2-digit" });
  return next.toDateString() === new Date().toDateString()
    ? `today at ${clock}`
    : `on ${formatDate(iso)} at ${clock}`;
}

async function fillScan() {
  try {
    const status = await jobsApi.status();
    $("[data-scan-total]").textContent = String(status.total ?? 0);
    $("[data-scan-unit]").textContent = `${status.total === 1 ? "job" : "jobs"} found on the boards`;
    const last = status.lastScan;
    if (last) {
      const when = last.finishedAt ? formatDate(last.finishedAt) : "recently";
      const added = typeof last.added === "number" ? ` and found ${last.added} new` : "";
      $("[data-scan-note]").textContent =
        `Your AI agent (${last.model ?? "on-device"}) last read the boards on ${when}${added}. ` +
        `It scans again ${nextScanPhrase(last.nextScanAt)}.`;
    }
  } catch {
    $("[data-scan-total]").textContent = "—";
    $("[data-scan-note]").textContent = "The scan status could not be read just now.";
  }
}

async function fillLiveBand() {
  try {
    const history = await runner.history();
    const live = (history ?? []).find((entry) => entry.live);
    if (!live) return;
    const band = $("[data-live-band]");
    band.classList.remove("live-band-idle");
    $("[data-live-badge]").hidden = false;
    $("[data-live-title]").textContent = "NiyuktiAI is working on an application";
    $("[data-live-note]").textContent = live.job
      ? `${live.job.title} (${live.job.organization}) — for ${live.person.name}. The portal is on screen there and you can work it yourself. Nothing is submitted without you.`
      : `Applying for ${live.person.name} on ${live.portal.name}.`;
    const action = $("[data-live-action]");
    action.href = "live.html";
    action.innerHTML = `Watch it live ${icon("arrow-right")}`;
  } catch {
    // The runner not being up is not an error worth showing here — the band
    // simply stays as it is, saying nothing is running.
  }
}

function wireScanButton() {
  const button = $("[data-scan-now]");
  button.addEventListener("click", async () => {
    button.disabled = true;
    button.textContent = "Scanning…";
    try {
      await jobsApi.scan();
      toast("Scan finished — reloading the list.", "success");
      location.reload();
    } catch (error) {
      toast(error.message || "The scan could not run.", "danger");
      button.disabled = false;
      button.textContent = "Scan now";
    }
  });
}

async function main() {
  wireScanButton();
  void fillGreeting();
  void fillScan();
  void fillLiveBand();
  fillApplications();

  const scored = await fillJobsAndStats();
  try {
    const { documents } = await loadProfile();
    fillDocuments(documents);
    fillAlerts(scored, documents);
  } catch {
    $("[data-doc-of]").textContent = "documents could not be read";
    fillAlerts(scored, []);
  }
}

void main();
