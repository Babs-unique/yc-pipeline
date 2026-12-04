export function normalizeCompanyName(name: string): string {
  return name
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, " ")
    .trim()
    .replace(/\s+/g, " ");
}

export function normalizeDomain(domain: string | null): string | null {
  if (!domain) return null;
  return (
    domain
      .trim()
      .toLowerCase()
      .replace(/^https?:\/\//, "")
      .replace(/^www\./, "")
      .replace(/\/.*$/, "") || null
  );
}

export function isWithinDedupeWindow(createdAt: Date, now: Date, windowDays = 14): boolean {
  const age = now.getTime() - createdAt.getTime();
  return age >= 0 && age < windowDays * 24 * 60 * 60 * 1000;
}
