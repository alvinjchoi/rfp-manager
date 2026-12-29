import { notFound } from "next/navigation";
import { RfpProposalWorkspace } from "@/components/rfps/rfp-proposal-workspace";
import { listProposalSections } from "@/lib/drafting/repository";
import { getExportReadiness } from "@/lib/export/proposal";
import { getRfpById } from "@/lib/rfps/repository";

export const dynamic = "force-dynamic";

export default async function RfpDetailPage({
  params,
}: {
  params: Promise<{ id: string }>;
}) {
  const { id } = await params;
  const rfp = getRfpById(id);
  if (!rfp) {
    notFound();
  }

  const sections = listProposalSections(id);
  const readiness = getExportReadiness(sections);

  return (
    <RfpProposalWorkspace
      initialRfp={rfp}
      initialSections={sections}
      initialReadiness={readiness}
    />
  );
}
