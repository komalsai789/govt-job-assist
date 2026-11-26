/* ============================================================================
   Everything NiyuktiAI knows about one person, flattened into the canonical
   keys the runner's field mapper understands.

   Ported from `src/lib/runner/applicant.ts`. Two rules carry over unchanged:

   - A document that certifies a value outranks anything typed. The board
     checks the marksheet, not what the candidate remembered.
   - Only accepted values are sent. A field still waiting for confirmation is
     not a value yet, and must not be typed into a government form.
   ========================================================================== */

import { vault, SELF_ID } from "../core/api.js";

/** Summary keys → canonical applicant keys the runner's mapper knows. */
const DETAIL_KEYS = {
  mobile: "mobile",
  email: "email",
  address: "address.line1",
  district: "address.district",
  state: "address.state",
  country: "address.country",
  // The vault names it after the certificate ("annual income"), the runner
  // after the question a form asks ("family income"). One value, so it is
  // filed here under the name the form filler looks for — without which an
  // income on file simply never reached the box asking for it.
  annualIncome: "familyIncome",
  // Likewise: a degree's "course" is the "branch" or "stream" a form asks for.
  "degree.course": "degree.group",
  "preference.degree": "degree",
  "preference.course1": "coursePreference1",
  "preference.course2": "coursePreference2",
  "preference.course3": "coursePreference3",
  pincode: "address.pincode",
  nationality: "nationality",
  religion: "religion",
  bloodGroup: "bloodGroup",
  motherTongue: "motherTongue",
  maritalStatus: "maritalStatus",
  "aadhaar.number": "aadhaarNumber",
  "pan.number": "panNumber",
  "voter.epic": "voterNumber",
  "eapcet.rank": "eapcet.rank",
  "eapcet.hallTicket": "eapcet.hallTicket",
  "jee.percentile": "jee.percentile",
};

/**
 * A portal's question, reduced to the key an answer to it is filed under.
 *
 * The twin of `learnedLabelKey()` in `runner/src/forms.ts`, and it has to stay
 * the twin: the runner strips the required marker and the trailing colon before
 * looking a saved answer up, so a key that kept them can never be found again.
 * Keep the two in step.
 */
export function learnedLabelKey(label) {
  return label
    .toLowerCase()
    .replace(/[*✱﹡]/g, " ")
    .replace(/\(\s*(required|mandatory|compulsory)\s*\)/g, " ")
    .replace(/\s+/g, " ")
    .replace(/\s*:\s*$/, "")
    .trim();
}

/** "27/07/2005" → "2005-07-27". */
function toIso(value) {
  const dmy = String(value ?? "").match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
  return dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : value;
}

export function buildApplicant(person, profile, documents, details = {}) {
  const applicant = {};
  const set = (key, value) => {
    if (value === null || value === undefined) return;
    const text = String(value).trim();
    if (text) applicant[key] = text;
  };

  set("fullName", person.fullName);

  // The account holder's profile describes the account holder only.
  if (person.relation === "self" && profile) {
    set("fatherName", profile.fatherName);
    set("motherName", profile.motherName);
    set("dob", profile.dateOfBirth);
    set("gender", profile.gender);
    set("category", profile.category);
    set("mobile", profile.mobile);
    set("email", profile.email);
    set("nationality", profile.nationality);
    set("domicileState", profile.domicileState);
    const address = profile.permanentAddress ?? {};
    set("address.line1", [address.line1, address.line2].filter(Boolean).join(", "));
    set("address.city", address.city);
    set("address.district", address.district);
    set("address.state", address.state);
    set("address.pincode", address.pincode);

    for (const record of profile.education ?? []) {
      const prefix = /10|ssc|secondary/i.test(record.level)
        ? "ssc"
        : /12|inter|senior/i.test(record.level)
          ? "inter"
          : /graduat|degree|bachelor/i.test(record.level)
            ? "degree"
            : null;
      if (!prefix) continue;
      set(`${prefix}.board`, record.board);
      set(`${prefix}.year`, record.yearOfPassing);
      set(`${prefix}.percentage`, record.percentage);
      set(`${prefix}.institution`, record.institution);
    }
  }

  // Documents: verified values override, per document type.
  const byType = (type) =>
    documents.find((document) => document.documentType === type && document.status !== "missing");
  const accepted = (document, key) =>
    (document?.extractedFields ?? []).find(
      (field) => field.key === key && field.status === "accepted",
    )?.value ?? null;

  const ssc = byType("marksheet-10");
  set("ssc.board", accepted(ssc, "board"));
  set("ssc.year", accepted(ssc, "year_of_passing"));
  set("ssc.percentage", accepted(ssc, "percentage"));
  set("ssc.roll", accepted(ssc, "roll_number"));
  set("ssc.total", accepted(ssc, "total_marks"));

  const inter = byType("marksheet-12");
  set("inter.board", accepted(inter, "board"));
  set("inter.year", accepted(inter, "year_of_passing"));
  set("inter.percentage", accepted(inter, "percentage"));
  set("inter.roll", accepted(inter, "roll_number"));

  const degree = byType("degree-certificate");
  set("degree.board", accepted(degree, "board"));
  set("degree.year", accepted(degree, "year_of_passing"));
  set("degree.percentage", accepted(degree, "percentage"));

  // Identity from any document that certifies it — a friend's space too.
  for (const type of ["marksheet-10", "caste-certificate", "voter-id", "pan", "aadhaar", "marksheet-12"]) {
    const document = byType(type);
    if (!applicant.fatherName) set("fatherName", accepted(document, "father_name"));
    if (!applicant.dob) set("dob", toIso(accepted(document, "dob")));
    if (!applicant.gender) set("gender", accepted(document, "gender"));
  }
  if (!applicant.category) set("category", accepted(byType("caste-certificate"), "category"));
  // An income certificate states the figure a scholarship or fee-waiver form
  // asks for; nothing else on file carries it.
  set("familyIncome", accepted(byType("income-certificate"), "annual_income"));

  // The details summary: what the person typed because no document carries it.
  for (const [detailKey, canonical] of Object.entries(DETAIL_KEYS)) {
    if (details[detailKey]) set(canonical, details[detailKey]);
  }
  /*
   * "answer.<field label>" keys are answers given once while applying; the
   * runner matches them back to a field of that name on the next portal.
   *
   * Two vault rows can reduce to the same question — the same form asked on two
   * portals, one of which marked it required. Usually they agree and the answer
   * is simply reused. When they disagree they are two different facts wearing
   * one label ("Hall Ticket Number" is the entrance exam's on one portal and
   * the college's on another), and there is nothing in the label to tell them
   * apart, so neither is sent: the runner asks, and the person answers for the
   * form actually in front of them.
   */
  const answers = new Map();
  for (const [key, value] of Object.entries(details)) {
    if (!key.startsWith("answer.")) continue;
    const question = learnedLabelKey(key.slice("answer.".length));
    const text = String(value ?? "").trim();
    if (!question || !text) continue;
    const seen = answers.get(question);
    if (seen === undefined) answers.set(question, text);
    else if (seen !== null && seen !== text) answers.set(question, null);
  }
  for (const [question, value] of answers) {
    if (value !== null) set(`label:${question}`, value);
  }

  for (const [key, value] of Object.entries(details)) {
    if (key.startsWith("answer.")) continue;
    // Details are the person's own latest word — they override anything a
    // profile or a shaky document read put there.
    if (!(key in DETAIL_KEYS)) set(key, value);
  }

  /*
   * Last, once every source has had its say: a masked number must never be
   * typed into a government form.
   *
   * Aadhaar and PAN normally come from the details store, where the service
   * files the full number when the card is read — the document record itself
   * carries only the masked form. But a card read before that was wired up
   * left `pan.number` unset, and a masked number can still reach the details
   * by other routes. Better to leave the box for the person than to type
   * XXXXX5973M into it.
   *
   * This runs after the details are applied, not before: when it ran first it
   * only ever saw the document's value and waved the details' straight past —
   * the one source the comment above is about.
   */
  const MASKED = /[X•*]{3,}/;
  for (const key of ["aadhaarNumber", "panNumber", "voterNumber"]) {
    if (applicant[key] && MASKED.test(applicant[key])) delete applicant[key];
  }

  return applicant;
}

/** Documents, with the values the runner may quote and the file it may attach. */
export function buildDocuments(documents) {
  return documents
    .filter((document) => document.documentType !== "application-form")
    .map((document) => ({
      id: document.id,
      documentType: document.documentType,
      name: document.name,
      fileName: document.fileName ?? null,
      storedPath: document.storedPath ?? null,
      status: document.status,
      fields: Object.fromEntries(
        (document.extractedFields ?? [])
          .filter((field) => field.status === "accepted" && field.value)
          .map((field) => [field.key, field.value]),
      ),
    }));
}

/** Everything a session request needs, read once. */
export async function applicantFor(personId = SELF_ID, profile = null) {
  const [documents, details] = await Promise.all([
    vault.documents(personId).catch(() => []),
    vault.details(personId).catch(() => ({})),
  ]);
  const records = Array.isArray(documents) ? documents : (documents?.documents ?? []);
  const detailMap = details?.details ?? details ?? {};
  const person = {
    id: personId,
    fullName: profile?.fullName || "You",
    relation: personId === SELF_ID ? "self" : "other",
  };
  return {
    person,
    applicant: buildApplicant(person, profile, records, detailMap),
    documents: buildDocuments(records),
  };
}
