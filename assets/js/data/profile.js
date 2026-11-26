/* ============================================================================
   The person, assembled from their own documents.

   The profile starts blank — a new account must never open onto a stranger's
   details — and the vault fills it: a Class 10 marksheet becomes a "10th
   Pass" education record, a caste certificate sets the category, a filled
   application form supplies the father's name. Anything the person typed
   themselves stays; the vault only fills what is missing.

   Ported from `src/lib/api/profile.ts`.
   ========================================================================== */

import { vault, SELF_ID, account } from "../core/api.js";

const filled = (value) => typeof value === "string" && value.trim() !== "";

/** "27/07/2005" → "2005-07-27"; ISO passes through; anything else is left alone. */
function toIsoDate(value) {
  const dmy = String(value).match(/^(\d{2})[/-](\d{2})[/-](\d{4})$/);
  return dmy ? `${dmy[3]}-${dmy[2]}-${dmy[1]}` : value;
}

/**
 * A marksheet states its result in one of three ways and the row is labelled
 * the same for all of them:
 *
 *   "7.8"   a GPA          → 74.1% (the boards' own ×9.5 equivalence)
 *   "92.5"  a percentage   → itself
 *   "920"   marks of 1000  → not a percentage at all
 *
 * The third used to fall through as a percentage and the profile read
 * "920%". A total is kept as a total and said so; only a real percentage is
 * shown with a per-cent sign.
 */
function toResult(raw, isGpa) {
  const value = Number.parseFloat(raw ?? "");
  if (!Number.isFinite(value)) return null;
  if (isGpa || value <= 10) return { percentage: Math.round(value * 9.5 * 10) / 10, marks: null };
  if (value <= 100) return { percentage: value, marks: null };
  return { percentage: null, marks: value };
}

function blankProfile() {
  return {
    id: SELF_ID,
    fullName: "",
    fatherName: "",
    motherName: "",
    dateOfBirth: "",
    gender: "",
    category: "General",
    hasCategoryCertificate: false,
    mobile: "",
    email: "",
    domicileState: "",
    permanentAddress: { line1: "", line2: "", city: "", district: "", state: "", pincode: "" },
    education: [],
  };
}

/** The best value the summary has for a key, matched by key or by its label. */
function summaryValue(summary, keys, labelPattern) {
  const rows = (summary?.groups ?? []).flatMap((group) => group.rows ?? group.items ?? []);
  const hit =
    rows.find((row) => keys.includes(row.key) && row.value && !row.pending) ??
    rows.find((row) => labelPattern.test(row.label ?? "") && row.value && !row.pending);
  return hit ? hit.value : null;
}

/**
 * Education records straight from the vault's own groups — a Class 10
 * marksheet becomes a "10th Pass" record, an intermediate memo "12th Pass",
 * a degree certificate "Graduate".
 */
function overlayEducation(profile, summary) {
  const LEVELS = [
    [/class 10|ssc/i, "10th Pass", "vault-ssc", "Secondary School Certificate"],
    [/intermediate|class 12/i, "12th Pass", "vault-inter", "Intermediate"],
    [/degree/i, "Graduate", "vault-degree", "Degree"],
  ];
  for (const group of summary?.groups ?? []) {
    if (!/^Education/i.test(group.title ?? "")) continue;
    const match = LEVELS.find(([pattern]) => pattern.test(group.title));
    if (!match) continue;
    const [, level, id, qualification] = match;
    if (profile.education.some((record) => record.level === level)) continue;

    const rows = group.rows ?? group.items ?? [];
    const row = (pattern) =>
      rows.find((r) => pattern.test(`${r.key} ${r.label}`) && r.value && !r.pending)?.value ?? null;
    const board = row(/board|university/i);
    const year = Number.parseInt(row(/year of passing|\.year\b|year_of_passing/i) ?? "", 10);
    const gpa = row(/gpa/i);
    const raw = gpa ?? row(/percentage|marks \/ percentage/i);
    if (!board && !Number.isFinite(year)) continue;
    const result = toResult(raw, gpa !== null) ?? { percentage: null, marks: null };

    profile.education.push({
      id,
      level,
      qualification,
      institution: row(/institution|school|college/i) ?? "",
      board: board ?? "",
      yearOfPassing: Number.isFinite(year) ? year : 0,
      percentage: result.percentage,
      marks: result.marks,
      totalMarks: Number.parseFloat(row(/total marks|out of/i) ?? "") || null,
      status: "completed",
    });
  }
}

function overlayFromVault(profile, summary, documents) {
  if (!summary) return;
  const value = (keys, pattern) => summaryValue(summary, keys, pattern);

  if (!filled(profile.fatherName)) profile.fatherName = value(["father_name", "fatherName"], /father/i) ?? "";
  if (!filled(profile.motherName)) profile.motherName = value(["mother_name", "motherName"], /mother/i) ?? "";
  if (!filled(profile.dateOfBirth)) {
    const dob = value(["dob", "date_of_birth"], /date of birth|dob/i);
    if (dob) profile.dateOfBirth = toIsoDate(dob);
  }
  if (!filled(profile.mobile)) profile.mobile = value(["mobile", "phone"], /mobile|phone/i) ?? "";
  if (!filled(profile.email)) profile.email = value(["email"], /e-?mail/i) ?? "";

  const address = profile.permanentAddress;
  if (!filled(address.district)) address.district = value(["district"], /district/i) ?? "";
  if (!filled(address.pincode)) address.pincode = value(["pincode", "pin_code", "pin"], /pin ?code/i) ?? "";
  if (!filled(address.city)) address.city = value(["city", "town", "village", "mandal"], /city|town|village|mandal/i) ?? "";
  if (!filled(profile.domicileState)) profile.domicileState = value(["state", "domicile"], /^state$|domicile/i) ?? "";

  const gender = value(["gender"], /^gender$/i);
  if (gender && ["Male", "Female", "Transgender"].includes(gender)) profile.gender = gender;

  // The category the documents state (a caste certificate, a filled form)
  // outranks the blank default — with the certificate, relaxations count.
  const raw = (value(["category"], /^category$/i) ?? "").toUpperCase().replace(/[^A-Z-]/g, "");
  const KNOWN = {
    ST: "ST", SC: "SC", OBC: "OBC-NCL", "OBC-NCL": "OBC-NCL",
    EWS: "EWS", GENERAL: "General", OC: "General", UR: "General",
  };
  if (profile.category === "General" && KNOWN[raw] && KNOWN[raw] !== "General") {
    profile.category = KNOWN[raw];
  }

  profile.hasCategoryCertificate = documents.some(
    (document) => document.documentType === "caste-certificate" && document.status === "verified",
  );

  overlayEducation(profile, summary);
}

/** Fetched once per page load; both callers below share the one round trip. */
let loading = null;

export function loadProfile() {
  loading ??= (async () => {
    const [summary, documents, me] = await Promise.all([
      vault.summary().catch(() => null),
      vault.documents().catch(() => []),
      account().catch(() => null),
    ]);
    const records = Array.isArray(documents) ? documents : (documents?.documents ?? []);
    const profile = blankProfile();
    // The sign-in names the account; the documents name the person. On a
    // laptop with no sign-in the documents are all there is, so the vault's
    // own full name is used rather than leaving the profile nameless.
    if (me?.name) profile.fullName = me.name;
    if (me?.email) profile.email = me.email;
    if (!filled(profile.fullName)) {
      profile.fullName = summaryValue(summary, ["full_name", "name"], /^(full )?name$/i) ?? "";
    }
    overlayFromVault(profile, summary, records);
    return { profile, documents: records, summary };
  })().catch((error) => {
    loading = null;
    throw error;
  });
  return loading;
}
