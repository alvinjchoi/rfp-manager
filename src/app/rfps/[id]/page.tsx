import { notFound } from "next/navigation";
import { RfpProposalWorkspace } from "@/components/rfps/rfp-proposal-workspace";
import { listProposalSections } from "@/lib/drafting/repository";
import { getExportReadiness } from "@/lib/export/proposal";
import { getRfpById } from "@/lib/rfps/repository";
import { getSubmittedPdfMeta } from "@/lib/rfps/submitted-pdf";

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
  const submittedPdf = getSubmittedPdfMeta(id);

  return (
    <RfpProposalWorkspace
      initialRfp={rfp}
      initialSections={sections}
      initialReadiness={readiness}
      initialSubmittedPdf={submittedPdf}
    />
  );
}
