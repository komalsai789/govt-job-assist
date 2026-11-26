/* ============================================================================
   Settings.

   The alert switches are the only preferences here, and they live in this
   browser: the services keep documents and details, not settings. Everything
   under "What NiyuktiAI is allowed to do" is stated rather than offered —
   those are the product's rules, not toggles.
   ========================================================================== */

import { account, api, vault, SELF_ID, runner } from "../core/api.js";
import { escapeHtml, icon, toast } from "../core/ui.js";

const $ = (selector) => document.querySelector(selector);
const PREFS_KEY = "niyukti.alerts";

function readPrefs() {
  try {
    return JSON.parse(localStorage.getItem(PREFS_KEY) ?? "{}");
  } catch {
    return {};
  }
}

function writePrefs(prefs) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify(prefs));
  } catch {
    /* the preference simply will not persist */
  }
}

const serviceRow = (label, value, tone) => `
  <div class="detail-row">
    <dt>${escapeHtml(label)}</dt>
    <dd><span class="badge badge-${tone}">${escapeHtml(value)}</span></dd>
  </div>`;

async function drawServices() {
  const rows = [];

  try {
    const me = await account();
    $("[data-account-id]").textContent = me?.account ?? "local";
    // The card used to open by saying the name and email came from Google
    // while the two rows under it read "Not signed in" and nothing at all.
    // What it says now is whichever of the three states is actually true.
    $("[data-account-lede]").textContent = me?.local
      ? "No sign-in is configured on this server, so the vault below is simply this computer's."
      : me?.email
        ? "Signed in with Google. The name and email come from that account."
        : "Nobody is signed in. The vault below is this computer's, and signing in gives it an owner.";
    const auth = $("[data-auth-link]");
    if (me?.local) auth.hidden = true;
    else if (!me?.email) {
      auth.textContent = "Sign in";
      auth.href = "login.html";
    }
    rows.push(
      serviceRow(
        "Sign-in",
        me?.local ? "Local — no sign-in configured" : me?.email ? "Signed in with Google" : "Not signed in",
        me?.local ? "neutral" : me?.email ? "success" : "warning",
      ),
    );
  } catch {
    rows.push(serviceRow("Sign-in", "Not signed in", "warning"));
  }

  try {
    await vault.summary();
    rows.push(serviceRow("Document service", "Answering", "success"));
  } catch {
    rows.push(serviceRow("Document service", "Not answering", "danger"));
  }

  try {
    await runner.history();
    rows.push(serviceRow("Portal runner", "Answering", "success"));
  } catch {
    rows.push(serviceRow("Portal runner", "Not running", "warning"));
  }

  $("[data-services]").innerHTML = rows.join("");
}

function main() {
  const prefs = readPrefs();
  for (const input of document.querySelectorAll("[data-pref]")) {
    if (input.dataset.pref in prefs) input.checked = prefs[input.dataset.pref];
    input.addEventListener("change", () => {
      const next = { ...readPrefs(), [input.dataset.pref]: input.checked };
      writePrefs(next);
      toast("Saved.");
    });
  }

  $("[data-wipe]").addEventListener("click", async () => {
    if (!confirm("Delete every document and detail in your vault? This cannot be undone.")) return;
    if (!confirm("Really delete everything? There is no way back.")) return;
    try {
      await api.del(`/v1/people/${encodeURIComponent(SELF_ID)}`);
      toast("Your vault has been deleted.", "success");
      setTimeout(() => (location.href = "documents.html"), 900);
    } catch (error) {
      toast(error.message || "That could not be deleted.", "danger");
    }
  });

  void drawServices();
}

main();
