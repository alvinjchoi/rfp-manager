import { AttachmentsLibrary } from "@/components/profile/attachments-library";
import { FactsWorkspace } from "@/components/profile/facts-workspace";
import { FACT_CATEGORIES, type FactCategory } from "@/db/schema";
import { listLibraryAttachments } from "@/lib/attachments/repository";
import { getFactStats, listFacts } from "@/lib/facts/repository";

export const dynamic = "force-dynamic";

function parseCategory(value: string | string[] | undefined): FactCategory | "all" {
  const raw = Array.isArray(value) ? value[0] : value;
  if (raw && (FACT_CATEGORIES as readonly string[]).includes(raw)) {
    return raw as FactCategory;
  }
  return "all";
}

export default async function ProfilePage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const params = await searchParams;
  const initialCategory = parseCategory(params.category);
  const facts = listFacts(
    initialCategory === "all" ? {} : { category: initialCategory },
  );
  const stats = getFactStats();
  const attachments = listLibraryAttachments();

  return (
    <div className="max-w-5xl">
      <FactsWorkspace
        key={initialCategory}
        initialFacts={facts}
        initialStats={stats}
        initialCategory={initialCategory}
      />
      <AttachmentsLibrary initialAttachments={attachments} />
    </div>
  );
}
