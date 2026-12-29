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

export default async function RfpsPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const activeStage = parseStage(params.stage);
  const openNewModal = params.new === "1";
  const rfps = listRfps(activeStage ? { stage: activeStage } : {});
  const counts = getRfpStageCounts();

  return (
    <RfpsWorkspace
      key={`${activeStage ?? "all"}-${openNewModal ? "new" : "view"}`}
      initialRfps={rfps}
      initialCounts={counts}
      initialStage={activeStage}
      openNewModal={openNewModal}
    />
  );
}
