/* ============================================================================
   Whether this person can apply for this post, and how well they fit.

   Ported unchanged from the React build's `src/lib/eligibility.ts`. The same
   function feeds the card's match ring, the detail page's analysis panel and
   the pre-application checklist, so those three can never disagree — which is
   the whole reason it lives on its own rather than inside a view.

   Nothing here invents a fact. A requirement the listing never stated comes
   back as "needs-info", never as satisfied: an earlier version defaulted an
   unstated qualification to "10th Pass" and every job then scored near 100%.
   ========================================================================== */

const QUALIFICATION_RANK = {
  "10th Pass": 1,
  "12th Pass": 2,
  "ITI / Diploma": 3,
  Graduate: 4,
  "Post Graduate": 5,
  "Professional Degree": 5,
};

/** Upper-age relaxation in years, as applied by most central recruitments. */
const AGE_RELAXATION_YEARS = {
  General: 0,
  EWS: 0,
  "OBC-NCL": 3,
  SC: 5,
  ST: 5,
  PwBD: 10,
};

/** Weighting used to turn individual criteria into a single match percentage. */
const CRITERION_WEIGHTS = {
  age: 25,
  education: 35,
  category: 10,
  documents: 20,
  domicile: 10,
  attempts: 0,
};

export function calculateAge(isoDate) {
  const born = new Date(isoDate);
  if (Number.isNaN(born.getTime())) return 0;
  const now = new Date();
  let age = now.getFullYear() - born.getFullYear();
  const month = now.getMonth() - born.getMonth();
  if (month < 0 || (month === 0 && now.getDate() < born.getDate())) age -= 1;
  return age;
}

export function daysUntil(isoDate) {
  const end = new Date(isoDate);
  if (Number.isNaN(end.getTime())) return 0;
  const today = new Date();
  today.setHours(0, 0, 0, 0);
  end.setHours(0, 0, 0, 0);
  return Math.round((end - today) / 86_400_000);
}

function highestQualificationRank(profile) {
  return (profile.education ?? []).reduce(
    (max, record) => Math.max(max, QUALIFICATION_RANK[record.level] ?? 0),
    0,
  );
}

function highestQualificationLabel(profile) {
  const sorted = [...(profile.education ?? [])].sort(
    (a, b) => (QUALIFICATION_RANK[b.level] ?? 0) - (QUALIFICATION_RANK[a.level] ?? 0),
  );
  return sorted[0]?.qualification ?? "Not provided";
}

/** A document counts as available only when it is uploaded and not rejected. */
const isDocumentUsable = (document) =>
  document.status === "verified" || document.status === "needs-review";

export function findMissingDocuments(job, documents) {
  const usable = new Set(documents.filter(isDocumentUsable).map((d) => d.documentType));
  return (job.requiredDocuments ?? []).filter(
    (required) => required.mandatory && !usable.has(required.documentType),
  );
}

function evaluateAge(job, profile) {
  /*
   * The board line rarely carries an age limit — ninety-six of the hundred
   * live listings do not — and `ageMin`/`ageMax` then hold the deliberately
   * wide 18–60 placeholder that exists so nobody is wrongly disqualified.
   * Measuring against it and reporting "within 18–65" was scoring a full
   * quarter of the match on a window no notification published. Same rule as
   * the qualification below: unstated is neither met nor failed.
   */
  if (job.ageKnown === false) {
    return {
      key: "age",
      label: "Age",
      verdict: "needs-info",
      detail:
        "The age limit could not be read from this listing — check the official notification.",
    };
  }
  // No date of birth on file yet (a new account): the age check cannot fail
  // someone it knows nothing about — it asks for the date instead.
  if (!profile.dateOfBirth) {
    return {
      key: "age",
      label: "Age",
      verdict: "needs-info",
      detail:
        "Add your date of birth in Profile (or upload a certificate) so the age limit can be checked.",
    };
  }
  const age = calculateAge(profile.dateOfBirth);
  const relaxation = AGE_RELAXATION_YEARS[profile.category] ?? 0;
  const effectiveMax = job.ageMax + relaxation;

  if (age < job.ageMin) {
    return {
      key: "age",
      label: "Age",
      verdict: "not-eligible",
      detail: `You are ${age} — the minimum age for this post is ${job.ageMin}.`,
    };
  }
  if (age > effectiveMax) {
    return {
      key: "age",
      label: "Age",
      verdict: "not-eligible",
      detail: `You are ${age} — above the upper limit of ${effectiveMax} for your category.`,
    };
  }
  const note = relaxation > 0 ? ` (includes ${relaxation}-year ${profile.category} relaxation)` : "";
  return {
    key: "age",
    label: "Age",
    verdict: "eligible",
    detail: `${age} years — within ${job.ageMin}–${effectiveMax}${note}.`,
  };
}

function evaluateEducation(job, profile) {
  // The listing never said what this post requires. Nothing about the person
  // can decide it, so it is neither met nor failed — and it must not be
  // scored as satisfied.
  if (job.qualificationKnown === false) {
    return {
      key: "education",
      label: "Education",
      verdict: "needs-info",
      detail:
        "This listing does not state the required qualification — check the official notification.",
    };
  }

  const required = QUALIFICATION_RANK[job.qualification] ?? 0;
  const held = highestQualificationRank(profile);

  if (held === 0) {
    return {
      key: "education",
      label: "Education",
      verdict: "needs-info",
      detail: "Add your qualifications to your profile so eligibility can be checked.",
    };
  }

  // A professional-degree requirement is not met by a general postgraduate rank.
  if (job.qualification === "Professional Degree") {
    const hasProfessional = (profile.education ?? []).some(
      (record) => record.level === "Professional Degree",
    );
    return hasProfessional
      ? {
          key: "education",
          label: "Education",
          verdict: "eligible",
          detail: `${highestQualificationLabel(profile)} meets the professional degree requirement.`,
        }
      : {
          key: "education",
          label: "Education",
          verdict: "not-eligible",
          detail: `This post requires ${job.qualification}. Your highest qualification is ${highestQualificationLabel(profile)}.`,
        };
  }

  return held >= required
    ? {
        key: "education",
        label: "Education",
        verdict: "eligible",
        detail: `${highestQualificationLabel(profile)} meets the ${job.qualification} requirement.`,
      }
    : {
        key: "education",
        label: "Education",
        verdict: "not-eligible",
        detail: `This post requires ${job.qualification}. Your highest qualification is ${highestQualificationLabel(profile)}.`,
      };
}

function evaluateCategory(job, profile, documents) {
  if (profile.category === "General") {
    return {
      key: "category",
      label: "Category",
      verdict: "eligible",
      detail: "Applying under the General category — no certificate required.",
    };
  }

  const certificate = documents.find(
    (d) => d.documentType === "caste-certificate" || d.documentType === "ews-certificate",
  );

  if (!certificate || certificate.status === "missing") {
    return {
      key: "category",
      label: "Category",
      verdict: "needs-info",
      detail: `Upload a valid ${profile.category} certificate to claim category benefits.`,
    };
  }
  if (certificate.status === "expired") {
    return {
      key: "category",
      label: "Category",
      verdict: "needs-info",
      detail: `Your ${profile.category} certificate has expired. A fresh certificate is needed to claim relaxations.`,
    };
  }

  const hasReservedSeats = (job.vacancyBreakdown ?? []).some(
    (slab) => slab.category === profile.category && slab.posts > 0,
  );

  return {
    key: "category",
    label: "Category",
    verdict: "eligible",
    detail: hasReservedSeats
      ? `${profile.category} — reserved vacancies available for this post.`
      : `${profile.category} certificate on record.`,
  };
}

function evaluateDocuments(job, documents) {
  const mandatory = (job.requiredDocuments ?? []).filter((required) => required.mandatory);

  /*
   * A scanned listing never carries a document checklist, so this arrived
   * empty for every recruitment — and an empty required-list read as "all of
   * them are ready": a green tick, a fifth of the match score, and the
   * sentence "All 0 mandatory documents are verified and ready." A checklist
   * nobody published is unknown, not satisfied.
   */
  if (mandatory.length === 0) {
    return {
      key: "documents",
      label: "Required documents",
      verdict: "needs-info",
      detail:
        "This listing does not say which documents must be attached — the official notification does. Your vault is ready either way.",
    };
  }

  // Only a verified document is genuinely ready to attach. One that is still
  // flagged counts as present but unusable, and must not inflate the score.
  const verified = new Set(
    documents.filter((d) => d.status === "verified").map((d) => d.documentType),
  );
  const flaggedTypes = new Set(
    documents.filter((d) => d.status === "needs-review").map((d) => d.documentType),
  );

  const ready = mandatory.filter((required) => verified.has(required.documentType));
  const flagged = mandatory.filter(
    (required) => !verified.has(required.documentType) && flaggedTypes.has(required.documentType),
  );
  const missing = findMissingDocuments(job, documents);

  const parts = [];
  if (missing.length > 0) parts.push(`${missing.map((i) => i.label).join(", ")} still needed`);
  if (flagged.length > 0) {
    parts.push(`${flagged.map((i) => i.label).join(", ")} needs review before it can be used`);
  }

  return {
    key: "documents",
    label: "Required documents",
    verdict: ready.length === mandatory.length ? "eligible" : "needs-info",
    detail:
      parts.length === 0
        ? `All ${mandatory.length} mandatory documents are verified and ready.`
        : `${parts.join(". ")}.`,
    progress: { available: ready.length, required: mandatory.length },
  };
}

function evaluateDomicile(job, profile) {
  if (job.state === "All India") return null;
  return job.state === profile.domicileState
    ? {
        key: "domicile",
        label: "Domicile",
        verdict: "eligible",
        detail: `Your domicile state is ${profile.domicileState}, which matches this recruitment.`,
      }
    : {
        key: "domicile",
        label: "Domicile",
        verdict: "not-eligible",
        detail: `This recruitment is limited to ${job.state}. Your domicile state is ${profile.domicileState}.`,
      };
}

function scoreFor(criterion) {
  const weight = CRITERION_WEIGHTS[criterion.key];
  if (criterion.verdict === "eligible") return weight;
  if (criterion.verdict === "needs-info") {
    // Partial credit reflects how much of the requirement is already satisfied.
    if (criterion.progress && criterion.progress.required > 0) {
      return Math.round(weight * (criterion.progress.available / criterion.progress.required));
    }
    return Math.round(weight * 0.5);
  }
  return 0;
}

export function evaluateEligibility(job, profile, documents) {
  const criteria = [
    evaluateAge(job, profile),
    evaluateEducation(job, profile),
    evaluateCategory(job, profile, documents),
    evaluateDocuments(job, documents),
  ];

  const domicile = evaluateDomicile(job, profile);
  if (domicile) criteria.push(domicile);

  const totalWeight = criteria.reduce((sum, c) => sum + CRITERION_WEIGHTS[c.key], 0);
  const earned = criteria.reduce((sum, c) => sum + scoreFor(c), 0);
  const matchScore = totalWeight === 0 ? 0 : Math.round((earned / totalWeight) * 100);

  const blocked = criteria.some((c) => c.verdict === "not-eligible");
  const incomplete = criteria.some((c) => c.verdict === "needs-info");

  return {
    jobId: job.id,
    verdict: blocked ? "not-eligible" : incomplete ? "needs-info" : "eligible",
    matchScore,
    summary: blocked
      ? "You do not currently meet one or more mandatory requirements for this post."
      : incomplete
        ? "You appear eligible, but a few items still need your attention before applying."
        : "You appear eligible to apply.",
    criteria,
    missingDocuments: findMissingDocuments(job, documents),
    checkedAt: new Date().toISOString(),
  };
}

/* --- Deadline intelligence ------------------------------------------------ */

export function deadlineUrgency(lastDate) {
  const days = daysUntil(lastDate);
  if (days < 0) return "expired";
  if (days <= 1) return "critical";
  if (days <= 3) return "urgent";
  if (days <= 10) return "soon";
  return "comfortable";
}

/** The badge's colour, from the score. Same four bands as the React build. */
export function matchTone(score) {
  if (score >= 80) return "success";
  if (score >= 60) return "brand";
  if (score >= 40) return "warning";
  return "neutral";
}

/** The ring has no neutral, so the lowest band borrows warning — as before. */
export const ringTone = (score) => {
  const tone = matchTone(score);
  return tone === "neutral" ? "warning" : tone;
};
