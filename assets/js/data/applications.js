/* ============================================================================
   Applications the person has started.

   In the React build these lived in a module-level array, which worked
   because every screen was one page that never reloaded. This site is real
   pages with real navigations, so the same array would be empty by the time
   you arrived anywhere — they go in localStorage instead, which also means
   an application survives closing the tab, as it always should have.

   Per-browser, not per-account on the server: the document service has no
   applications table, and inventing one is a bigger change than this rewrite
   is allowed to make. It is stored under the account id when there is one,
   so two people sharing a laptop do not see each other's.
   ========================================================================== */

const KEY = "niyukti.applications";

let scope = "local";

/** Called once by the pages that know who is signed in. */
export function scopeApplications(account) {
  scope = account || "local";
}

function storageKey() {
  return `${KEY}.${scope}`;
}

function read(key) {
  try {
    return JSON.parse(localStorage.getItem(key) ?? "[]");
  } catch {
    // A private window, cleared site data, or a value some earlier version
    // wrote in a shape this one cannot read. An empty list is the honest
    // answer; it is not an error worth showing anyone.
    return [];
  }
}

export function readApplications() {
  const rows = read(storageKey());
  return Array.isArray(rows) ? rows : [];
}

function write(rows) {
  try {
    localStorage.setItem(storageKey(), JSON.stringify(rows));
  } catch {
    /* out of quota or storage denied — the page still works for this visit */
  }
}

export function findApplication(id) {
  return readApplications().find((application) => application.id === id) ?? null;
}

export function findApplicationForJob(jobId) {
  return readApplications().find((application) => application.jobId === jobId) ?? null;
}

/** Start one, or hand back the one already started for this job. */
export function startApplication(job) {
  const existing = findApplicationForJob(job.id);
  if (existing) return existing;

  const application = {
    id: `app_${Date.now().toString(36)}${Math.random().toString(36).slice(2, 7)}`,
    jobId: job.id,
    jobTitle: job.title,
    organization: job.organization,
    organizationShort: job.organizationShort,
    portalUrl: job.officialPortalUrl,
    status: "draft",
    progressPercent: 0,
    startedAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
    sessionId: null,
  };
  write([application, ...readApplications()]);
  return application;
}

export function updateApplication(id, changes) {
  const rows = readApplications();
  const index = rows.findIndex((application) => application.id === id);
  if (index === -1) return null;
  rows[index] = { ...rows[index], ...changes, updatedAt: new Date().toISOString() };
  write(rows);
  return rows[index];
}

export function removeApplication(id) {
  write(readApplications().filter((application) => application.id !== id));
}
