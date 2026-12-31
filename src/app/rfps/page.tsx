import { RfpsWorkspace } from "@/components/rfps/rfps-workspace";
import { RFP_STAGES, type RfpStage } from "@/db/schema";
import { getRfpStageCounts, listRfps } from "@/lib/rfps/repository";

export const dynamic = "force-dynamic";

function parseStage(value: string | string[] | undefined): RfpStage | null {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw && (RFP_STAGES as readonly string[]).includes(raw)) {
    return raw as RfpStage;
  }
  return null;
}

function parseView(value: string | string[] | undefined): "list" | "board" {
  const raw = Array.isArray(value) ? value[0] : value;
  return raw === "board" ? "board" : "list";
}

export default async function RfpsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const activeStage = parseStage(params.stage);
  const activeView = parseView(params.view);
  const openNewModal = params.new === "1";
  // Load all rows so Board view always shows every stage lane side-by-side (matching Dossier).
  const rfps = listRfps({});
  const counts = getRfpStageCounts();

  return (
    <RfpsWorkspace
      key={`${activeStage ?? "all"}-${activeView}-${openNewModal ? "new" : "view"}`}
      initialRfps={rfps}
      initialCounts={counts}
      initialStage={activeStage}
      initialView={activeView}
      openNewModal={openNewModal}
    />
  );
}
