import { notFound } from "next/navigation";
import { RfpProposalWorkspace } from "@/components/rfps/rfp-proposal-workspace";
import { listProposalSections } from "@/lib/drafting/repository";
import { loadBrandConfig } from "@/lib/export/brand";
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
  const submittedPdf = getSubmittedPdfMeta(id);

  return (
    <RfpProposalWorkspace
      brand={loadBrandConfig()}
      initialRfp={rfp}
      initialSections={sections}
      initialSubmittedPdf={submittedPdf}
    />
  );
}
