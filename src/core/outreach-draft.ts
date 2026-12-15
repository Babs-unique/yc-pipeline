export function createOutreachDraft(input: {
  company: string;
  whatItDoes: string | null;
  industry: string | null;
  location: string | null;
  verifiedOpening: string | null;
  sourceUrl: string;
  candidateProfile: string;
  intention:
    | "junior-developer"
    | "engineering-internship"
    | "remote-engineering"
    | "technical-collaboration";
}): { subject: string; body: string; evidenceUrls: string[] } {
  const product = input.whatItDoes
    ? `I was impressed by ${input.whatItDoes}.`
    : `I am interested in ${input.company}'s work.`;
  const opening = input.verifiedOpening
    ? `I noticed the public opening for ${input.verifiedOpening} and wanted to introduce my interest.`
    : "I would be interested in discussing whether an early engineering collaboration could be useful.";
  const intention =
    input.intention === "engineering-internship"
      ? "an engineering internship"
      : input.intention === "remote-engineering"
        ? "a remote engineering role"
        : input.intention === "technical-collaboration"
          ? "a technical collaboration"
          : "a junior developer opportunity";
  const body = [
    `Hi there,`,
    "",
    product,
    opening,
    "",
    `I am exploring ${intention}. ${input.candidateProfile}`,
    "",
    "Would you be open to a short conversation?",
    "",
    "Best regards",
  ].join("\n");
  return {
    subject: `${intention} with ${input.company}`,
    body,
    evidenceUrls: [input.sourceUrl].filter(Boolean),
  };
}
