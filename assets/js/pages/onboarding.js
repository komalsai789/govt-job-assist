/* ============================================================================
   Setting up the profile for the first time.

   Six steps, and every one of them optional. What is typed here goes into the
   same vault the documents fill, under the same keys — so a value given here
   and a value read from a marksheet are the same value, and the person is
   never asked for something a document already carries.

   Anything already on file is shown filled in, because asking a returning
   person to retype what NiyuktiAI already knows would be the exact problem
   this product exists to remove.
   ========================================================================== */

import { vault, SELF_ID } from "../core/api.js";
import { loadProfile } from "../data/profile.js";
import { escapeHtml, icon, toast } from "../core/ui.js";

const $ = (selector) => document.querySelector(selector);

/* --- The steps ------------------------------------------------------------ */

const text = (key, label, options = {}) => ({ kind: "text", key, label, ...options });

const STEPS = [
  {
    id: "personal",
    title: "About you",
    lede: "The fields every single application starts with.",
    fields: [
      text("full_name", "Full name, as printed on your certificates"),
      text("father_name", "Father's name"),
      text("mother_name", "Mother's name"),
      text("dob", "Date of birth", { type: "date" }),
      {
        kind: "choice",
        key: "gender",
        label: "Gender",
        options: ["Male", "Female", "Transgender"],
      },
    ],
  },
  {
    id: "education",
    title: "Your qualifications",
    lede: "This is what the eligibility check reads. A marksheet uploaded later fills it more exactly.",
    fields: [
      text("ssc.board", "Class 10 board"),
      text("ssc.year", "Class 10 year of passing", { type: "number", placeholder: "2021" }),
      text("inter.board", "Intermediate board or college"),
      text("inter.year", "Intermediate year of passing", { type: "number", placeholder: "2023" }),
      text("degree.board", "Degree university", { hint: "Leave blank if you have not started one." }),
    ],
  },
  {
    id: "category",
    title: "Category and relaxations",
    lede: "Category decides the fee you pay and the age relaxation you get. It is only claimed where you hold the certificate.",
    fields: [
      {
        kind: "choice",
        key: "category",
        label: "Category",
        options: ["General", "OBC-NCL", "SC", "ST", "EWS"],
      },
      {
        kind: "choice",
        key: "pwd",
        label: "Do you have a PwBD certificate?",
        options: ["No", "Yes"],
      },
      {
        kind: "choice",
        key: "exServiceman",
        label: "Ex-serviceman?",
        options: ["No", "Yes"],
      },
    ],
  },
  {
    id: "address",
    title: "Where you live",
    lede: "Domicile decides which state recruitments you are eligible for.",
    fields: [
      text("address", "Address"),
      text("city", "City, town or village"),
      text("district", "District"),
      text("state", "State"),
      text("pincode", "PIN code", { type: "text", placeholder: "522002", maxlength: 6 }),
    ],
  },
  {
    id: "contact",
    title: "How portals reach you",
    lede: "Every portal asks for both, and both must match what you use for the OTP.",
    fields: [
      text("mobile", "Mobile number", { type: "tel", maxlength: 10 }),
      text("email", "Email address", { type: "email" }),
    ],
  },
  {
    id: "documents",
    title: "Your documents",
    lede: "This is the part that does the work. Everything above can be read from a document, and read more accurately than it can be typed.",
    fields: [],
  },
];

let stepIndex = 0;
let details = {};

/* --- Drawing -------------------------------------------------------------- */

function field(spec) {
  const value = details[spec.key] ?? "";
  if (spec.kind === "choice") {
    return `
      <fieldset class="onboard-field">
        <legend class="form-label">${escapeHtml(spec.label)}</legend>
        <div class="onboard-choices">
          ${spec.options
            .map(
              (option) => `
            <label class="filter-option">
              <input type="radio" name="${escapeHtml(spec.key)}" value="${escapeHtml(option)}"
                     ${value === option ? "checked" : ""} />
              <span>${escapeHtml(option)}</span>
            </label>`,
            )
            .join("")}
        </div>
      </fieldset>`;
  }
  return `
    <div class="onboard-field">
      <label class="form-label" for="f-${escapeHtml(spec.key)}">${escapeHtml(spec.label)}</label>
      <input class="form-control" id="f-${escapeHtml(spec.key)}" name="${escapeHtml(spec.key)}"
             type="${spec.type ?? "text"}" value="${escapeHtml(value)}"
             ${spec.placeholder ? `placeholder="${escapeHtml(spec.placeholder)}"` : ""}
             ${spec.maxlength ? `maxlength="${spec.maxlength}"` : ""} />
      ${spec.hint ? `<p class="form-hint">${escapeHtml(spec.hint)}</p>` : ""}
    </div>`;
}

function draw() {
  const step = STEPS[stepIndex];
  $("[data-step-n]").textContent = String(stepIndex + 1);
  $("[data-step-total]").textContent = String(STEPS.length);
  $("[data-progress]").style.width = `${Math.round(((stepIndex + 1) / STEPS.length) * 100)}%`;
  $("[data-step-title]").textContent = step.title;
  $("[data-step-lede]").textContent = step.lede;
  $("[data-back]").hidden = stepIndex === 0;
  $("[data-next]").innerHTML =
    stepIndex === STEPS.length - 1 ? `Finish ${icon("check")}` : `Continue ${icon("arrow-right")}`;

  $("[data-stepper]").innerHTML = STEPS.map(
    (other, index) => `
    <li class="${index < stepIndex ? "is-done" : index === stepIndex ? "is-current" : ""}">
      <span>${index < stepIndex ? icon("check") : index + 1}</span>
      <small>${escapeHtml(other.title)}</small>
    </li>`,
  ).join("");

  $("[data-form]").innerHTML = step.fields.length
    ? step.fields.map(field).join("")
    : `<div class="empty-state">
         <span class="empty-state-icon">${icon("folder-open")}</span>
         <h3>Upload what you have</h3>
         <p>
           A Class 10 marksheet alone fills the board, the hall ticket number, the marks and the
           year — more precisely than anyone types them.
         </p>
         <a class="btn btn-primary btn-sm" href="documents.html">Go to My Documents</a>
       </div>`;
}

/* --- Saving --------------------------------------------------------------- */

/** Only what changed, so a blank left blank does not overwrite a document. */
function collect() {
  const step = STEPS[stepIndex];
  const form = $("[data-form]");
  const changes = {};
  for (const spec of step.fields) {
    const node =
      spec.kind === "choice"
        ? form.querySelector(`input[name="${spec.key}"]:checked`)
        : form.querySelector(`[name="${spec.key}"]`);
    const value = node?.value?.trim() ?? "";
    if (value && value !== (details[spec.key] ?? "")) changes[spec.key] = value;
  }
  return changes;
}

async function saveAndAdvance(direction) {
  const error = $("[data-error]");
  error.hidden = true;

  if (direction > 0) {
    const changes = collect();
    if (Object.keys(changes).length > 0) {
      $("[data-next]").disabled = true;
      try {
        await vault.saveDetails(SELF_ID, changes);
        details = { ...details, ...changes };
      } catch (failure) {
        error.hidden = false;
        error.textContent = failure.message || "That could not be saved. Your answers are still here.";
        $("[data-next]").disabled = false;
        return;
      } finally {
        $("[data-next]").disabled = false;
      }
    }
  }

  const next = stepIndex + direction;
  if (next >= STEPS.length) {
    toast("Profile saved. Every form from here on is filled from it.", "success");
    location.href = "dashboard.html";
    return;
  }
  stepIndex = Math.max(0, next);
  draw();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

async function main() {
  try {
    // Two sources, and they are not the same: `details` is what the person
    // typed, while the profile is that *plus* everything the documents
    // certify. A name read off a caste certificate belongs in this form
    // already filled in — asking for it again is the problem this product
    // exists to remove. Typed values still win where both have one.
    const [stored, loaded] = await Promise.all([
      vault.details(SELF_ID).catch(() => ({})),
      loadProfile().catch(() => null),
    ]);
    const typed = stored?.details ?? stored ?? {};
    const profile = loaded?.profile;
    const fromDocuments = profile
      ? {
          full_name: profile.fullName,
          father_name: profile.fatherName,
          mother_name: profile.motherName,
          dob: profile.dateOfBirth,
          gender: profile.gender,
          category: profile.category,
          address: profile.permanentAddress?.line1,
          city: profile.permanentAddress?.city,
          district: profile.permanentAddress?.district,
          state: profile.permanentAddress?.state || profile.domicileState,
          pincode: profile.permanentAddress?.pincode,
          mobile: profile.mobile,
          email: profile.email,
        }
      : {};
    details = { ...Object.fromEntries(Object.entries(fromDocuments).filter(([, v]) => v)), ...typed };
  } catch {
    // Nothing on file yet, or the service is down. Either way the form works
    // and what is typed will be saved when it can be.
    details = {};
  }
  draw();

  $("[data-next]").addEventListener("click", () => void saveAndAdvance(1));
  $("[data-back]").addEventListener("click", () => void saveAndAdvance(-1));
  $("[data-form]").addEventListener("keydown", (event) => {
    if (event.key === "Enter" && event.target.tagName === "INPUT") {
      event.preventDefault();
      void saveAndAdvance(1);
    }
  });
}

void main();
