/* ============================================================================
   My Documents — the vault, as the person sees it.

   Two halves: the files themselves, and everything those files say. The
   second half is what an application is filled from, which is why it is
   editable here: a value the reader got wrong is corrected once, in the one
   place, and every future form gets the corrected one.
   ========================================================================== */

import { vault, SELF_ID, upload } from "../core/api.js";
import { escapeHtml, formatDate, icon, toast } from "../core/ui.js";

const $ = (selector) => document.querySelector(selector);

const STATUS = {
  verified: ["Verified", "badge-success", "check"],
  "needs-review": ["Needs review", "badge-warning", "triangle-alert"],
  expired: ["Expired", "badge-danger", "circle-alert"],
  missing: ["Missing", "badge-neutral", "circle-alert"],
};

let file = null;

/* --- The documents -------------------------------------------------------- */

function documentCard(record) {
  const [label, tone, mark] = STATUS[record.status] ?? STATUS["needs-review"];
  const fields = (record.extractedFields ?? []).length;
  const accepted = (record.extractedFields ?? []).filter((f) => f.status === "accepted").length;

  return `
    <article class="doc-card">
      <div class="doc-thumb">
        <img src="${vault.thumbnailUrl(record.id)}" alt="" loading="lazy"
             onerror="this.replaceWith(Object.assign(document.createElement('span'),{className:'doc-thumb-fallback',textContent:'PDF'}))" />
      </div>
      <div style="min-width: 0; flex: 1 1 auto">
        <div class="row-center" style="justify-content: space-between; gap: 0.5rem">
          <p class="doc-name truncate">${escapeHtml(record.name)}</p>
          <span class="badge ${tone}">${icon(mark)}${label}</span>
        </div>
        <p class="text-muted-fg truncate" style="font-size: var(--text-sm); margin: 0.125rem 0 0">
          ${escapeHtml(record.fileName ?? "")} · ${escapeHtml(formatDate(record.uploadedAt))}
        </p>
        <p class="text-muted-fg" style="font-size: var(--text-xs); margin: 0.375rem 0 0">
          ${accepted} of ${fields} value${fields === 1 ? "" : "s"} confirmed
        </p>
        <div class="row-center" style="gap: 0.5rem; margin-top: 0.75rem">
          <a class="btn btn-outline btn-sm" href="${vault.fileUrl(record.id)}" target="_blank" rel="noreferrer">
            ${icon("external-link")}Open
          </a>
          <button class="btn btn-ghost btn-sm" type="button" data-remove="${escapeHtml(record.id)}">
            ${icon("trash")}Remove
          </button>
        </div>
      </div>
    </article>`;
}

/* --- What the documents say ----------------------------------------------- */

function summaryGroup(group) {
  const rows = group.rows ?? [];
  if (rows.length === 0) return "";
  return `
    <section class="summary-group">
      <h3>${escapeHtml(group.title)}</h3>
      <dl>
        ${rows
          .map(
            (row) => `
          <div class="summary-row" data-key="${escapeHtml(row.key)}">
            <dt>${escapeHtml(row.label)}</dt>
            <dd>
              <span class="summary-value" data-value>${escapeHtml(row.value || "—")}</span>
              <span class="summary-source">${escapeHtml(row.source ?? "")}</span>
              <span class="summary-actions">
                <button class="btn btn-ghost btn-icon btn-sm" type="button" data-edit
                        aria-label="Edit ${escapeHtml(row.label)}">${icon("square-pen")}</button>
                <button class="btn btn-ghost btn-icon btn-sm" type="button" data-delete
                        aria-label="Remove ${escapeHtml(row.label)}">${icon("trash")}</button>
              </span>
            </dd>
          </div>`,
          )
          .join("")}
      </dl>
    </section>`;
}

/* --- Loading -------------------------------------------------------------- */

async function load() {
  const [documents, summary] = await Promise.all([
    vault.documents().catch(() => []),
    vault.summary().catch(() => null),
  ]);
  const records = Array.isArray(documents) ? documents : (documents?.documents ?? []);

  const verified = records.filter((r) => r.status === "verified").length;
  const review = records.filter((r) => r.status === "needs-review").length;
  $('[data-stat="verified"]').textContent = String(verified);
  $('[data-stat="review"]').textContent = String(review);
  $('[data-stat="fields"]').textContent = String(summary?.fieldCount ?? 0);

  $("[data-doc-count]").textContent = `${records.length} file${records.length === 1 ? "" : "s"}`;
  $("[data-documents]").innerHTML = records.length
    ? records.map(documentCard).join("")
    : `<div class="empty-state">
         <span class="empty-state-icon">${icon("folder-open")}</span>
         <h3>Nothing uploaded yet</h3>
         <p>Start with your Class 10 marksheet — almost every application asks for what it carries.</p>
       </div>`;

  const groups = (summary?.groups ?? []).map(summaryGroup).filter(Boolean).join("");
  $("[data-summary]").innerHTML =
    groups ||
    `<div class="empty-state">
       <span class="empty-state-icon">${icon("file-text")}</span>
       <h3>Nothing on file yet</h3>
       <p>Values appear here as documents are read.</p>
     </div>`;
}

/* --- Editing a value ------------------------------------------------------ */

async function wireSummary() {
  $("[data-summary]").addEventListener("click", async (event) => {
    const row = event.target.closest("[data-key]");
    if (!row) return;
    const key = row.dataset.key;
    const slot = row.querySelector("[data-value]");

    if (event.target.closest("[data-edit]")) {
      const current = slot.textContent === "—" ? "" : slot.textContent;
      const next = prompt(`${row.querySelector("dt").textContent}:`, current);
      if (next === null || next === current) return;
      try {
        await vault.saveDetails(SELF_ID, { [key]: next });
        slot.textContent = next || "—";
        toast("Saved. Every future form uses this.", "success");
      } catch (error) {
        toast(error.message || "That could not be saved.", "danger");
      }
      return;
    }

    if (event.target.closest("[data-delete]")) {
      if (!confirm(`Remove "${row.querySelector("dt").textContent}" from your details?`)) return;
      try {
        await vault.removeDetail(SELF_ID, key);
        row.remove();
        toast("Removed.", "success");
      } catch (error) {
        toast(error.message || "That could not be removed.", "danger");
      }
    }
  });

  $("[data-documents]").addEventListener("click", async (event) => {
    const button = event.target.closest("[data-remove]");
    if (!button) return;
    if (!confirm("Remove this document and everything read from it?")) return;
    try {
      await vault.removeDocument(button.dataset.remove);
      toast("Document removed.", "success");
      await load();
    } catch (error) {
      toast(error.message || "That could not be removed.", "danger");
    }
  });
}

/* --- What the reader got off the file ------------------------------------- */

/** The upload's own reply, rendered where the person is already looking.
 *
 * The values land in "What your documents say" either way, but that is below
 * the fold and behind a dialog — so an upload that had just read nine fields
 * looked exactly like an upload that had read none. */
function readPanel(record) {
  const [statusLabel, tone, mark] = STATUS[record.status] ?? STATUS["needs-review"];
  const fields = (record.extractedFields ?? []).filter((f) => f.value !== null && f.value !== "");
  const pending = fields.filter((f) => f.status === "needs_confirmation");
  const problems = (record.issues ?? []).filter((issue) => issue.severity === "error");

  const rows = fields
    .map(
      (field) => `
        <div class="upload-read-row${field.status === "needs_confirmation" ? " is-pending" : ""}">
          <dt>${escapeHtml(field.label || field.key)}</dt>
          <dd>${escapeHtml(String(field.value))}</dd>
        </div>`,
    )
    .join("");

  return `
    <div class="upload-read">
      <div class="row-center" style="justify-content: space-between; gap: 0.5rem">
        <p class="upload-read-title">${escapeHtml(record.name)}</p>
        <span class="badge ${tone}">${icon(mark)}${statusLabel}</span>
      </div>
      <p class="text-muted-fg" style="font-size: var(--text-sm); margin: 0.25rem 0 0.75rem">
        ${fields.length} value${fields.length === 1 ? "" : "s"} read from
        ${escapeHtml(record.fileName ?? "the file")}${
          pending.length ? ` · ${pending.length} still to check` : ""
        }
      </p>
      ${
        fields.length
          ? `<dl class="upload-read-list">${rows}</dl>`
          : `<p class="text-muted-fg" style="margin: 0">
               Nothing could be read off this file. A sharper scan at 300 DPI usually fixes it.
             </p>`
      }
      ${problems
        .map(
          (issue) => `<p class="text-danger-fg" style="font-size: var(--text-sm); margin: 0.75rem 0 0">
            ${icon("triangle-alert")} ${escapeHtml(issue.title)}
          </p>`,
        )
        .join("")}
    </div>`;
}

/* --- Uploading ------------------------------------------------------------ */

async function wireUpload() {
  const select = $("[data-upload-type]");
  try {
    for (const type of await vault.documentTypes()) {
      const option = document.createElement("option");
      option.value = type.value;
      option.textContent = type.label;
      select.append(option);
    }
  } catch {
    /* the list is a convenience; the reader works it out anyway */
  }

  const input = $("[data-file]");
  const drop = $("[data-drop]");
  const label = $("[data-drop-label]");
  const ask = $("[data-upload-ask]");
  const go = $("[data-upload-go]");
  const cancel = $("[data-upload-cancel]");
  const bar = $("[data-upload-progress]");
  const fill = bar.querySelector(".progress-bar");
  const stage = $("[data-upload-stage]");
  const read = $("[data-upload-read]");
  const error = $("[data-upload-error]");
  const dialog = $("#upload");

  const choose = (chosen) => {
    file = chosen ?? null;
    label.textContent = file ? file.name : "Choose a file, or drop one here";
    go.disabled = !file;
  };

  /** Back to asking. Runs when the dialog closes, so the next upload never
      opens onto the last one's answer. */
  const reset = () => {
    ask.hidden = false;
    bar.hidden = true;
    bar.classList.remove("is-reading");
    fill.style.width = "0%";
    stage.hidden = true;
    read.hidden = true;
    read.innerHTML = "";
    error.hidden = true;
    error.textContent = "";
    cancel.textContent = "Cancel";
    go.hidden = false;
    go.innerHTML = `${icon("upload")}Upload and read it`;
    input.value = "";
    choose(null);
  };

  dialog.addEventListener("hidden.bs.modal", reset);

  input.addEventListener("change", () => choose(input.files?.[0]));

  for (const name of ["dragenter", "dragover"]) {
    drop.addEventListener(name, (event) => {
      event.preventDefault();
      drop.classList.add("is-over");
    });
  }
  for (const name of ["dragleave", "drop"]) {
    drop.addEventListener(name, (event) => {
      event.preventDefault();
      drop.classList.remove("is-over");
    });
  }
  drop.addEventListener("drop", (event) => choose(event.dataTransfer?.files?.[0]));

  go.addEventListener("click", async () => {
    if (!file) return;
    error.hidden = true;
    read.hidden = true;
    go.disabled = true;
    go.innerHTML = `${icon("upload")}Sending…`;
    bar.hidden = false;
    bar.classList.remove("is-reading");
    fill.style.width = "0%";

    try {
      const record = await upload(
        SELF_ID,
        file,
        select.value || null,
        (fraction) => {
          fill.style.width = `${Math.round(fraction * 100)}%`;
        },
        () => {
          // The bytes are in; everything from here is the OCR. The bar stops
          // pretending to measure something and says what is happening.
          //
          // The inline width has to go, not just be overridden: it is what the
          // progress callback above has been setting, and an inline style beats
          // any class rule. Clearing it is what lets `.is-reading` size the bar
          // from the stylesheet instead of needing !important to win.
          ask.hidden = true;
          fill.style.width = "";
          bar.classList.add("is-reading");
          stage.hidden = false;
          stage.innerHTML = `${icon("spinner")}Reading the document — a photographed page can take a minute or two.`;
          go.innerHTML = `${icon("spinner")}Reading…`;
        },
      );

      const count = (record.extractedFields ?? []).filter((f) => f.value !== null && f.value !== "").length;
      toast(`${record.name} read — ${count} value${count === 1 ? "" : "s"} on file.`, "success");
      // Closing the dialog mid-read does not cancel the read, and the answer
      // still arrives here. Painting it into a dialog the person has already
      // walked away from only means the NEXT upload opens onto the last one's
      // result — the toast and the refreshed list carry it instead.
      if (dialog.classList.contains("show")) {
        bar.hidden = true;
        bar.classList.remove("is-reading");
        stage.hidden = true;
        read.hidden = false;
        read.innerHTML = readPanel(record);
        go.hidden = true;
        cancel.textContent = "Done";
      }
      await load();
    } catch (failure) {
      // A gateway timeout means nginx gave up waiting, not that the reader
      // did: the service finishes and files the document anyway. Saying "the
      // upload did not go through" there sends people to upload it twice.
      const said =
        failure.status === 502 || failure.status === 504
          ? "This is taking longer than the page can wait. The reading is still running — the document will appear in the list on its own."
          : failure.message || "The upload did not go through.";
      if (dialog.classList.contains("show")) {
        ask.hidden = false;
        bar.hidden = true;
        bar.classList.remove("is-reading");
        stage.hidden = true;
        error.hidden = false;
        error.textContent = said;
        go.disabled = false;
        go.innerHTML = `${icon("upload")}Upload and read it`;
      } else {
        toast(said, "danger");
      }
      // Whatever went wrong at the page's end, the vault is the truth.
      await load();
    }
  });
}

async function main() {
  void wireSummary();
  void wireUpload();
  try {
    await load();
  } catch (error) {
    $("[data-documents]").innerHTML = `<p class="text-danger-fg">${escapeHtml(
      error.message || "Your vault could not be read.",
    )}</p>`;
  }
}

void main();
