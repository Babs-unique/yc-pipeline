export type OpportunityKind =
  "actively_hiring" | "potentially_expanding" | "early_relationship" | "insufficient_information";

export interface OpportunityEvidence {
  factor: string;
  points: number;
  evidence: string;
}

export interface OpportunityScore {
  kind: OpportunityKind;
  score: number;
  factors: Array<{ factor: string; points: number }>;
  evidence: OpportunityEvidence[];
  explanation: string;
}

export function scoreOpportunity(input: {
  kind: "funding" | "yc_company" | "startup" | "crypto" | "sec_filing" | "hiring";
  discoveredAt: Date;
  announcedAt?: Date | null;
  engineeringRelevant: boolean;
  verifiedOpening: boolean;
  founderContactAvailable: boolean;
  teamSize?: number | null;
  now?: Date;
}): OpportunityScore {
  const now = input.now ?? new Date();
  const evidence: OpportunityEvidence[] = [];
  const add = (factor: string, points: number, detail: string) => {
    evidence.push({ factor, points, evidence: detail });
  };
  const discoveredDays = Math.max(0, (now.getTime() - input.discoveredAt.getTime()) / 86_400_000);
  if (discoveredDays <= 7) add("recent_discovery", 20, "Discovered within 7 days");
  else if (discoveredDays <= 30) add("recent_discovery", 10, "Discovered within 30 days");

  if (input.announcedAt) {
    const fundingDays = Math.max(0, (now.getTime() - input.announcedAt.getTime()) / 86_400_000);
    if (fundingDays <= 30) add("recent_funding", 20, "Funding announcement within 30 days");
    else if (fundingDays <= 90) add("recent_funding", 10, "Funding announcement within 90 days");
  }
  if (input.engineeringRelevant)
    add("engineering_relevance", 20, "Industry or technology is engineering-relevant");
  if (input.verifiedOpening) add("verified_opening", 25, "A public careers opening was verified");
  if (input.founderContactAvailable)
    add("founder_contact", 15, "A public founder or business contact is available");
  if (input.teamSize && input.teamSize >= 5 && input.teamSize <= 500) {
    add("verified_team_size", 10, `Verified team size: ${input.teamSize}`);
  }

  const score = Math.max(
    0,
    Math.min(
      100,
      evidence.reduce((sum, item) => sum + item.points, 0),
    ),
  );
  let kind: OpportunityKind;
  if (input.verifiedOpening) kind = "actively_hiring";
  else if (score >= 40) kind = "potentially_expanding";
  else if (score >= 20) kind = "early_relationship";
  else kind = "insufficient_information";

  return {
    kind,
    score,
    factors: evidence.map(({ factor, points }) => ({ factor, points })),
    evidence,
    explanation:
      kind === "actively_hiring"
        ? "The company has a verified public engineering or team opening."
        : kind === "potentially_expanding"
          ? "Multiple current signals suggest a worthwhile opportunity to monitor."
          : kind === "early_relationship"
            ? "There are limited but relevant signals; relationship-building is appropriate."
            : "There is not enough verified evidence to classify this as an active opportunity.",
  };
}
