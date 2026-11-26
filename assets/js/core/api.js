/* ============================================================================
   Talking to the two services.

   Everything is same-origin: nginx puts the document service under /v1 and the
   runner under /runner, so there is no CORS, no API base to configure per
   environment, and no key in the page. The account token still rides on every
   call — it is what gives each signed-in person their own vault.
   ========================================================================== */

const RUNNER_PREFIX = "/runner";

/** The signed account token, fetched once and reused for the tab's lifetime. */
let accountPromise = null;

export function account() {
  accountPromise ??= fetch("/v1/auth/me", { credentials: "same-origin", cache: "no-store" })
    .then((response) => (response.ok ? response.json() : null))
    .catch(() => null);
  return accountPromise;
}

/** Headers the services expect. Absent when nobody is signed in — the calls
    still work on a single-user laptop, which is how development runs. */
export async function accountHeaders() {
  const me = await account();
  return me?.token ? { "X-Niyukti-Account": me.token } : {};
}

/** Throw with the server's own words, which are written to be read by people. */
async function fail(response) {
  let detail = `${response.status} ${response.statusText}`;
  try {
    const body = await response.json();
    if (body?.detail) detail = typeof body.detail === "string" ? body.detail : JSON.stringify(body.detail);
  } catch {
    /* a non-JSON error body is not worth a second failure */
  }
  const error = new Error(detail);
  error.status = response.status;
  throw error;
}

async function request(path, options = {}) {
  const headers = { ...(await accountHeaders()), ...(options.headers ?? {}) };
  if (options.body !== undefined && !(options.body instanceof FormData)) {
    headers["Content-Type"] = "application/json";
    options = { ...options, body: JSON.stringify(options.body) };
  }
  const response = await fetch(path, { credentials: "same-origin", ...options, headers });
  if (!response.ok) await fail(response);
  return response.status === 204 ? null : response.json();
}

export const api = {
  get: (path) => request(path),
  post: (path, body) => request(path, { method: "POST", body }),
  put: (path, body) => request(path, { method: "PUT", body }),
  patch: (path, body) => request(path, { method: "PATCH", body }),
  del: (path) => request(path, { method: "DELETE" }),
};

/* --- The document service ------------------------------------------------- */

export const SELF_ID = "person_self";

export const vault = {
  people: () => api.get("/v1/people"),
  summary: (id = SELF_ID) => api.get(`/v1/people/${encodeURIComponent(id)}/summary`),
  details: (id = SELF_ID) => api.get(`/v1/people/${encodeURIComponent(id)}/details`),
  /**
   * Save some details without losing the rest.
   *
   * The route is a PUT and it means it: the service does INSERT OR REPLACE on
   * the whole record, keeping only its own reserved bookkeeping. Sending just
   * the field someone edited therefore deletes every other detail they have —
   * which is exactly what happened here, taking a vault of 39 values down to
   * the 2 an onboarding step had submitted.
   *
   * So the read-modify-write lives in one place rather than in each page. Any
   * caller can pass the one field it changed and be right. To remove a value,
   * use `removeDetail` — a blank here means "leave it alone", never "delete".
   */
  async saveDetails(id, changes) {
    const current = await api.get(`/v1/people/${encodeURIComponent(id)}/details`).catch(() => ({}));
    const existing = current?.details ?? current ?? {};
    return api.put(`/v1/people/${encodeURIComponent(id)}/details`, { ...existing, ...changes });
  },
  removeDetail: (id, key) =>
    api.del(`/v1/people/${encodeURIComponent(id)}/details/${encodeURIComponent(key)}`),
  documents: (id = SELF_ID) => api.get(`/v1/people/${encodeURIComponent(id)}/documents`),
  removeDocument: (documentId) => api.del(`/v1/documents/${encodeURIComponent(documentId)}`),
  documentTypes: () => api.get("/v1/document-types"),
  fileUrl: (documentId) => `/v1/documents/${encodeURIComponent(documentId)}/file`,
  thumbnailUrl: (documentId) => `/v1/documents/${encodeURIComponent(documentId)}/thumbnail`,
};

export const jobs = {
  list: () => api.get("/v1/jobs"),
  status: () => api.get("/v1/jobs/status"),
  scan: () => api.post("/v1/jobs/scan"),
};

/* --- The runner ----------------------------------------------------------- */

export const runner = {
  history: () => api.get(`${RUNNER_PREFIX}/v1/history`),
  session: (id) => api.get(`${RUNNER_PREFIX}/v1/sessions/${encodeURIComponent(id)}`),
  start: (body) => api.post(`${RUNNER_PREFIX}/v1/sessions`, body),
  /** The live stream for a session, as a URL the page can hand to WebSocket. */
  streamUrl(id) {
    const scheme = location.protocol === "https:" ? "wss:" : "ws:";
    return `${scheme}//${location.host}${RUNNER_PREFIX}/v1/sessions/${encodeURIComponent(id)}`;
  },
};

/* --- Uploads -------------------------------------------------------------- *
 * XHR rather than fetch, because a document upload wants a progress bar and
 * fetch cannot report upload progress.                                        */

/**
 * Post one file to a person's vault.
 *
 * `onProgress(fraction)` reports the bytes going up — which on a certificate
 * scan is over in well under a second. `onSent()` fires when the last byte has
 * landed and the service starts *reading*, which is the part that takes a
 * minute: without it the page has no way to tell the person that the wait it
 * is showing them is the OCR and not a stalled upload.
 */
export async function upload(personId, file, documentType, onProgress, onSent) {
  const headers = await accountHeaders();
  const form = new FormData();
  form.append("file", file);
  if (documentType) form.append("document_type", documentType);

  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    xhr.open("POST", `/v1/people/${encodeURIComponent(personId)}/documents`);
    for (const [name, value] of Object.entries(headers)) xhr.setRequestHeader(name, value);
    xhr.upload.addEventListener("progress", (event) => {
      if (event.lengthComputable && onProgress) onProgress(event.loaded / event.total);
    });
    xhr.upload.addEventListener("load", () => {
      onProgress?.(1);
      onSent?.();
    });

    /** The server's own words, whatever shape it wrapped them in. */
    const message = () => {
      try {
        // FastAPI's `detail` is a string for most refusals and an object for
        // the ownership conflict — which arrives exactly when the page most
        // needs to say why. Reading it blind printed "[object Object]".
        const { detail } = JSON.parse(xhr.responseText);
        if (typeof detail === "string" && detail) return detail;
        if (detail && typeof detail === "object") return detail.message ?? JSON.stringify(detail);
      } catch {
        /* a non-JSON error body is not worth a second failure */
      }
      return `Upload failed (${xhr.status}).`;
    };

    xhr.addEventListener("load", () => {
      if (xhr.status >= 200 && xhr.status < 300) {
        try {
          resolve(JSON.parse(xhr.responseText));
        } catch {
          reject(new Error("The service sent a reply this page could not read."));
        }
      } else {
        const error = new Error(message());
        error.status = xhr.status;
        error.body = xhr.responseText;
        reject(error);
      }
    });
    xhr.addEventListener("error", () => {
      const error = new Error("The upload could not reach the service.");
      error.status = 0;
      reject(error);
    });
    xhr.send(form);
  });
}
