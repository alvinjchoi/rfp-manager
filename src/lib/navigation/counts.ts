import { getDatabase } from "@/db";
import { RFP_STAGES, facts, rfps, type RfpStage } from "@/db/schema";

export interface SidebarCounts {
  rfpsTotal: number;
  byStage: Record<RfpStage, number>;
  factsTotal: number;
  factsVerified: number;
  factsByCategory: {
    certification: number;
    security: number;
    case_study: number;
    boilerplate: number;
  };
}

export function getEmptySidebarCounts(): SidebarCounts {
  return {
    rfpsTotal: 0,
    byStage: Object.fromEntries(RFP_STAGES.map((stage) => [stage, 0])) as Record<
      RfpStage,
      number
    >,
    factsTotal: 0,
    factsVerified: 0,
    factsByCategory: {
      certification: 0,
      security: 0,
      case_study: 0,
      boilerplate: 0,
    },
  };
}

export function getSidebarCounts(): SidebarCounts {
  const counts = getEmptySidebarCounts();
  const { db } = getDatabase();

  const rfpRows = db.select({ stage: rfps.stage }).from(rfps).all();
  counts.rfpsTotal = rfpRows.length;
  for (const row of rfpRows) {
    counts.byStage[row.stage] += 1;
  }

  const factRows = db
    .select({ category: facts.category, verified: facts.verified })
    .from(facts)
    .all();
  counts.factsTotal = factRows.length;
  for (const row of factRows) {
    if (row.verified) counts.factsVerified += 1;
    if (row.category === "certification") counts.factsByCategory.certification += 1;
    if (row.category === "security") counts.factsByCategory.security += 1;
    if (row.category === "case_study") counts.factsByCategory.case_study += 1;
    if (row.category === "boilerplate") counts.factsByCategory.boilerplate += 1;
  }

  return counts;
}
