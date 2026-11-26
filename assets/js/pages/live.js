/* ============================================================================
   Live Working.

   Three things happen here and nothing else: the portal is shown, the person
   works it, and NiyuktiAI fills the forms it recognises. Every control that
   would move an application forward — submit, pay — belongs to the person,
   and the runner asks before any of them.
   ========================================================================== */

import { runner } from "../core/api.js";
import { createSession, recallSession, isOver } from "../live/session.js";
import { mountPortal } from "../live/portal.js";
import { loadProfile } from "../data/profile.js";
import { applicantFor } from "../data/applicant.js";
import { jobById } from "../data/jobs.js";
import { escapeHtml, formatDate, icon, toast } from "../core/ui.js";
import { startApplication, updateApplication } from "../data/applications.js";

const $ = (selector) => document.querySelector(selector);

const STATUS_TEXT = {
  idle: "idle",
  connecting: "connecting",
  starting: "starting",
  running: "working",
  paused: "paused",
  "waiting-for-you": "waiting for you",
  finished: "finished",
  stopped: "stopped",
  failed: "failed",
};

let portal = null;
let session = null;
let applicationId = null;

/* --- Drawing the run ------------------------------------------------------ */

function drawSteps(steps) {
  const host = $("[data-steps]");
  if (steps.length === 0) {
    host.innerHTML = '<li class="text-muted-fg">Starting…</li>';
    return;
  }
  const MARK = {
    running: ["spinner", "step-running"],
    done: ["check", "step-done"],
    waiting: ["triangle-alert", "step-waiting"],
    failed: ["circle-alert", "step-failed"],
    skipped: ["chevron-right", "step-skipped"],
  };
  host.innerHTML = steps
    .map((step) => {
      const [name, tone] = MARK[step.status] ?? MARK.done;
      return `
        <li class="step ${tone}">
          <span class="step-mark">${icon(name)}</span>
          <div style="min-width: 0">
            <p class="step-title">${escapeHtml(step.title)}</p>
            ${step.detail ? `<p class="step-detail">${escapeHtml(step.detail)}</p>` : ""}
          </div>
        </li>`;
    })
    .join("");
}

function drawLog(lines) {
  const host = $("[data-log]");
  if (lines.length === 0) {
    host.innerHTML = '<li class="text-muted-fg">Nothing yet.</li>';
    return;
  }
  host.innerHTML = [...lines]
    .reverse()
    .map(
      (line) => `
      <li class="log-line log-${line.level}">
        <span class="log-time">${new Date(line.at).toLocaleTimeString("en-IN", {
          hour: "2-digit",
          minute: "2-digit",
          second: "2-digit",
        })}</span>
        <span>${escapeHtml(line.message)}</span>
      </li>`,
    )
    .join("");
}

function drawFilled(fills) {
  const card = $("[data-filled-card]");
  if (!fills || fills.fields.length === 0) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  $("[data-filled-title]").textContent = fills.formTitle
    ? `What NiyuktiAI filled in — ${fills.formTitle}`
    : "What NiyuktiAI filled in";

  const TONE = {
    filled: ["check", "fill-ok"],
    attached: ["upload", "fill-ok"],
    skipped: ["circle-alert", "fill-skip"],
    failed: ["triangle-alert", "fill-bad"],
  };
  $("[data-filled]").innerHTML = fills.fields
    .map((field) => {
      const [name, tone] = TONE[field.status] ?? TONE.filled;
      return `
        <li class="filled-row ${tone}">
          <span class="filled-mark">${icon(name)}</span>
          <div style="min-width: 0; flex: 1 1 auto">
            <p class="filled-label">${escapeHtml(field.label)}</p>
            <p class="filled-value">${
              field.value ? escapeHtml(field.value) : '<span class="text-muted-fg">left blank</span>'
            }</p>
            ${field.detail ? `<p class="filled-detail">${escapeHtml(field.detail)}</p>` : ""}
          </div>
          <span class="filled-source">${escapeHtml(field.source)}</span>
        </li>`;
    })
    .join("");
}

function drawLearned(items, jobTitle) {
  const card = $("[data-learned-card]");
  if (!items.length) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  $("[data-learned]").innerHTML = items
    .map(
      (item) => `
      <li>
        <p class="filled-label">${escapeHtml(item.label)}</p>
        <p class="filled-value">${escapeHtml(item.value)}</p>
        <p class="filled-detail">${escapeHtml(
          item.job || jobTitle ? `Saved from ${item.job ?? jobTitle}` : "Saved while applying",
        )}</p>
      </li>`,
    )
    .join("");
}

function drawDownloads(files) {
  const card = $("[data-downloads-card]");
  if (!files.length) {
    card.hidden = true;
    return;
  }
  card.hidden = false;
  $("[data-downloads]").innerHTML = files
    .map(
      (file) => `
      <li>
        <span class="truncate">${escapeHtml(file.name)}</span>
        <a href="${encodeURI(file.url)}" target="_blank" rel="noreferrer">Open</a>
      </li>`,
    )
    .join("");
}

/* --- Questions ------------------------------------------------------------ */

let questionModal = null;
/** The popup on screen, so a way out of it can answer the right question. */
let openQuestion = null;

/**
 * Closing a popup without answering it.
 *
 * Every popup needs a way out. Without one the person was held: the modal
 * covers the whole tab, so Stop, Pause and the mode toggle were all
 * unreachable behind a question they might not be able to answer, and there
 * was no close button and no Escape. The runner already treats a null answer
 * as "leave this one" — the field stays empty, the payment is not made, the
 * run carries on. Hooked to the modal's own hide, so every route out of it —
 * the button, the header's close, Escape — settles the question.
 */
function abandonQuestion() {
  if (!openQuestion) return;
  session.answer(openQuestion.id, null);
  openQuestion = null;
}

function askQuestion(question, answer) {
  const body = $("[data-question-body]");
  const actions = $("[data-question-actions]");
  $("#question-title").textContent = question.title;
  openQuestion = question;

  const finish = (value) => {
    answer(question.id, value);
    openQuestion = null;
    questionModal.hide();
  };

  // Kinds that carry their own "no" get it below; the rest are given one here.
  const leaveIt = (label) =>
    `<button class="btn btn-outline" type="button" data-leave>${escapeHtml(label)}</button>`;

  if (question.kind === "human-action") {
    body.innerHTML = `
      <p>${escapeHtml(question.instruction)}</p>
      ${question.amount ? `<p class="amount">${escapeHtml(question.amount)}</p>` : ""}
      ${question.imageBase64 ? `<img class="question-image" alt="" src="data:image/png;base64,${question.imageBase64}" />` : ""}`;
    actions.innerHTML = `${leaveIt("Not now")}<button class="btn btn-primary" type="button" data-done>${escapeHtml(
      question.doneLabel ?? "Done",
    )}</button>`;
    actions.querySelector("[data-done]").addEventListener("click", () => finish("done"));
    questionModal.show();
    return;
  }

  if (question.kind === "captcha" || question.kind === "text") {
    const secret = question.kind === "captcha" || question.secret;
    body.innerHTML = `
      <p>${escapeHtml(question.prompt)}</p>
      ${question.imageBase64 ? `<img class="question-image" alt="The portal's captcha" src="data:image/png;base64,${question.imageBase64}" />` : ""}
      <label class="form-label" for="q-input">${escapeHtml(question.fieldLabel ?? "Your answer")}</label>
      <input class="form-control" id="q-input" type="${question.inputType ?? "text"}"
             autocomplete="off" placeholder="${escapeHtml(question.placeholder ?? "")}"
             value="${escapeHtml(question.suggestion ?? "")}" />
      ${secret ? '<p class="form-hint">Typed straight into the portal. It is never stored and never written to the log.</p>' : ""}`;
    actions.innerHTML = `${leaveIt("Leave it blank")}<button class="btn btn-primary" type="button" data-send>Send</button>`;
    const input = body.querySelector("#q-input");
    const send = () => finish(input.value);
    actions.querySelector("[data-send]").addEventListener("click", send);
    input.addEventListener("keydown", (event) => event.key === "Enter" && send());
    questionModal.show();
    setTimeout(() => input.focus(), 200);
    return;
  }

  if (question.kind === "choice") {
    body.innerHTML = `
      <p>${escapeHtml(question.prompt)}</p>
      <div class="stack" style="gap: 0.5rem">
        ${question.options
          .map(
            (option, index) => `
          <label class="filter-option">
            <input type="radio" name="q-choice" value="${escapeHtml(option.value)}" ${
              option.value === question.suggestion || (index === 0 && !question.suggestion) ? "checked" : ""
            } />
            <span>${escapeHtml(option.label)}</span>
          </label>`,
          )
          .join("")}
      </div>`;
    actions.innerHTML = `${leaveIt("Not now")}<button class="btn btn-primary" type="button" data-send>Continue</button>`;
    actions.querySelector("[data-send]").addEventListener("click", () =>
      finish(body.querySelector("input[name='q-choice']:checked")?.value ?? null),
    );
    questionModal.show();
    return;
  }

  if (question.kind === "confirm") {
    body.innerHTML = `<p>${escapeHtml(question.prompt)}</p>`;
    actions.innerHTML = `
      <button class="btn btn-outline" type="button" data-no>${escapeHtml(question.cancelLabel)}</button>
      <button class="btn btn-primary" type="button" data-yes>${escapeHtml(question.confirmLabel)}</button>`;
    actions.querySelector("[data-no]").addEventListener("click", () => finish(null));
    actions.querySelector("[data-yes]").addEventListener("click", () => finish("yes"));
    questionModal.show();
    return;
  }

  if (question.kind === "approve-fill") {
    body.innerHTML = `
      <p>${escapeHtml(question.prompt)}</p>
      <ul class="filled-list">
        ${question.proposals
          .map(
            (proposal) => `
          <li class="filled-row fill-ok">
            <div style="min-width: 0; flex: 1 1 auto">
              <p class="filled-label">${escapeHtml(proposal.label)}</p>
              <p class="filled-value">${escapeHtml(proposal.fileName ?? proposal.value)}</p>
            </div>
            <span class="filled-source">${escapeHtml(proposal.source)}</span>
          </li>`,
          )
          .join("")}
      </ul>`;
    actions.innerHTML = `
      <button class="btn btn-outline" type="button" data-no>Not now</button>
      <button class="btn btn-primary" type="button" data-yes>Fill these in</button>`;
    actions.querySelector("[data-no]").addEventListener("click", () => finish(null));
    actions.querySelector("[data-yes]").addEventListener("click", () => finish(question.proposals));
    questionModal.show();
  }
}

/* --- The whole page reacting to state ------------------------------------- */

function onState(state) {
  const running = state.status !== "idle";
  $("[data-start-panel]").hidden = running;
  $("[data-run]").hidden = !running;
  if (!running) return;

  const over = isOver(state.status);
  $("[data-run-status-text]").textContent = STATUS_TEXT[state.status] ?? state.status;
  $("[data-run-status]").className = `badge badge-${
    over ? (state.status === "finished" ? "success" : "neutral") : "success"
  }`;
  $("[data-pause]").hidden = over || state.status === "waiting-for-you";
  $("[data-pause]").innerHTML = state.paused
    ? `${icon("play")} Resume work`
    : `${icon("pause")} Pause work`;
  $("[data-stop-open]").hidden = over;
  $("[data-new-session]").hidden = !over;

  const reason = $("[data-run-reason]");
  reason.hidden = !(state.reason && over);
  reason.textContent = state.reason ?? "";

  portal?.setInteractive(!over);
  portal?.setOver(over);

  drawSteps(state.steps);
  drawLog(state.log);
  drawFilled(state.fills);
  drawLearned(state.learned, recallSession()?.jobTitle);
  drawDownloads(state.downloads);

  // Nothing to drive once the run is over: the buttons would send messages
  // down a socket that has closed and say nothing back.
  $("[data-fill-now]").disabled = over;
  for (const button of document.querySelectorAll("[data-mode]")) {
    button.disabled = over;
    button.setAttribute("aria-pressed", String(button.dataset.mode === state.mode));
  }
  $("[data-mode-hint]").textContent =
    state.mode === "assist"
      ? "You register and log in yourself. Once you are past the login, every form is filled as it opens — or whenever you press the button."
      : "Autopilot: NiyuktiAI moves through the portal on its own and asks you before anything is pressed.";

  if (state.question) {
    askQuestion(state.question, session.answer);
  } else if (openQuestion) {
    // The runner settled it itself — a login it noticed completing on the
    // portal, or a stop. The popup was left standing over the page.
    openQuestion = null;
    questionModal.hide();
  }

  // The application record follows the run, so My Applications is not a
  // separate story from what actually happened here.
  if (applicationId) {
    const percent = over ? (state.status === "finished" ? 100 : 60) : Math.min(90, 20 + state.steps.length * 10);
    updateApplication(applicationId, {
      status: over ? (state.status === "finished" ? "submitted" : "action-required") : "in-progress",
      progressPercent: percent,
      sessionId: state.sessionId,
    });
  }
}

/* --- Starting ------------------------------------------------------------- */

async function startRun(portalRef, job) {
  const error = $("[data-start-error]");
  error.hidden = true;
  try {
    const { profile } = await loadProfile();
    const { person, applicant, documents } = await applicantFor(undefined, profile);
    await session.start({
      portal: portalRef,
      person,
      applicant,
      documents,
      job: job ?? null,
      mode: "assist",
    });
    if (job) {
      $("[data-run-title]").textContent = job.title;
      $("[data-run-sub]").textContent = `${job.organization} — applying as ${person.fullName}`;
    } else {
      $("[data-run-title]").textContent = "Practice run";
      $("[data-run-sub]").textContent = `The runner's own practice portal — as ${person.fullName}`;
    }
  } catch (failure) {
    /*
     * Back to idle first. `start` publishes "connecting" before it asks the
     * runner, which hides the start panel — and this error line lives inside
     * it, so a failed start used to leave an empty run section and a message
     * nobody could see.
     */
    session.reset();
    error.hidden = false;
    // 502 is nginx's word for "the runner is not running", which is the
    // likeliest reason of all and not something to show a person untranslated.
    error.textContent =
      !failure.status || failure.status >= 502
        ? "NiyuktiAI could not reach the portal runner on this computer. Start it and try again — the portal opens here, not on a server."
        : failure.message || "The runner could not start this session.";
  }
}

/**
 * Pick a run back up — from this tab's memory, or from "Previous runs".
 *
 * The heading comes from what the runner says about the session rather than
 * from what this tab happened to remember, so a run watched from a fresh tab
 * is named as well as one started here.
 */
async function pickUp(sessionId) {
  const info = await session.resume(sessionId);
  $("[data-run-title]").textContent = info.job?.title ?? info.portalName;
  $("[data-run-sub]").textContent = info.job
    ? `${info.job.organization} — applying as ${info.personName}`
    : `${info.portalName} — as ${info.personName}`;
  return info;
}

/* --- History -------------------------------------------------------------- */

async function drawHistory(currentId) {
  try {
    const entries = await runner.history();
    const past = (entries ?? []).filter((entry) => entry.id !== currentId).slice(0, 6);
    if (past.length === 0) return;
    $("[data-history-card]").hidden = false;
    $("[data-history]").innerHTML = past
      .map(
        (entry) => `
        <li>
          <div style="min-width: 0; flex: 1 1 auto">
            <p class="filled-label">${escapeHtml(entry.job?.title ?? entry.portal.name)}</p>
            <p class="filled-detail">${escapeHtml(
              `${STATUS_TEXT[entry.status] ?? entry.status} · ${formatDate(entry.startedAt)} · ${entry.person.name}`,
            )}</p>
          </div>
          ${
            entry.live
              ? `<button class="btn btn-outline btn-sm" type="button" data-watch="${escapeHtml(entry.id)}">Watch</button>`
              : ""
          }
        </li>`,
      )
      .join("");
  } catch {
    /* the runner being down is already said in the banner */
  }
}

/* --- Wiring --------------------------------------------------------------- */

async function checkRunner() {
  const banner = $("[data-runner-banner]");
  try {
    await runner.history();
  } catch {
    banner.hidden = false;
    banner.textContent =
      "The local runner is not answering. Start it (npm start in the runner folder) — the portal opens on this computer, not on a server.";
  }
}

async function main() {
  // The backdrop stays static — a stray click on a form must not dismiss a
  // question — but Escape and the header's close are deliberate acts and are
  // allowed, because a popup with no way out of it is a trap.
  questionModal = new bootstrap.Modal($("#question"), { backdrop: "static", keyboard: true });
  $("#question").addEventListener("hide.bs.modal", abandonQuestion);
  $("[data-question-actions]").addEventListener("click", (event) => {
    if (event.target.closest("[data-leave]")) questionModal.hide();
  });

  session = createSession({
    onState,
    onFrame: (frame) => portal?.draw(frame),
  });

  portal = mountPortal($(".portal-card"), {
    onPointer: (message) => session.pointer(message),
    onKey: (action, key) => session.key(action, key),
    onText: (text) => session.text(text),
  });

  $("[data-fill-now]").addEventListener("click", () => {
    session.fillNow();
    toast("Reading the form…");
  });
  for (const button of document.querySelectorAll("[data-mode]")) {
    button.addEventListener("click", () => session.setMode(button.dataset.mode));
  }
  $("[data-widen]").addEventListener("click", () => {
    const wide = $("[data-live-grid]").classList.toggle("is-wide");
    $("[data-widen] span").textContent = wide ? "Show the steps" : "Widen the portal";
  });
  $("[data-pause]").addEventListener("click", () => {
    if (session.state.paused) session.resumeWork();
    else session.pause();
  });
  $("[data-stop-confirm]").addEventListener("click", () => session.stop());
  $("[data-new-session]").addEventListener("click", () => {
    session.reset();
    location.href = "live.html";
  });
  $("[data-practice]").addEventListener("click", () => void startRun("demo", null));
  $("[data-history]").addEventListener("click", (event) => {
    const button = event.target.closest("[data-watch]");
    if (button) void pickUp(button.dataset.watch);
  });

  void checkRunner();

  // Three ways to arrive here: a job to apply for, a session already running,
  // or nothing at all.
  const jobId = new URLSearchParams(location.search).get("job");
  const remembered = recallSession();

  if (jobId) {
    const job = await jobById(jobId);
    if (job) {
      const application = startApplication(job);
      applicationId = application.id;
      await startRun(
        { key: job.id, name: job.organization, startUrl: job.officialPortalUrl },
        { id: job.id, title: job.title, organization: job.organization, applicationId: application.id },
      );
    }
  } else if (remembered) {
    try {
      await pickUp(remembered.id);
    } catch {
      session.reset();
    }
  }

  void drawHistory(session.state.sessionId);
}

void main();
