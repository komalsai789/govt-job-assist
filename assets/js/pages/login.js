/* ============================================================================
   Sign in.

   The button is a plain link to the service's own OAuth start — there is no
   client secret on this page and there cannot be one. `?next=` is carried
   through so a person who was sent here from a job lands back on that job.

   The errors below are the ones the callback can send back. Each says what
   actually went wrong, because "sign-in failed" tells nobody anything.
   ========================================================================== */

const $ = (selector) => document.querySelector(selector);

const ERRORS = {
  AccessDenied:
    "That Google account is not on this NiyuktiAI's allowed list. Sign in with the account this workspace belongs to, or ask the owner to add yours.",
  NotConfigured:
    "Google sign-in is not configured on this server yet — the client id, secret or AUTH_URL is missing.",
  StateMismatch:
    "That sign-in did not come back the way it left. Start again from this page rather than from an old link.",
  TokenExchange:
    "Google accepted the sign-in but the token exchange failed. The client secret for this origin is probably wrong.",
  NoEmail: "Google did not return a verified email address for that account.",
  NoCode:
    "Google did not complete the sign-in. If this keeps happening, the redirect address for this origin is probably not registered against the OAuth client yet.",
};

async function main() {
  const params = new URLSearchParams(location.search);

  const failure = params.get("error");
  if (failure) {
    const slot = $("[data-error]");
    slot.hidden = false;
    slot.textContent = ERRORS[failure] ?? ERRORS.NoCode;
  }

  // Carry the destination through the round trip.
  const next = params.get("next");
  if (next && next.startsWith("/")) {
    $("[data-signin]").href = `/v1/auth/start?next=${encodeURIComponent(next)}`;
  }

  // Already signed in? There is nothing to do here.
  try {
    const me = await fetch("/v1/auth/me", { credentials: "same-origin" }).then((r) =>
      r.ok ? r.json() : null,
    );
    if (me?.email) {
      location.replace(next && next.startsWith("/") ? next : "dashboard.html");
      return;
    }
    if (me?.local) {
      // No sign-in configured: say so instead of offering a button that
      // cannot work, and point at the app, which does.
      $("[data-signin]").hidden = true;
      $("[data-not-configured]").hidden = false;
    }
  } catch {
    /* the service being down is not this page's problem to explain */
  }

  // The legal documents live on the landing page; open it at the right one.
  for (const link of document.querySelectorAll("[data-legal]")) {
    link.addEventListener("click", (event) => {
      event.preventDefault();
      sessionStorage.setItem("niyukti.openLegal", link.dataset.legal);
      location.href = "index.html";
    });
  }
}

void main();
