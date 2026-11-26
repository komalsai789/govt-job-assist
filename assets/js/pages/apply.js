/* ============================================================================
   The step before the portal opens.

   Nothing happens here. It exists so the person can see, in advance, exactly
   what NiyuktiAI will type into a government form on their behalf and which
   files it will attach — and can go and fix anything wrong before a portal is
   involved. Pressing the button only opens the portal in Live Working.
   ========================================================================== */

import { jobById } from "../data/jobs.js";
import { loadProfile } from "../data/profile.js";
import { applicantFor } from "../data/applicant.js";
import { evaluateEligibility } from "../data/eligibility.js";
import { escapeHtml, icon } from "../core/ui.js";

const $ = (selector) => document.querySelector(selector);

const VERDICT_ICON = {
  eligible: ["circle-check", "criteria-ok"],
  "needs-info": ["triangle-alert", "criteria-warn"],
  "not-eligible": ["circle-alert", "criteria-bad"],
};

/** The canonical keys, in the words a form would use for them. */
const LABELS = {
  fullName: "Full name",
  fatherName: "Father's name",
  motherName: "Mother's name",
  dob: "Date of birth",
  gender: "Gender",
  category: "Category",
  mobile: "Mobile number",
  email: "Email address",
  nationality: "Nationality",
  aadhaarNumber: "Aadhaar number",
  panNumber: "PAN",
  "address.line1": "Address",
  "address.city": "City / village",
  "address.district": "District",
  "address.state": "State",
  "address.pincode": "PIN code",
  "ssc.board": "Class 10 board",
  "ssc.year": "Class 10 year",
  "ssc.percentage": "Class 10 marks",
  "ssc.roll": "Class 10 hall ticket",
  "inter.board": "Intermediate board",
  "inter.year": "Intermediate year",
  "inter.percentage": "Intermediate marks",
  "inter.roll": "Intermediate hall ticket",
  "degree.board": "Degree university",
  "degree.year": "Degree year",
  "degree.percentage": "Degree marks",
};

function valueRow(label, value, source) {
  return `
    <li class="filled-row fill-ok">
      <span class="filled-mark">${icon("check")}</span>
      <div style="min-width: 0; flex: 1 1 auto">
        <p class="filled-label">${escapeHtml(label)}</p>
        <p class="filled-value">${escapeHtml(value)}</p>
      </div>
      <span class="filled-source">${escapeHtml(source)}</span>
    </li>`;
}

async function main() {
  const id = new URLSearchParams(location.search).get("id");
  if (!id) {
    $("[data-loading]").hidden = true;
    $("[data-missing]").hidden = false;
    return;
  }

  let job;
  let profile;
  let documents;
  let applicant;
  let attachable;
  try {
    job = await jobById(id);
    if (!job) {
      $("[data-loading]").hidden = true;
      $("[data-missing]").hidden = false;
      return;
    }
    ({ profile, documents } = await loadProfile());
    const built = await applicantFor(undefined, profile);
    applicant = built.applicant;
    attachable = built.documents;
  } catch (error) {
    $("[data-loading]").textContent = `Your details could not be read — ${error.message}`;
    return;
  }

  document.title = `Apply · ${job.title} · NiyuktiAI`;
  $("[data-title]").textContent = job.title;
  $("[data-org]").textContent = `${job.organization} — ${job.department}`;
  $("[data-open-portal]").href = `live.html?job=${encodeURIComponent(job.id)}`;
  $("[data-notification]").href = job.officialNotificationUrl;

  // Only the keys a form asks for by name; the rest are shown as a count so
  // the list stays readable.
  const named = Object.entries(applicant).filter(([key]) => key in LABELS);
  const others = Object.keys(applicant).length - named.length;

  $("[data-preview]").innerHTML = named.length
    ? named.map(([key, value]) => valueRow(LABELS[key], value, "Your documents")).join("")
    : `<li>${
        `<div class="empty-state"><span class="empty-state-icon">${icon("file-text")}</span>
         <h3>Nothing to fill with yet</h3>
         <p>Upload a marksheet or a certificate and this list fills itself.</p>
         <a class="btn btn-primary btn-sm" href="documents.html">Upload a document</a></div>`
      }</li>`;

  $("[data-preview-note]").textContent = others > 0
    ? `${others} more value${others === 1 ? "" : "s"} are on file and will be used where the form asks for them.`
    : "";

  const usable = attachable.filter((document) => document.status === "verified");
  $("[data-docs]").innerHTML = usable.length
    ? usable
        .map(
          (document) => `
        <li class="filled-row fill-ok">
          <span class="filled-mark">${icon("upload")}</span>
          <div style="min-width: 0; flex: 1 1 auto">
            <p class="filled-label">${escapeHtml(document.name)}</p>
            <p class="filled-value">${escapeHtml(document.fileName ?? "")}</p>
          </div>
          <span class="filled-source">Verified</span>
        </li>`,
        )
        .join("")
    : `<li class="filled-row fill-skip">
         <span class="filled-mark">${icon("circle-alert")}</span>
         <div><p class="filled-label">No verified document yet</p>
         <p class="filled-value">Only a verified document can be attached. Confirm what was read in My Documents.</p></div>
       </li>`;

  const result = evaluateEligibility(job, profile, documents);
  $("[data-verdict]").textContent = result.summary;
  $("[data-criteria]").innerHTML = result.criteria
    .map((criterion) => {
      const [name, tone] = VERDICT_ICON[criterion.verdict];
      return `
        <li class="criterion ${tone}">
          <span class="criterion-icon">${icon(name)}</span>
          <div style="min-width: 0">
            <p class="criterion-label">${escapeHtml(criterion.label)}</p>
            <p class="criterion-detail">${escapeHtml(criterion.detail)}</p>
          </div>
        </li>`;
    })
    .join("");

  $("[data-loading]").hidden = true;
  $("[data-ready]").hidden = false;
}

void main();
