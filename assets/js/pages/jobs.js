/* ============================================================================
   The jobs list: search, filter, sort, and a card for each recruitment.

   The filters live in the URL rather than in a variable, so a filtered view
   can be linked, bookmarked and reloaded — the same reason the React build
   put them there. Back and forward work because the browser is doing the
   navigating, not a router.
   ========================================================================== */

import { allJobs, isOpen, ageText, vacancyText } from "../data/jobs.js";
import { loadProfile } from "../data/profile.js";
import { evaluateEligibility, daysUntil, matchTone, deadlineUrgency } from "../data/eligibility.js";
import { escapeHtml, formatDate, icon } from "../core/ui.js";

const $ = (selector) => document.querySelector(selector);

const QUALIFICATIONS = [
  "10th Pass",
  "12th Pass",
  "ITI / Diploma",
  "Graduate",
  "Post Graduate",
  "Professional Degree",
];
const JOB_TYPES = [
  "Central Government",
  "State Government",
  "Banking",
  "Railways",
  "Defence",
  "Teaching",
  "PSU",
];

/* --- Where the filters live: the query string ----------------------------- */

function currentFilters() {
  const params = new URLSearchParams(location.search);
  return {
    q: params.get("q") ?? "",
    sort: params.get("sort") ?? "match",
    qualification: params.get("qualification") ?? "",
    state: params.get("state") ?? "",
    jobType: params.get("jobType") ?? "",
    eligibleOnly: params.get("eligibleOnly") === "1",
  };
}

/** Replace rather than push, so the back button leaves the page. */
function applyFilters(changes, { replace = true } = {}) {
  const params = new URLSearchParams(location.search);
  for (const [name, value] of Object.entries(changes)) {
    if (value === "" || value === null || value === false) params.delete(name);
    else params.set(name, value === true ? "1" : value);
  }
  const url = params.toString() ? `?${params}` : location.pathname;
  history[replace ? "replaceState" : "pushState"](null, "", url);
  void render();
}

function activeCount(filters) {
  return ["q", "qualification", "state", "jobType"].filter((key) => filters[key]).length +
    (filters.eligibleOnly ? 1 : 0);
}

/* --- The card ------------------------------------------------------------- */

/** The three facts share one voice for what the board never printed. */
const unstated = (label) => `<span class="fact-unstated">${escapeHtml(label)}</span>`;

/*
 * A notification prices the form by category, so one slab is not "the fee" —
 * taking the first one printed ₹0 on eight listings whose general-category
 * candidates pay several hundred. The card shows the span it costs and the
 * detail page still lists who pays what.
 */
function feeText(job) {
  const amounts = (job.feeSlabs ?? [])
    .map((slab) => slab.amount)
    .filter((amount) => Number.isFinite(amount));
  if (amounts.length === 0) return unstated("See notice");
  const low = Math.min(...amounts);
  const high = Math.max(...amounts);
  const rupees = (value) => `₹${value.toLocaleString("en-IN")}`;
  return low === high ? rupees(low) : `${rupees(low)}–${rupees(high)}`;
}

function deadlinePill(job) {
  if (job.lastDateKnown === false) {
    return '<span class="badge badge-neutral">Last date: see notification</span>';
  }
  const urgency = deadlineUrgency(job.lastDate);
  const left = daysUntil(job.lastDate);
  const tone = { expired: "neutral", critical: "danger", urgent: "danger", soon: "warning", comfortable: "success" }[urgency];
  const label =
    urgency === "expired"
      ? "Closed"
      : left === 0
        ? "Closes today"
        : `${left} day${left === 1 ? "" : "s"} left`;
  return `<span class="badge badge-${tone}">${icon("calendar-clock")}${label}</span>`;
}

function jobCard(job) {
  const closed = !isOpen(job);
  const monogram = job.organizationShort
    .replace(/[^A-Za-z ]/g, "")
    .split(/\s+/)
    .map((part) => part.charAt(0))
    .join("")
    .slice(0, 3)
    .toUpperCase();

  return `
    <article class="job-card${closed ? " is-closed" : ""}">
      <div class="row-center" style="align-items: flex-start; gap: 0.875rem">
        <span class="crest" aria-hidden="true">${escapeHtml(monogram)}</span>
        <div style="min-width: 0; flex: 1 1 auto">
          <p class="job-card-org truncate">${escapeHtml(job.organization)}</p>
          <h3 class="job-card-title">
            <a href="job.html?id=${encodeURIComponent(job.id)}">${escapeHtml(job.title)}</a>
          </h3>
          <div class="row-center" style="gap: 0.5rem; margin-top: 0.375rem">
            <span class="badge badge-${matchTone(job.matchScore)}">${job.matchScore}% match</span>
            <p class="text-muted-fg truncate" style="margin: 0; font-size: var(--text-sm)">
              ${escapeHtml(job.department)}
            </p>
          </div>
        </div>
      </div>

      <div class="job-card-meta">
        <span>${icon("graduation-cap")}${escapeHtml(
          job.qualificationKnown === false ? "Qualification: see notification" : job.qualification,
        )}</span>
        <span>${icon("users")}${escapeHtml(ageText(job))}</span>
        <span>${icon("map-pin")}${escapeHtml(job.state)}</span>
      </div>

      <div class="job-card-facts">
        <div>
          <p class="fact-label">Vacancies</p>
          <p class="fact-value tabular">${
            job.vacancies > 0 ? job.vacancies.toLocaleString("en-IN") : unstated("See notice")
          }</p>
        </div>
        <div>
          <p class="fact-label">Fee</p>
          <p class="fact-value tabular">${feeText(job)}</p>
        </div>
        <div>
          <p class="fact-label">Last date</p>
          <p class="fact-value">${
            job.lastDateKnown === false ? unstated("See notice") : escapeHtml(formatDate(job.lastDate))
          }</p>
        </div>
      </div>

      <div class="row-center" style="flex-wrap: wrap; gap: 0.5rem; margin-top: 1rem">
        <span class="badge badge-${closed ? "neutral" : "success"}">${closed ? "Closed" : "Open"}</span>
        ${deadlinePill(job)}
      </div>

      <div class="job-card-actions">
        <a class="btn btn-outline btn-sm" href="job.html?id=${encodeURIComponent(job.id)}">View Details</a>
        ${
          closed
            ? '<span class="btn btn-primary btn-sm disabled" aria-disabled="true">Closed</span>'
            : `<a class="btn btn-primary btn-sm" href="apply.html?id=${encodeURIComponent(job.id)}">
                 ${icon("sparkles")}Apply with NiyuktiAI
               </a>`
        }
      </div>
    </article>`;
}

/* --- The filter panel ----------------------------------------------------- */

/*
 * `scope` keeps the two copies of this panel apart. The rail and the
 * offcanvas render the same markup, and radios sharing a name are one group
 * however far apart they sit in the document — so without it the offcanvas
 * copy, rendered second, silently unchecked every option on the visible one.
 * The data attribute is what the change handler reads; the name is only for
 * grouping.
 */
function filterPanel(filters, states, scope) {
  const group = (title, name, options, current) => `
    <fieldset class="filter-group">
      <legend>${escapeHtml(title)}</legend>
      <label class="filter-option">
        <input type="radio" name="${scope}-${name}" data-field="${name}" value=""
               ${current ? "" : "checked"} />
        <span>Any</span>
      </label>
      ${options
        .map(
          (option) => `
        <label class="filter-option">
          <input type="radio" name="${scope}-${name}" data-field="${name}"
                 value="${escapeHtml(option)}" ${current === option ? "checked" : ""} />
          <span>${escapeHtml(option)}</span>
        </label>`,
        )
        .join("")}
    </fieldset>`;

  // The drawer already has "Filters" in its own header; printing it again
  // underneath read as a fault. Its Reset still belongs to the panel, so the
  // row survives there only while there is something to reset.
  const active = activeCount(filters);
  const head =
    scope === "drawer" && active === 0
      ? ""
      : `
    <div class="row-center" style="justify-content: space-between; margin-bottom: 0.75rem">
      ${scope === "drawer" ? "<span></span>" : '<h2 class="card-title">Filters</h2>'}
      <button class="btn btn-ghost btn-sm" type="button" data-reset ${active ? "" : "hidden"}>Reset</button>
    </div>`;

  return `
    ${head}

    <label class="filter-option" style="margin-bottom: 0.75rem">
      <input type="checkbox" data-field="eligibleOnly" ${filters.eligibleOnly ? "checked" : ""} />
      <span>Only jobs I am eligible for</span>
    </label>

    ${group("Qualification", "qualification", QUALIFICATIONS, filters.qualification)}
    ${group("Job type", "jobType", JOB_TYPES, filters.jobType)}
    ${group("State", "state", states, filters.state)}`;
}

function wireFilterPanel(host) {
  // The panel is redrawn on every render; the listener goes on the container,
  // which is not, so it is attached once or it stacks up and fires N times.
  if (host.dataset.wired === "1") return;
  host.dataset.wired = "1";
  host.addEventListener("change", (event) => {
    const field = event.target;
    const name = field.dataset.field;
    if (!name) return;
    applyFilters({ [name]: field.type === "checkbox" ? field.checked : field.value });
  });
  // Reset is inside the redrawn markup, so it is reached by delegation too.
  host.addEventListener("click", (event) => {
    if (!event.target.closest("[data-reset]")) return;
    history.replaceState(null, "", location.pathname);
    void render();
  });
}

/* --- Drawing the page ----------------------------------------------------- */

let ready = null;

async function scoredJobs() {
  ready ??= (async () => {
    const [list, { profile, documents }] = await Promise.all([allJobs(), loadProfile()]);
    return list.map((job) => ({
      ...job,
      matchScore: evaluateEligibility(job, profile, documents).matchScore,
      eligible: evaluateEligibility(job, profile, documents).verdict !== "not-eligible",
    }));
  })();
  return ready;
}

function matches(job, filters) {
  if (filters.q) {
    const haystack = `${job.title} ${job.organization} ${job.department}`.toLowerCase();
    if (!haystack.includes(filters.q.toLowerCase())) return false;
  }
  /*
   * `qualification` holds the "10th Pass" placeholder on every listing that
   * never stated one, so filtering for 10th Pass used to return those thirteen
   * as though the board had said so. Unknown is not a match for any of them.
   */
  if (filters.qualification) {
    if (job.qualificationKnown === false) return false;
    if (job.qualification !== filters.qualification) return false;
  }
  if (filters.jobType && job.jobType !== filters.jobType) return false;
  if (filters.state && job.state !== filters.state) return false;
  if (filters.eligibleOnly && !job.eligible) return false;
  return true;
}

function sortJobs(list, sort) {
  const copy = [...list];
  if (sort === "deadline") {
    // A listing with no stated last date carries a placeholder one. Ordering
    // by it would wedge those into the queue at a date nobody published, so
    // they go after everything that has a real closing date.
    return copy.sort((a, b) => {
      if (a.lastDateKnown !== b.lastDateKnown) return a.lastDateKnown ? -1 : 1;
      return new Date(a.lastDate) - new Date(b.lastDate);
    });
  }
  if (sort === "newest") return copy.sort((a, b) => new Date(b.postedAt) - new Date(a.postedAt));
  if (sort === "vacancies") return copy.sort((a, b) => b.vacancies - a.vacancies);
  return copy.sort((a, b) => b.matchScore - a.matchScore);
}

async function render() {
  const filters = currentFilters();
  $("[data-search]").value = filters.q;
  $("[data-clear-search]").hidden = !filters.q;
  $("[data-sort]").value = filters.sort;

  const count = activeCount(filters);
  const badge = $("[data-active-count]");
  badge.hidden = count === 0;
  badge.textContent = String(count);
  $("[data-clear-filters]").hidden = count === 0;

  const host = $("[data-jobs]");
  const status = $("[data-count]");

  let list;
  try {
    list = await scoredJobs();
  } catch (error) {
    status.textContent = "";
    host.innerHTML = `
      <div class="card" style="grid-column: 1 / -1">
        <div class="empty-state">
          <span class="empty-state-icon">${icon("circle-alert")}</span>
          <h3>Could not load jobs</h3>
          <p>${escapeHtml(error.message || "The job feed did not respond.")}</p>
          <button class="btn btn-outline btn-sm" type="button" onclick="location.reload()">Try again</button>
        </div>
      </div>`;
    return;
  }

  // The filter rail's state list is whatever the jobs actually cover, so it
  // can never offer a state with nothing behind it.
  const states = [...new Set(list.map((job) => job.state))].sort();
  for (const [scope, selector] of [["rail", "[data-filters]"], ["drawer", "[data-filters-mobile]"]]) {
    const slot = document.querySelector(selector);
    if (!slot) continue;
    slot.innerHTML = filterPanel(filters, states, scope);
    wireFilterPanel(slot);
  }

  const open = list.filter(isOpen);
  const shown = sortJobs(open.filter((job) => matches(job, filters)), filters.sort);

  status.innerHTML = `<strong class="tabular" style="color: var(--foreground)">${shown.length}</strong> job${
    shown.length === 1 ? "" : "s"
  } found`;

  host.innerHTML = shown.length
    ? shown.map(jobCard).join("")
    : `<div class="card" style="grid-column: 1 / -1">
         <div class="empty-state">
           <span class="empty-state-icon">${icon(count ? "sliders" : "briefcase")}</span>
           <h3>${count ? "No jobs match these filters" : "No jobs available"}</h3>
           <p>${
             count
               ? "Try widening your filters — removing the state or qualification filter usually helps."
               : "New recruitment notifications appear here as soon as they are released."
           }</p>
           ${count ? '<button class="btn btn-outline btn-sm" type="button" data-reset-empty>Clear all filters</button>' : ""}
         </div>
       </div>`;

  host.querySelector("[data-reset-empty]")?.addEventListener("click", () => {
    history.replaceState(null, "", location.pathname);
    void render();
  });
}

/* --- Wiring --------------------------------------------------------------- */

function main() {
  const search = $("[data-search]");
  let timer;
  search.addEventListener("input", () => {
    clearTimeout(timer);
    timer = setTimeout(() => applyFilters({ q: search.value.trim() }), 280);
  });
  $("[data-clear-search]").addEventListener("click", () => applyFilters({ q: "" }));
  $("[data-sort]").addEventListener("change", (event) => applyFilters({ sort: event.target.value }));
  $("[data-filter-form]").addEventListener("submit", (event) => event.preventDefault());
  $("[data-clear-filters]").addEventListener("click", () => {
    history.replaceState(null, "", location.pathname);
    void render();
  });
  window.addEventListener("popstate", () => void render());

  void render();
}

main();
