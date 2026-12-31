import { useEffect, useState } from "react";
import { proposalContents, type ProposalTheme } from "@/lib/export/proposal";
import type { ProposalSectionRecord } from "@/lib/drafting/repository";
import type { RfpDetail } from "@/lib/rfps/types";

export function ProposalContents({ rfp, sections, theme }: {
  rfp: RfpDetail;
  sections: ProposalSectionRecord[];
  theme: ProposalTheme;
}) {
  const entries = proposalContents(rfp, sections);
  const [pages, setPages] = useState<number[] | null>(null);
  useEffect(() => {
    const controller = new AbortController();
    const timer = setTimeout(async () => {
      try {
        const response = await fetch(`/api/rfps/${rfp.id}/export?format=toc&theme=${theme}`, {
          signal: controller.signal, cache: "no-store",
        });
        const result = response.ok ? await response.json() : null;
        if (!controller.signal.aborted) setPages(result?.pages ?? []);
      } catch {
        if (!controller.signal.aborted) setPages([]);
      }
    }, 400);
    return () => {
      clearTimeout(timer);
      controller.abort();
    };
  }, [rfp.id, theme]);

  return (
    <nav aria-label="Table of contents" className="border-b border-stone-200 pb-7">
      <div className="flex items-baseline justify-between gap-2">
        <h3 className="text-[11px] font-bold uppercase tracking-[0.12em]">Table of Contents</h3>
        <span className="text-[11px] text-stone-500" role="status">
          {!pages ? "Calculating pages…" : pages.length === entries.length ? "PDF page" : "Page numbers unavailable"}
        </span>
      </div>
      <ol className="mt-3 space-y-1.5 text-[12.5px]">
        {entries.map(({ num, section, title, anchor }, index) => (
          <li key={anchor}>
            <a href={section ? `#section-${section.id}` : "#matrix"}
              className="flex items-baseline gap-2 text-stone-800 hover:underline">
              <span className="w-6 shrink-0 font-mono text-[11px] text-stone-500">{num}</span>
              <span className="min-w-0 font-medium">{title}</span>
              <span className="min-w-4 flex-1 border-b border-dotted border-stone-300" />
              <span className="shrink-0 tabular-nums">{pages?.length === entries.length ? pages[index] : null}</span>
            </a>
          </li>
        ))}
      </ol>
    </nav>
  );
}
