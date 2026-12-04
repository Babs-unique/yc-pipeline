import type { ExtractedLead, Founder } from "./types.js";

export interface RawExtractedLead {
  is_seed_round?: unknown;
  company?: unknown;
  domain?: unknown;
  amount?: unknown;
  round_type?: unknown;
  investors?: unknown;
  founders?: unknown;
  what_it_does?: unknown;
  hiring_signal?: unknown;
  remote_friendly?: unknown;
  tech_hints?: unknown;
}

function nullableText(value: unknown): string | null {
  return typeof value === "string" && value.trim() ? value.trim() : null;
}

function stringList(value: unknown): string[] {
  return Array.isArray(value)
    ? value
        .filter((item): item is string => typeof item === "string")
        .map((item) => item.trim())
        .filter(Boolean)
    : [];
}

function foundersList(value: unknown): Founder[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((candidate): Founder[] => {
    if (typeof candidate !== "object" || candidate === null || !("name" in candidate)) return [];
    const record = candidate as Record<string, unknown>;
    if (typeof record.name !== "string" || !record.name.trim()) return [];
    return [{ name: record.name.trim(), title: nullableText(record.title) }];
  });
}

export function normalizeExtractedLead(raw: RawExtractedLead): ExtractedLead {
  return {
    isSeedRound: raw.is_seed_round === true,
    company: nullableText(raw.company),
    domain: nullableText(raw.domain),
    amount: nullableText(raw.amount),
    roundType: nullableText(raw.round_type),
    investors: stringList(raw.investors),
    founders: foundersList(raw.founders),
    whatItDoes: nullableText(raw.what_it_does),
    hiringSignal: nullableText(raw.hiring_signal),
    remoteFriendly: typeof raw.remote_friendly === "boolean" ? raw.remote_friendly : null,
    techHints: stringList(raw.tech_hints),
  };
}

export function parseExtractorJson(text: string): ExtractedLead {
  const normalized = text.replace(/```(?:json)?/gi, "").trim();
  let value: unknown;
  try {
    value = JSON.parse(normalized);
  } catch {
    throw new Error(`Could not parse extractor JSON: ${normalized.slice(0, 120)}`);
  }
  if (typeof value !== "object" || value === null || Array.isArray(value)) {
    throw new Error("Extractor response must be a JSON object");
  }
  return normalizeExtractedLead(value as RawExtractedLead);
}
