/* ============================================================================
   The assistant.

   The answer streams: the service sends NDJSON, one {"delta": …} line per
   piece as Claude writes it, then {"done": true, "message": …}. Rendering it
   as it arrives is the difference between a page that looks stuck for eight
   seconds and one that is visibly thinking.

   The context object is what the model sees of the dashboard — which jobs
   this person matches, what the vault holds — so it can answer about *their*
   applications rather than in general.
   ========================================================================== */

import { api, accountHeaders } from "../core/api.js";
import { allJobs, isOpen } from "../data/jobs.js";
import { loadProfile } from "../data/profile.js";
import { evaluateEligibility, daysUntil } from "../data/eligibility.js";
import { readApplications } from "../data/applications.js";
import { escapeHtml, formatDate, icon, toast } from "../core/ui.js";

const $ = (selector) => document.querySelector(selector);

let sessionId = null;
let sending = false;

/** The first-run panel, kept aside before the first question wipes it, so New
    chat can put the page back the way it started without a reload. */
let emptyState = null;

/* --- What the model is told about this person ----------------------------- */

async function buildContext() {
  try {
    const [jobs, { profile, documents, summary }] = await Promise.all([allJobs(), loadProfile()]);
    const scored = jobs
      .filter(isOpen)
      .map((job) => ({ job, result: evaluateEligibility(job, profile, documents) }))
      .sort((a, b) => b.result.matchScore - a.result.matchScore);

    return {
      profile: {
        name: profile.fullName,
        dateOfBirth: profile.dateOfBirth,
        category: profile.category,
        district: profile.permanentAddress?.district,
        education: (profile.education ?? []).map((record) => ({
          level: record.level,
          board: record.board,
          year: record.yearOfPassing,
        })),
        completeness: summary?.completeness ?? null,
      },
      documents: documents.map((document) => ({
        name: document.name,
        type: document.documentType,
        status: document.status,
      })),
      topMatches: scored.slice(0, 8).map(({ job, result }) => ({
        title: job.title,
        organization: job.organization,
        match: result.matchScore,
        verdict: result.verdict,
        lastDate: job.lastDateKnown === false ? "see notification" : job.lastDate,
        daysLeft: job.lastDateKnown === false ? null : daysUntil(job.lastDate),
      })),
      closingSoon: scored
        .filter(({ job }) => job.lastDateKnown !== false && daysUntil(job.lastDate) <= 7)
        .slice(0, 8)
        .map(({ job, result }) => ({ title: job.title, daysLeft: daysUntil(job.lastDate), match: result.matchScore })),
      applications: readApplications().map((application) => ({
        job: application.jobTitle,
        status: application.status,
        progress: application.progressPercent,
      })),
      openJobCount: scored.length,
    };
  } catch {
    // The assistant is still useful without the dashboard in front of it.
    return null;
  }
}

/* --- Rendering an answer -------------------------------------------------- */

const BULLET = /^\s*[-*•]\s+/;
const NUMBERED = /^\s*\d+[.)]\s+/;
const HEADING = /^#{1,6}\s+/;

/** Bold, italic and code inside one line. Bold runs first and swallows its own
    pair of asterisks, so whatever single ones are left really are italics —
    Claude writes plenty of both, and unrendered ones are a wall of `*`. */
function inline(text) {
  return text
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/\*([^*\n]+)\*/g, "<em>$1</em>");
}

/** One blank-line-separated block: a heading, prose, or a list — including a
    list that starts partway through the block, which is how an answer usually
    arrives: a line introducing the points, then the points. */
function renderBlock(block) {
  const out = [];
  let list = null;
  let prose = [];

  const flushProse = () => {
    if (prose.length) out.push(`<p>${prose.join("<br />")}</p>`);
    prose = [];
  };
  const flushList = () => {
    if (list) {
      out.push(`<${list.tag}>${list.items.map((item) => `<li>${item}</li>`).join("")}</${list.tag}>`);
    }
    list = null;
  };

  for (const line of block.split("\n")) {
    const bulleted = BULLET.test(line);
    const numbered = !bulleted && NUMBERED.test(line);

    if (bulleted || numbered) {
      flushProse();
      const tag = bulleted ? "ul" : "ol";
      if (list?.tag !== tag) {
        flushList();
        list = { tag, items: [] };
      }
      list.items.push(inline(line.replace(bulleted ? BULLET : NUMBERED, "")));
      continue;
    }

    flushList();
    if (HEADING.test(line)) {
      flushProse();
      out.push(`<h3>${inline(line.replace(HEADING, ""))}</h3>`);
      continue;
    }
    if (line.trim()) prose.push(inline(line));
  }

  flushList();
  flushProse();
  return out.join("");
}

function render(text) {
  return escapeHtml(text).split(/\n{2,}/).map(renderBlock).join("");
}

/* --- The thread ----------------------------------------------------------- */

const thread = () => $("[data-thread]");

/** Whether the reader is at the end of the thread. Both the follow-along
    scroll while an answer streams and the Latest button hang off this: someone
    who has scrolled up to re-read must not be dragged back down every time
    another word arrives. */
function atEnd(gap = 120) {
  const box = thread();
  return box.scrollHeight - box.scrollTop - box.clientHeight <= gap;
}

function scrollToEnd(behavior = "auto") {
  const box = thread();
  box.scrollTo({ top: box.scrollHeight, behavior });
  $("[data-jump]").hidden = true;
}

function updateJump() {
  $("[data-jump]").hidden = atEnd();
}

function bubble(role, html, { pending = false } = {}) {
  const node = document.createElement("div");
  node.className = `chat-turn chat-${role}${pending ? " is-pending" : ""}`;
  node.innerHTML =
    role === "assistant"
      ? `<span class="chat-avatar">${icon("bot")}</span><div class="chat-body">${html}</div>`
      : `<div class="chat-body">${html}</div>`;
  thread().append(node);
  return node.querySelector(".chat-body");
}

function clearThread() {
  thread().innerHTML = "";
}

/** The drawer only exists below 992px; above it there is no instance to hide. */
function closeRail() {
  bootstrap.Offcanvas.getInstance($("#chat-rail"))?.hide();
}

function startOver() {
  sessionId = null;
  clearThread();
  thread().append(emptyState.cloneNode(true));
  closeRail();
  updateJump();
  void drawSessions();
  $("[data-input]").focus();
}

/* --- Talking -------------------------------------------------------------- */

const THINKING =
  '<p class="chat-thinking">' +
  '<span class="chat-dots" aria-hidden="true"><span></span><span></span><span></span></span>' +
  "Thinking…</p>";

function setBusy(busy) {
  const send = $("[data-send]");
  send.disabled = busy;
  send.innerHTML = busy ? icon("spinner") : icon("send");
  send.setAttribute("aria-label", busy ? "Answering" : "Send");
}

async function ensureSession() {
  if (sessionId) return sessionId;
  const created = await api.post("/v1/chat/sessions", {});
  sessionId = created.id;
  void drawSessions();
  return sessionId;
}

async function ask(question) {
  if (sending || !question.trim()) return;
  sending = true;
  setBusy(true);

  const empty = $(".chat-empty");
  if (empty) empty.remove();

  bubble("you", render(question));
  const answerBody = bubble("assistant", THINKING, { pending: true });
  scrollToEnd();

  try {
    const id = await ensureSession();
    const context = await buildContext();
    const response = await fetch(
      `/v1/chat/sessions/${encodeURIComponent(id)}/messages/stream`,
      {
        method: "POST",
        credentials: "same-origin",
        headers: { "Content-Type": "application/json", ...(await accountHeaders()) },
        body: JSON.stringify({ content: question, context }),
      },
    );
    if (!response.ok || !response.body) {
      throw new Error(`The assistant answered ${response.status}.`);
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = "";
    let answer = "";

    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      // NDJSON: whole lines only — a chunk can split one in half.
      const lines = buffer.split("\n");
      buffer = lines.pop() ?? "";
      for (const line of lines) {
        if (!line.trim()) continue;
        let payload;
        try {
          payload = JSON.parse(line);
        } catch {
          continue;
        }
        if (payload.delta) {
          answer += payload.delta;
          // Where the reader is has to be read before the answer grows under
          // them, and acted on after.
          const following = atEnd();
          answerBody.innerHTML = render(answer);
          answerBody.parentElement.classList.remove("is-pending");
          if (following) scrollToEnd();
          else updateJump();
        }
        if (payload.error) throw new Error(payload.error);
      }
    }

    if (!answer.trim()) answerBody.innerHTML = "<p>No answer came back. Try asking again.</p>";
  } catch (error) {
    answerBody.innerHTML = `<p class="text-danger-fg">${escapeHtml(
      error.message || "The assistant could not be reached.",
    )}</p>`;
  } finally {
    sending = false;
    setBusy(false);
    updateJump();
    // Only now does the rail have anything to show: the service counts and
    // titles a conversation from its messages, and a session created a moment
    // ago still had none.
    void drawSessions();
    $("[data-input]").focus();
  }
}

/* --- Past conversations --------------------------------------------------- */

async function drawSessions() {
  try {
    const sessions = (await api.get("/v1/chat/sessions")) ?? [];
    const rows = sessions.filter((entry) => entry.messages > 0).slice(0, 20);
    $("[data-sessions]").innerHTML = rows.length
      ? rows
          .map((entry) => {
            const current = entry.id === sessionId;
            const title = escapeHtml(entry.title);
            return `
        <li>
          <button type="button" class="chat-history-item${current ? " is-current" : ""}"
                  data-open="${escapeHtml(entry.id)}"${current ? ' aria-current="true"' : ""}>
            <span class="truncate">${title}</span>
            <span class="chat-history-when">${escapeHtml(formatDate(entry.updatedAt))}</span>
          </button>
          <button type="button" class="btn btn-ghost btn-icon btn-sm" data-drop="${escapeHtml(entry.id)}"
                  aria-label="Delete ${title}">${icon("trash")}</button>
        </li>`;
          })
          .join("")
      : '<li class="chat-history-empty">Nothing yet. Ask something.</li>';
  } catch {
    /* the list is a convenience; the chat works without it */
  }
}

async function openSession(id) {
  try {
    const messages = await api.get(`/v1/chat/sessions/${encodeURIComponent(id)}`);
    sessionId = id;
    clearThread();
    for (const message of messages ?? []) {
      bubble(message.role === "user" ? "you" : "assistant", render(message.content ?? ""));
    }
    closeRail();
    // The end of a conversation is the part you came back for.
    scrollToEnd();
    void drawSessions();
  } catch (error) {
    toast(error.message || "That conversation could not be opened.", "danger");
  }
}

/* --- Wiring --------------------------------------------------------------- */

function main() {
  const input = $("[data-input]");
  emptyState = $(".chat-empty").cloneNode(true);

  $("[data-composer]").addEventListener("submit", (event) => {
    event.preventDefault();
    const question = input.value;
    input.value = "";
    input.style.height = "auto";
    void ask(question);
  });

  // Enter sends, Shift+Enter is a new line — the convention every chat uses.
  input.addEventListener("keydown", (event) => {
    if (event.key === "Enter" && !event.shiftKey) {
      event.preventDefault();
      $("[data-composer]").requestSubmit();
    }
  });

  input.addEventListener("input", () => {
    const following = atEnd();
    input.style.height = "auto";
    input.style.height = `${Math.min(input.scrollHeight, 200)}px`;
    // The thread gives up whatever height a growing composer takes, so the
    // newest message has to be held in view rather than pushed under it.
    if (following) scrollToEnd();
  });

  thread().addEventListener("click", (event) => {
    const suggestion = event.target.closest("[data-ask]");
    if (suggestion) void ask(suggestion.dataset.ask);
  });

  thread().addEventListener("scroll", updateJump, { passive: true });
  $("[data-jump]").addEventListener("click", () => scrollToEnd("smooth"));

  // Two of these: the rail's own, and the one in the header for a phone.
  for (const button of document.querySelectorAll("[data-new-chat]")) {
    button.addEventListener("click", startOver);
  }

  $("[data-sessions]").addEventListener("click", async (event) => {
    const open = event.target.closest("[data-open]");
    if (open) return void openSession(open.dataset.open);
    const drop = event.target.closest("[data-drop]");
    if (!drop) return;
    if (!confirm("Delete this conversation?")) return;
    try {
      await api.del(`/v1/chat/sessions/${encodeURIComponent(drop.dataset.drop)}`);
      if (sessionId === drop.dataset.drop) startOver();
      else void drawSessions();
    } catch (error) {
      toast(error.message || "That could not be deleted.", "danger");
    }
  });

  void drawSessions();
}

main();
