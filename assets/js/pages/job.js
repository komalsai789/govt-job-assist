/* ============================================================================
   One recruitment, in full — and whether this person can apply for it.

   The eligibility panel on the right is the same engine the card's match ring
   used, so the number here and the number on the list can never disagree.
   Where the listing did not state something, this page says so in those words
   rather than printing a default that reads like a fact.
   ========================================================================== */

import { jobById, isOpen, ageText, vacancyText } from "../data/jobs.js";
import { loadProfile } from "../data/profile.js";
import { evaluateEligibility, daysUntil, matchTone, deadlineUrgency } from "../data/eligibility.js";
import { escapeHtml, formatDate, icon } from "../core/ui.js";

const $ = (selector) => document.querySelector(selector);

const VERDICT_ICON = {
  eligible: ["circle-check", "criteria-ok"],
  "needs-info": ["triangle-alert", "criteria-warn"],
  "not-eligible": ["circle-alert", "criteria-bad"],
};

function monogram(job) {
  return job.organizationShort
    .replace(/[^A-Za-z ]/g, "")
    .split(/\s+/)
    .map((part) => part.charAt(0))
    .join("")
    .slice(0, 3)
    .toUpperCase();
}

function badges(job) {
  const closed = !isOpen(job);
  const out = [`<span class="badge badge-${closed ? "neutral" : "success"}">${closed ? "Closed" : "Open"}</span>`];

  if (job.lastDateKnown === false) {
    out.push('<span class="badge badge-neutral">Last date: see notification</span>');
  } else {
    const urgency = deadlineUrgency(job.lastDate);
    const left = daysUntil(job.lastDate);
    const tone = { expired: "neutral", critical: "danger", urgent: "danger", soon: "warning", comfortable: "success" }[urgency];
    out.push(
      `<span class="badge badge-${tone}">${icon("calendar-clock")}${
        urgency === "expired" ? "Closed" : left === 0 ? "Closes today" : `${left} day${left === 1 ? "" : "s"} left`
      }</span>`,
    );
  }
  out.push(`<span class="badge badge-${matchTone(job.matchScore)}">${job.matchScore}% match</span>`);
  return out.join("");
}

const block = (iconName, label, value) => `
  <div class="detail-block">
    <p class="fact-label">${icon(iconName)} ${escapeHtml(label)}</p>
    <p class="detail-block-value">${escapeHtml(value)}</p>
  </div>`;

const row = (label, value, hint = "") => `
  <div class="detail-row">
    <dt>${escapeHtml(label)}</dt>
    <dd>
      ${escapeHtml(value)}
      ${hint ? `<span class="detail-hint">${escapeHtml(hint)}</span>` : ""}
    </dd>
  </div>`;

function fill(job, result) {
  document.title = `${job.title} · NiyuktiAI`;

  $("[data-crest]").textContent = monogram(job);
  $("[data-org]").textContent = job.organization;
  $("[data-title]").textContent = job.title;
  $("[data-department]").textContent = job.department;
  $("[data-badges]").innerHTML = badges(job);

  $("[data-blocks]").innerHTML = [
    block(
      "graduation-cap",
      "Qualification",
      job.qualificationKnown === false ? "See official notification" : job.qualification,
    ),
    block("users", "Age limit", job.ageKnown ? ageText(job) : "See notification"),
    block("building", "Vacancies", vacancyText(job)),
    block("map-pin", "Location", job.state),
  ].join("");

  // "Verified" claimed a check nobody made, in the same sentence that asks the
  // person to verify it themselves. The scan saw it; that is all it did.
  $("[data-source-note]").innerHTML =
    `First seen ${escapeHtml(formatDate(job.verifiedAt))} on ` +
    `<a href="${encodeURI(job.sourceUrl)}" target="_blank" rel="noopener noreferrer">this source</a>. ` +
    `${escapeHtml(job.dataNote ?? "")} Recruitment details change — always read the official ` +
    `notification before applying.`;

  const closed = !isOpen(job);
  $("[data-actions]").innerHTML = `
    ${
      closed
        ? '<span class="btn btn-primary btn-lg disabled" aria-disabled="true">Applications closed</span>'
        : `<a class="btn btn-primary btn-lg" href="apply.html?id=${encodeURIComponent(job.id)}">
             ${icon("sparkles")}Start Application
           </a>`
    }
    <a class="btn btn-outline btn-lg" href="${encodeURI(job.officialNotificationUrl)}"
       target="_blank" rel="noopener noreferrer">
      ${icon("file-text")}Official Notification ${icon("external-link")}
    </a>`;

  $("[data-overview]").textContent = job.overview;
  $("[data-highlights]").innerHTML = (job.highlights ?? [])
    .map((line) => `<li>${icon("circle-check")}<span>${escapeHtml(line)}</span></li>`)
    .join("");

  $("[data-eligibility-rows]").innerHTML = [
    row("Educational qualification", job.qualificationDetail),
    // Where the limit was not read, the notification's own wording is all
    // there is to say — printing a value above it would be inventing one.
    job.ageKnown
      ? row("Age limit", ageText(job), job.ageRelaxationNote)
      : row("Age limit", job.ageRelaxationNote),
    row("Pay scale", job.payScale),
    row("Job type", job.jobType),
    row("Recruitment area", job.location),
  ].join("");

  if (job.importantDates?.length) {
    $("[data-dates-card]").hidden = false;
    $("[data-dates]").innerHTML = job.importantDates
      .map((entry) => row(entry.label, formatDate(entry.date)))
      .join("");
  }

  if (job.feeSlabs?.length) {
    $("[data-fees-card]").hidden = false;
    $("[data-fees]").innerHTML = job.feeSlabs
      .map((slab) => row(slab.label, slab.amount > 0 ? `₹${slab.amount.toLocaleString("en-IN")}` : "No fee"))
      .join("");
  }

  if (job.selectionProcess?.length) {
    $("[data-selection-card]").hidden = false;
    $("[data-selection]").innerHTML = job.selectionProcess
      .map((step) => `<li>${escapeHtml(typeof step === "string" ? step : (step.label ?? ""))}</li>`)
      .join("");
  }

  $("[data-verdict]").textContent = result.summary;
  $("[data-criteria]").innerHTML = result.criteria
    .map((criterion) => {
      const [iconName, tone] = VERDICT_ICON[criterion.verdict];
      const bar =
        criterion.progress && criterion.progress.required > 0
          ? `<div class="progress progress-sm" style="margin-top:.5rem">
               <div class="progress-bar" style="width:${Math.round(
                 (criterion.progress.available / criterion.progress.required) * 100,
               )}%"></div>
             </div>`
          : "";
      return `
        <li class="criterion ${tone}">
          <span class="criterion-icon">${icon(iconName)}</span>
          <div style="min-width: 0">
            <p class="criterion-label">${escapeHtml(criterion.label)}</p>
            <p class="criterion-detail">${escapeHtml(criterion.detail)}</p>
            ${bar}
          </div>
        </li>`;
    })
    .join("");

  $("[data-loading]").hidden = true;
  $("[data-job]").hidden = false;
}

async function main() {
  const id = new URLSearchParams(location.search).get("id");
  if (!id) {
    $("[data-loading]").hidden = true;
    $("[data-missing]").hidden = false;
    return;
  }
  try {
    const [job, { profile, documents }] = await Promise.all([jobById(id), loadProfile()]);
    if (!job) {
      $("[data-loading]").hidden = true;
      $("[data-missing]").hidden = false;
      return;
    }
    const result = evaluateEligibility(job, profile, documents);
    fill({ ...job, matchScore: result.matchScore }, result);
  } catch (error) {
    $("[data-loading]").textContent = `This recruitment could not be loaded — ${error.message}`;
  }
}

void main();
