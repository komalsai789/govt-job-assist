/* ============================================================================
   The jobs, as the pages need them.

   The backend row is deliberately thin — a board line, classified, then
   enriched from the issuer's own notification where one could be read. Every
   field the UI wants but the board never stated gets a stated-safe default
   and a flag saying so: `qualificationKnown`, `lastDateKnown`. Nothing here
   fills a gap with a guess, because a guess here becomes a match percentage
   and a countdown on screen.

   Ported from `src/lib/api/discovered.ts`, minus the five seeded
   notifications it also merged: three had already closed, and the scan now
   carries 140 live ones. The list is what the boards say today.
   ========================================================================== */

import { api } from "../core/api.js";
import { formatDate } from "../core/ui.js";

const JOB_TYPE = {
  banking: "Banking",
  railway: "Railways",
  defence: "Defence",
  defense: "Defence",
  teaching: "Teaching",
  "state-psc": "State Government",
};

const QUALIFICATION = {
  "10th": "10th Pass",
  "12th": "12th Pass",
  iti: "ITI / Diploma",
  diploma: "ITI / Diploma",
  degree: "Graduate",
  pg: "Post Graduate",
};

const STATES = {
  ap: "Andhra Pradesh",
  "andhra pradesh": "Andhra Pradesh",
  ts: "Telangana",
  tg: "Telangana",
  telangana: "Telangana",
  "tamil nadu": "Tamil Nadu",
  karnataka: "Karnataka",
  kerala: "Kerala",
  maharashtra: "Maharashtra",
  delhi: "Delhi",
  "uttar pradesh": "Uttar Pradesh",
  bihar: "Bihar",
  "west bengal": "West Bengal",
  rajasthan: "Rajasthan",
  gujarat: "Gujarat",
  punjab: "Punjab",
  haryana: "Haryana",
  assam: "Assam",
  "madhya pradesh": "Madhya Pradesh",
};

const DEPARTMENT = {
  Banking: "Banking & Financial Services",
  Railways: "Railways",
  Defence: "Defence & Armed Forces",
  Teaching: "Education & Teaching",
  "State Government": "State Government",
  "Central Government": "Central Government",
  PSU: "Public Sector",
};

const datePart = (iso) => (iso ?? "").slice(0, 10);

function plusDays(iso, days) {
  const base = new Date(iso || Date.now());
  base.setDate(base.getDate() + days);
  return base.toISOString().slice(0, 10);
}

/*
 * A notification's fee table and the rows around it live in the same markup,
 * and the enrichment pass sometimes takes the neighbours with it: across the
 * live listings it offers "Advertisement Number ₹2", "Total Posts ₹178" and
 * "Last Date to Apply ₹24" beside the one real "Application Fee ₹100" — the
 * amount being whatever number that unrelated row happened to contain.
 *
 * A row is shown only if its label says fee or charge, or reads as a list of
 * candidate categories. That is a positive test on purpose: printing a
 * document number as money is a worse failure than omitting an oddly-worded
 * fee row, and the card links to the notification either way.
 *
 * This is a guard over the data, not a fix. The enrichment is where these
 * should stop being collected as fees.
 */
const CATEGORY =
  "(gen(eral)?|obc(-ncl)?|bc|mbc|ebc|sc|st|ews|ur|pwd|pwbd|ph|dap|divyang|ex-?servicemen|exs|" +
  "women|female|male|all|others?|unreserved|reserved)";
const IS_FEE = new RegExp(
  `(\\bfees?\\b|\\bcharges?\\b|^\\s*${CATEGORY}([\\s/&,+-]+${CATEGORY})*` +
    `([\\s/-]+(candidates?|categor(y|ies)|applicants?|refund))*\\s*$)`,
  "i",
);
// A label can name a fee and still be a date — "Last Date to Pay Application
// Fee" is a deadline, not an amount.
const IS_DATE = /\b(date|deadline|period|window|schedule|from|till|until)\b/i;
/*
 * A fee row says *who* pays ("SC / ST / PH") or *what for* ("Application
 * Fee"). A row that says *when* it is paid is a date, and the harvest cuts
 * its label at forty characters so the give-away word is often the one that
 * got lost: "Online Application and Payment of Fee St" carried the amount 3 —
 * the third of the month — and the card printed ₹3 as PFRDA's Officer Grade A
 * application fee. Across the live listings this rejects six such rows and
 * keeps all thirty-four real ones.
 */
const IS_EVENT =
  /\b(online|registration|register|payment|pay|submission|submit|starts?|commence\w*|begin\w*|opens?|clos\w*|last|apply)\b/i;

function feeRows(slabs) {
  return (slabs ?? [])
    .filter((slab) => {
      const label = String(slab?.category ?? "").trim();
      return label && IS_FEE.test(label) && !IS_DATE.test(label) && !IS_EVENT.test(label);
    })
    .map((slab) => ({ label: slab.category, amount: slab.amount }));
}

/*
 * The enrichment pass hands back a fixed number of characters, not a finished
 * sentence, so a paragraph regularly stops mid-word: "RCF is engaging a total
 * of 326 ap". Printed as-is it reads like a rendering fault. The dangling
 * fragment goes and an ellipsis says the rest is in the notification.
 */
function markIfCut(text) {
  const value = String(text ?? "").trim();
  if (!value || /[.!?)"'’”]$/.test(value)) return value;
  return `${value.replace(/\s+\S*$/, "").replace(/[\s.,;:–—-]+$/, "")}…`;
}

/**
 * The selection process as steps. The enrichment pass writes a paragraph, and
 * a paragraph broken at every full stop reads worse than the paragraph — so
 * this only splits where the notification itself numbered or bulleted the
 * stages, and hands back one item otherwise.
 */
function splitSteps(value) {
  if (Array.isArray(value)) return value;
  const text = String(value ?? "").trim();
  if (!text) return [];
  const numbered = text.split(/\s*(?:\d+[.)]\s+|[•·–—]\s+)/).map((part) => part.trim()).filter(Boolean);
  return numbered.length > 1 ? numbered : [text];
}

function shortName(organization) {
  return organization.length <= 14
    ? organization
    : organization
        .split(/\s+/)
        .map((word) => word[0])
        .join("")
        .toUpperCase();
}

export function toJob(row) {
  const state = STATES[(row.state ?? "").trim().toLowerCase()] ?? "All India";
  const jobType =
    JOB_TYPE[row.category] ?? (state === "All India" ? "Central Government" : "State Government");
  const firstSeen = datePart(row.firstSeen) || new Date().toISOString().slice(0, 10);
  /*
   * Thirty of the live listings name no employer, and the old fallback put
   * "Government of India" on every one of them — an employer nobody stated,
   * printed as a fact on the card, the alert and the application.
   */
  const organization = (row.organization ?? "").trim() || "Organisation not stated";
  // The detail-page harvest: official links, the fee table, the dates that
  // matter. When the board had no server-rendered page these stay empty and
  // the honest defaults below stand.
  const details = row.details ?? {};
  const officialNotification = details.officialUrl ?? details.officialSite ?? row.url;
  const officialPortal =
    details.applyUrl ?? details.officialSite ?? details.officialUrl ?? row.url;
  const qualificationKnown = Boolean(QUALIFICATION[row.qualification]);

  return {
    id: row.id,
    title: row.title,
    organization,
    organizationShort: shortName(organization),
    department: DEPARTMENT[jobType],
    jobType,
    state,
    location: state,
    /*
     * A board line often does not say what the post requires. The value below
     * is a placeholder; `qualificationKnown` says whether it means anything,
     * and every screen and the eligibility check honours it.
     */
    qualification: QUALIFICATION[row.qualification] ?? "10th Pass",
    qualificationKnown,
    qualificationDetail:
      markIfCut(details.qualificationDetail) ||
      (qualificationKnown
        ? "As stated in the official notification."
        : "This listing does not state the qualification — see the official notification."),
    /*
     * The notification's own limits when the enrichment pass read them; 18–60
     * when it did not — a window no real candidate falls outside, because a
     * made-up narrow one would wrongly disqualify someone.
     *
     * The React build always used 18–60, which meant the age criterion passed
     * for everyone even on the jobs whose real limits were sitting in the
     * details. Where the numbers are known they are now used.
     */
    ageMin: Number.isFinite(details.ageMin) ? details.ageMin : 18,
    ageMax: Number.isFinite(details.ageMax) ? details.ageMax : 60,
    ageKnown: Number.isFinite(details.ageMin) || Number.isFinite(details.ageMax),
    ageRelaxationNote:
      details.ageNote ?? "Age limits and relaxations are in the official notification.",
    vacancies: details.vacancies ?? 0,
    payScale: details.payScale ?? "As per the official notification.",
    notificationDate: firstSeen,
    startDate: firstSeen,
    // Sorting needs a date; a countdown must not be invented from one. The
    // flag tells every screen which of the two this is.
    lastDate: row.lastDate ?? plusDays(row.firstSeen, 45),
    lastDateKnown: Boolean(row.lastDate),
    examDate: null,
    importantDates:
      details.importantDates?.map((entry) => ({ label: entry.label, date: entry.date })) ??
      (row.lastDate ? [{ label: "Last date to apply", date: row.lastDate }] : []),
    feeSlabs: feeRows(details.feeSlabs),
    requiredDocuments: [],
    // The enrichment writes this as prose, not a list. Split on the numbered
    // or bulleted shape when it has one, and otherwise keep the paragraph
    // whole rather than chopping it at every full stop.
    selectionProcess: splitSteps(details.selectionProcess).map(markIfCut),
    officialNotificationUrl: officialNotification,
    officialPortalUrl: officialPortal,
    overview:
      markIfCut(details.overview) ||
      `Found by NiyuktiAI's job scan on ${row.source}. Open the notification for vacancies, fees, dates and the application link.`,
    highlights: [
      `First seen ${formatDate(firstSeen)} by the NiyuktiAI job scan`,
      row.lastDate
        ? `Apply by ${formatDate(row.lastDate)}`
        : "Application window as per the notification",
    ],
    status: "open",
    matchScore: 0,
    postedAt: firstSeen,
    sourceUrl: row.url,
    verifiedAt: firstSeen,
    dataNote:
      "This job was discovered automatically from a public job board and classified by Claude. Verify every detail in the official notification before applying.",
  };
}

/** Fetched once per page; a page load is the natural refresh. */
let cache = null;

/*
 * The service pages at a hundred rows unless asked otherwise, and the scan is
 * past a hundred and forty. The dashboard was counting eighty-six open jobs
 * beside its own "142 jobs found on the boards" — two numbers on one screen
 * that nobody could reconcile, and thirty open recruitments the list simply
 * never showed. The cap is the service's maximum.
 */
export async function allJobs() {
  cache ??= api
    .get("/v1/jobs?limit=500")
    .then((rows) => rows.map(toJob))
    .catch((error) => {
      cache = null; // the next caller tries again rather than seeing an empty list forever
      throw error;
    });
  return cache;
}

/* --- What the listing actually stated -------------------------------------- *
 * `ageMin`/`ageMax` always hold numbers because the eligibility check needs a
 * range to compare against. They are only a *fact* when `ageKnown`, so every
 * screen asks here rather than printing the pair — "18–60 years" on ninety-six
 * of the hundred live listings was a window nobody published.               */

export function ageText(job) {
  return job.ageKnown ? `${job.ageMin}–${job.ageMax} years` : "Age limit: see notification";
}

/** The same rule for a vacancy count the board never gave. */
export function vacancyText(job) {
  return job.vacancies > 0 ? job.vacancies.toLocaleString("en-IN") : "See notification";
}

export async function jobById(id) {
  return (await allJobs()).find((job) => job.id === id) ?? null;
}

/**
 * A closed recruitment is not a recruitment. An unknown last date is not a
 * closed one, though — those stay, flagged, rather than disappearing.
 */
export function isOpen(job) {
  if (job.lastDateKnown === false) return true;
  const end = new Date(job.lastDate);
  if (Number.isNaN(end.getTime())) return true;
  end.setHours(23, 59, 59, 999);
  return end >= new Date();
}
