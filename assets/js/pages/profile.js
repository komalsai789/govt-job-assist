/* ============================================================================
   Profile — the person as their own documents describe them.

   Every value shows where it came from. A blank is shown as a blank with the
   document that would fill it named, rather than quietly left out: the point
   of this page is to see what an application would be filled with.
   ========================================================================== */

import { loadProfile } from "../data/profile.js";
import { vault, SELF_ID } from "../core/api.js";
import { escapeHtml, formatDate, icon, toast } from "../core/ui.js";
import { calculateAge } from "../data/eligibility.js";

const $ = (selector) => document.querySelector(selector);

function row(label, value, key, hint = "") {
  const filled = value !== null && value !== undefined && String(value).trim() !== "";
  return `
    <div class="detail-row profile-row" data-key="${escapeHtml(key ?? "")}">
      <dt>${escapeHtml(label)}</dt>
      <dd>
        <span data-value class="${filled ? "" : "text-muted-fg"}">${
          filled ? escapeHtml(String(value)) : "Not on file yet"
        }</span>
        ${hint ? `<span class="detail-hint">${escapeHtml(hint)}</span>` : ""}
        ${
          key
            ? `<button class="btn btn-ghost btn-icon btn-sm profile-edit" type="button" data-edit
                 aria-label="Edit ${escapeHtml(label)}">${icon("square-pen")}</button>`
            : ""
        }
      </dd>
    </div>`;
}

async function main() {
  let profile;
  let summary;
  try {
    ({ profile, summary } = await loadProfile());
  } catch (error) {
    $("[data-personal]").innerHTML = `<p class="text-danger-fg">${escapeHtml(
      error.message || "Your details could not be read.",
    )}</p>`;
    return;
  }

  $("[data-profile-name]").textContent = profile.fullName || "Your profile";
  $("[data-profile-initial]").textContent = (profile.fullName || "?").trim().charAt(0).toUpperCase();
  const bits = [];
  if (profile.dateOfBirth) bits.push(`${calculateAge(profile.dateOfBirth)} years old`);
  if (profile.category && profile.category !== "General") bits.push(profile.category);
  if (profile.permanentAddress?.district) bits.push(profile.permanentAddress.district);
  $("[data-profile-sub]").textContent = bits.join(" · ") || "Upload a document to fill this in";

  const percent = Math.round(summary?.completeness ?? 0);
  $("[data-complete]").textContent = `${percent}%`;
  $("[data-complete-bar]").style.width = `${percent}%`;

  $("[data-personal]").innerHTML = [
    row("Full name", profile.fullName, null),
    row("Father's name", profile.fatherName, "father_name"),
    row("Mother's name", profile.motherName, "mother_name"),
    row(
      "Date of birth",
      profile.dateOfBirth ? formatDate(profile.dateOfBirth) : "",
      "dob",
      // "years old today" reads as a birthday greeting on the 364 days it is not.
      profile.dateOfBirth ? `${calculateAge(profile.dateOfBirth)} years old` : "",
    ),
    row("Gender", profile.gender, "gender"),
    row(
      "Category",
      profile.category,
      "category",
      profile.hasCategoryCertificate
        ? "Certificate on record — relaxations count."
        : "Upload the certificate to claim relaxations.",
    ),
    row("Mobile", profile.mobile, "mobile"),
    row("Email", profile.email, "email"),
  ].join("");

  const address = profile.permanentAddress ?? {};
  $("[data-address]").innerHTML = [
    row("Address", address.line1, "address"),
    row("City / village", address.city, "city"),
    row("District", address.district, "district"),
    row("State", address.state || profile.domicileState, "state"),
    row("PIN code", address.pincode, "pincode"),
  ].join("");

  const education = profile.education ?? [];
  $("[data-education]").innerHTML = education.length
    ? education
        .map(
          (record) => `
        <article class="education-card">
          <div class="row-center" style="justify-content: space-between; gap: 0.5rem">
            <p class="doc-name">${escapeHtml(record.qualification)}</p>
            <span class="badge badge-brand">${escapeHtml(record.level)}</span>
          </div>
          <dl class="detail-rows">
            ${record.board ? row("Board / university", record.board, null) : ""}
            ${record.institution ? row("Institution", record.institution, null) : ""}
            ${record.yearOfPassing ? row("Year of passing", record.yearOfPassing, null) : ""}
            ${
              record.percentage
                ? row("Marks", `${record.percentage}%`, null)
                : record.marks
                  ? row("Marks", record.totalMarks ? `${record.marks} of ${record.totalMarks}` : String(record.marks), null)
                  : ""
            }
          </dl>
        </article>`,
        )
        .join("")
    : `<div class="empty-state">
         <span class="empty-state-icon">${icon("graduation-cap")}</span>
         <h3>No qualification on file</h3>
         <p>Upload a marksheet and the record builds itself — that is what the education check reads.</p>
         <a class="btn btn-primary btn-sm" href="documents.html">Upload a marksheet</a>
       </div>`;

  // Editing writes to the vault, which is the one place every screen reads.
  for (const host of [$("[data-personal]"), $("[data-address]")]) {
    host.addEventListener("click", async (event) => {
      const button = event.target.closest("[data-edit]");
      if (!button) return;
      const field = button.closest("[data-key]");
      const key = field.dataset.key;
      const slot = field.querySelector("[data-value]");
      const current = slot.classList.contains("text-muted-fg") ? "" : slot.textContent;
      const next = prompt(`${field.querySelector("dt").textContent}:`, current);
      if (next === null || next === current) return;
      try {
        await vault.saveDetails(SELF_ID, { [key]: next });
        slot.textContent = next || "Not on file yet";
        slot.classList.toggle("text-muted-fg", !next);
        toast("Saved. Every future form uses this.", "success");
      } catch (error) {
        toast(error.message || "That could not be saved.", "danger");
      }
    });
  }
}

void main();
