export interface RetentionCutoffs {
  seenBefore: Date;
  newLeadsBefore: Date;
  skippedLeadsBefore: Date;
  usageBefore: Date;
}

export interface RetentionDays {
  seen: number;
  newLeads: number;
  skippedLeads: number;
  usage: number;
}

function subtractDays(date: Date, days: number): Date {
  return new Date(date.getTime() - days * 24 * 60 * 60 * 1000);
}

export function retentionCutoffs(now: Date, days: RetentionDays): RetentionCutoffs {
  return {
    seenBefore: subtractDays(now, days.seen),
    newLeadsBefore: subtractDays(now, days.newLeads),
    skippedLeadsBefore: subtractDays(now, days.skippedLeads),
    usageBefore: subtractDays(now, days.usage),
  };
}
