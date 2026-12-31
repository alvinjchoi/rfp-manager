"use client";

import {
  closestCenter,
  DndContext,
  DragOverlay,
  MouseSensor,
  pointerWithin,
  rectIntersection,
  TouchSensor,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragStartEvent,
  type UniqueIdentifier,
} from "@dnd-kit/core";
import {
  arrayMove,
  SortableContext,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import {
  ArrowDown,
  ArrowUp,
  ExternalLink,
  List,
  MoreHorizontal,
  Trash2,
} from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { RFP_STAGES, type RfpStage } from "@/db/schema";
import { emptyMatchLabel } from "@/lib/intake/status";
import { RFP_STAGE_META, type RfpListItem } from "@/lib/rfps/types";

const FOLDED_STAGES: readonly RfpStage[] = ["won", "lost"];

const EMPTY_LANE_TEXT: Record<RfpStage, string> = {
  intake: "Drop a card here to move it back to intake.",
  go_no_go: "Drop a card here to qualify it.",
  drafting: "Drop a card here to start drafting.",
  review: "Drop a card here when ready for review.",
  submitted: "Drop a card here once submitted.",
  won: "Drop a card here when you win.",
  lost: "Drop a card here if lost or passed.",
};

function getHostname(url: string | null): string | null {
  if (!url) return null;
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return null;
  }
}

function getCardActionLabel(item: RfpListItem): string {
  if (!item.requirementsTotal && item.stage === "drafting") return "Review source";
  const custom = item.nextAction?.trim();
  if (custom && custom.length <= 16 && custom.split(/\s+/).length <= 3) {
    return custom;
  }
  switch (item.stage) {
    case "drafting":
      return "Finish draft";
    case "review":
      return item.docsReady ? "Mark as sent" : "Review draft";
    case "submitted":
      return "Track status";
    case "won":
      return "Kick off";
    case "lost":
      return "View notes";
    case "go_no_go":
      return item.requirementsTotal > 0 ? "Make call" : "Check link";
    case "intake":
    default:
      return item.requirementsTotal > 0 ? "Review fit" : "Check link";
  }
}

function formatDueFlag(dueDate: string | null): { text: string; soon: boolean } | null {
  if (!dueDate) return null;
  const parsed = Date.parse(`${dueDate}T23:59:59`);
  if (!Number.isFinite(parsed)) {
    return { text: `Due ${dueDate}`, soon: false };
  }
  const daysLeft = Math.ceil((parsed - Date.now()) / 86_400_000);
  if (daysLeft < 0) return { text: `Past due · ${dueDate}`, soon: true };
  if (daysLeft === 0) return { text: `Due today · ${dueDate}`, soon: true };
  if (daysLeft <= 14) return { text: `Due in ${daysLeft}d · ${dueDate}`, soon: true };
  return { text: `Due ${dueDate}`, soon: false };
}

function formatShortUpdated(ts: number): string {
  const diffDays = Math.floor((Date.now() - ts) / 86_400_000);
  if (diffDays <= 0) return "Today";
  if (diffDays === 1) return "1d ago";
  if (diffDays < 7) return `${diffDays}d ago`;
  return new Date(ts).toLocaleDateString("en-US", {
    month: "short",
    day: "numeric",
  });
}

function SmallMatchRing({ covered, total }: { covered: number; total: number }) {
  if (total === 0) return null;
  const ratio = Math.min(1, Math.max(0, covered / total));
  const r = 6;
  const c = 2 * Math.PI * r;
  const offset = c * (1 - ratio);

  return (
    <span
      title={`${covered} of ${total} requirements covered`}
      className="inline-flex shrink-0 items-center gap-1 rounded-full border border-[var(--line-strong)] bg-[var(--bg-surface)] px-1.5 py-0.5 text-[11px] font-medium tabular-nums text-[var(--ink)]"
    >
      <svg className="size-3 -rotate-90" viewBox="0 0 16 16" aria-hidden="true">
        <circle
          cx="8"
          cy="8"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          className="opacity-15"
        />
        <circle
          cx="8"
          cy="8"
          r={r}
          fill="none"
          stroke="currentColor"
          strokeWidth="2"
          strokeDasharray={c}
          strokeDashoffset={offset}
          strokeLinecap="round"
        />
      </svg>
      <span>
        {covered}/{total}
      </span>
    </span>
  );
}

export interface RfpBoardProps {
  rows: RfpListItem[];
  highlightStage?: RfpStage | null;
  onMoveStage: (id: string, to: RfpStage) => void;
  onReorderStage: (stage: RfpStage, orderedIds: string[]) => void;
  onQuickEdit: (id: string) => void;
  onDelete: (id: string) => void;
}

/**
 * Dossier-matched Kanban board: shows every stage column side-by-side, folds
 * closed stages (Won/Lost) into 52px vertical lanes on the right, highlights
 * the sidebar-selected lane, and supports drag-and-drop plus keyboard moves.
 */
export function RfpBoard({
  rows,
  highlightStage = null,
  onMoveStage,
  onReorderStage,
  onQuickEdit,
  onDelete,
}: RfpBoardProps) {
  const [picked, setPicked] = useState<RfpStage | null>(highlightStage);
  const [prevHighlight, setPrevHighlight] = useState<RfpStage | null>(highlightStage);
  if (highlightStage !== prevHighlight) {
    setPrevHighlight(highlightStage);
    setPicked(highlightStage);
  }

  useEffect(() => {
    if (!picked) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setPicked(null);
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [picked]);

  const [openedClosed, setOpenedClosed] = useState<RfpStage[]>([]);
  const [dragging, setDragging] = useState<RfpListItem | null>(null);
  const [menuOpenId, setMenuOpenId] = useState<string | null>(null);
  const draggedAt = useRef(0);

  const isFolded = (stage: RfpStage) =>
    FOLDED_STAGES.includes(stage) &&
    highlightStage !== stage &&
    !openedClosed.includes(stage);

  const sensors = useSensors(
    useSensor(MouseSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 250, tolerance: 8 } }),
  );

  const columnOf = new Map(rows.map((row) => [row.id, row.stage]));
  const columnLabel = (id: UniqueIdentifier) => {
    const stage = columnOf.get(String(id)) ?? (id as RfpStage);
    return RFP_STAGE_META[stage]?.label ?? String(id);
  };

  const collisions: CollisionDetection = ({ droppableContainers, ...args }) => {
    const columns = droppableContainers.filter(({ id }) => !columnOf.has(String(id)));
    const [column] = [
      ...pointerWithin({ ...args, droppableContainers: columns }),
      ...rectIntersection({ ...args, droppableContainers: columns }),
    ];
    if (!column) return [];
    const cards = droppableContainers.filter(
      ({ id }) => columnOf.get(String(id)) === column.id,
    );
    return cards.length > 0
      ? closestCenter({ ...args, droppableContainers: cards })
      : [column];
  };

  const itemsIn = (stage: RfpStage) => rows.filter((row) => row.stage === stage);

  const placeWithin = (row: RfpListItem, targetIndex: number) => {
    const cards = itemsIn(row.stage);
    const fromIndex = cards.findIndex((c) => c.id === row.id);
    if (fromIndex < 0 || targetIndex < 0 || targetIndex >= cards.length || targetIndex === fromIndex) {
      return;
    }
    const nextOrder = arrayMove(cards, fromIndex, targetIndex).map((c) => c.id);
    onReorderStage(row.stage, nextOrder);
  };

  const handleDragStart = ({ active }: DragStartEvent) => {
    setMenuOpenId(null);
    setDragging(rows.find((r) => r.id === active.id) ?? null);
  };

  const handleDragEnd = ({ active, over }: DragEndEvent) => {
    draggedAt.current = Date.now();
    setDragging(null);
    const row = rows.find((r) => r.id === active.id);
    if (!row || !over) return;
    const targetStage = columnOf.get(String(over.id)) ?? (over.id as RfpStage);
    if (targetStage !== row.stage) {
      onMoveStage(row.id, targetStage);
    } else {
      const cards = itemsIn(targetStage);
      const targetIndex = cards.findIndex((c) => c.id === over.id);
      if (targetIndex >= 0) placeWithin(row, targetIndex);
    }
  };

  return (
    <DndContext
      id="rfps-board"
      sensors={sensors}
      collisionDetection={collisions}
      onDragStart={handleDragStart}
      onDragEnd={handleDragEnd}
      onDragCancel={() => setDragging(null)}
      accessibility={{
        announcements: {
          onDragStart: ({ active }) =>
            `Picked up ${rows.find((r) => r.id === active.id)?.title ?? "card"}.`,
          onDragOver: ({ over }) =>
            over ? `Over ${columnLabel(over.id)}.` : "Not over a column.",
          onDragEnd: ({ over }) =>
            over ? `Dropped on ${columnLabel(over.id)}.` : "Dropped back where it was.",
          onDragCancel: () => "Moving cancelled.",
        },
      }}
    >
      <div className="relative min-h-0 flex-1 overflow-x-auto overflow-y-hidden pt-1 pb-2">
        <div className="flex h-full min-w-full items-stretch gap-3">
          {RFP_STAGES.map((stage) => {
            const cards = itemsIn(stage);
            if (isFolded(stage)) {
              return (
                <FoldedColumn
                  key={stage}
                  stage={stage}
                  count={cards.length}
                  onOpen={() => setOpenedClosed((prev) => [...prev, stage])}
                />
              );
            }
            return (
              <BoardColumn
                key={stage}
                stage={stage}
                count={cards.length}
                picked={picked === stage}
                items={cards.map((c) => c.id)}
              >
                {cards.map((row, index) => (
                  <BoardCard
                    key={row.id}
                    row={row}
                    dimmed={dragging?.id === row.id}
                    menuOpen={menuOpenId === row.id}
                    onToggleMenu={() =>
                      setMenuOpenId((prev) => (prev === row.id ? null : row.id))
                    }
                    onCloseMenu={() => setMenuOpenId(null)}
                    onOpen={(event) => {
                      if (Date.now() - draggedAt.current < 300) {
                        event.preventDefault();
                      }
                    }}
                    onMove={(to) => {
                      setMenuOpenId(null);
                      onMoveStage(row.id, to);
                    }}
                    onReorder={(direction) => {
                      setMenuOpenId(null);
                      placeWithin(row, index + (direction === "up" ? -1 : 1));
                    }}
                    canMoveUp={index > 0}
                    canMoveDown={index < cards.length - 1}
                    onQuickEdit={() => {
                      setMenuOpenId(null);
                      onQuickEdit(row.id);
                    }}
                    onDelete={() => {
                      setMenuOpenId(null);
                      onDelete(row.id);
                    }}
                  />
                ))}
              </BoardColumn>
            );
          })}
        </div>
      </div>
      <DragOverlay dropAnimation={null}>
        {dragging ? <CardFace row={dragging} lifted /> : null}
      </DragOverlay>
    </DndContext>
  );
}

function FoldedColumn({
  stage,
  count,
  onOpen,
}: {
  stage: RfpStage;
  count: number;
  onOpen: () => void;
}) {
  const { setNodeRef, isOver } = useDroppable({ id: stage });
  const meta = RFP_STAGE_META[stage];
  return (
    <section
      ref={setNodeRef}
      aria-label={`${meta.label}, folded`}
      className={`flex w-[52px] flex-none rounded-xl transition-colors ${
        isOver ? "bg-[var(--selected)]" : "bg-[var(--bg-sidebar)]/70"
      }`}
    >
      <button
        type="button"
        onClick={onOpen}
        title={`Open ${meta.label}`}
        className="flex w-full flex-col items-center gap-2 rounded-xl px-1 pt-4 pb-3 transition-colors hover:bg-[var(--hover)]"
      >
        <span className="sr-only">Open</span>
        <span className={`size-2 shrink-0 rounded-full ${meta.dotClass}`} />
        <span className="text-xs tabular-nums text-[var(--muted)]">{count}</span>
        <span className="text-[13px] font-medium text-[var(--ink)] [writing-mode:vertical-rl]">
          {meta.label}
        </span>
      </button>
    </section>
  );
}

function BoardColumn({
  stage,
  count,
  picked,
  items,
  children,
}: {
  stage: RfpStage;
  count: number;
  picked: boolean;
  items: string[];
  children: ReactNode;
}) {
  const { setNodeRef, isOver, over } = useDroppable({ id: stage });
  const meta = RFP_STAGE_META[stage];
  const headingId = `board-${stage}`;
  const dropping = isOver || (over !== null && items.includes(String(over.id)));
  const listHref = `/rfps?stage=${stage}&view=list`;

  return (
    <section
      ref={setNodeRef}
      aria-labelledby={headingId}
      aria-current={picked ? "true" : undefined}
      style={picked && !dropping ? { outlineColor: meta.color } : undefined}
      className={`flex min-h-0 min-w-[232px] flex-[1_1_0px] flex-col gap-2.5 rounded-xl p-3 outline-[1.5px] -outline-offset-2 transition-colors ${
        dropping
          ? "bg-[var(--selected)] outline-dashed outline-[var(--line-strong)]"
          : picked
            ? "bg-[var(--selected)] outline-solid"
            : "bg-[var(--bg-sidebar)]/65 outline-transparent"
      }`}
    >
      <div className="flex flex-col gap-0.5 px-1 pt-0.5 pb-0.5">
        <div className="flex items-center gap-2">
          <h2 id={headingId} className="flex flex-1 items-center gap-2">
            <span className={`size-2 shrink-0 rounded-full ${meta.dotClass}`} />
            <span className="flex-1 text-[13px] font-semibold text-[var(--ink)]">
              {meta.label}
            </span>
            <span className="text-xs tabular-nums text-[var(--muted)]">
              {count}
            </span>
          </h2>
          <Link
            href={listHref}
            aria-label={`${meta.label} as a list`}
            title="Open as a list"
            className="grid size-6 place-items-center rounded-[6px] text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
          >
            <List className="size-3.5" aria-hidden="true" />
          </Link>
        </div>
        {picked ? (
          <p className="text-[11px] text-[var(--muted)]">
            Opened from sidebar ·{" "}
            <Link
              href={listHref}
              className="text-[var(--ink)] underline underline-offset-2"
            >
              show only {meta.label}
            </Link>
          </p>
        ) : null}
      </div>

      {count > 0 ? (
        <SortableContext items={items} strategy={verticalListSortingStrategy}>
          <ul className="-mx-3 -mt-1 -mb-3 flex min-h-0 flex-1 flex-col gap-2.5 overflow-y-auto px-3 pt-1 pb-3">
            {children}
          </ul>
        </SortableContext>
      ) : (
        <p className="px-2.5 py-5 text-center text-xs text-pretty text-[var(--muted)]">
          {EMPTY_LANE_TEXT[stage]}
        </p>
      )}
    </section>
  );
}

function BoardCard({
  row,
  dimmed,
  menuOpen,
  onToggleMenu,
  onCloseMenu,
  onOpen,
  onMove,
  onReorder,
  canMoveUp,
  canMoveDown,
  onQuickEdit,
  onDelete,
}: {
  row: RfpListItem;
  dimmed: boolean;
  menuOpen: boolean;
  onToggleMenu: () => void;
  onCloseMenu: () => void;
  onOpen: (event: React.MouseEvent) => void;
  onMove: (to: RfpStage) => void;
  onReorder: (direction: "up" | "down") => void;
  canMoveUp: boolean;
  canMoveDown: boolean;
  onQuickEdit: () => void;
  onDelete: () => void;
}) {
  const { setNodeRef, listeners, transform, transition } = useSortable({
    id: row.id,
  });
  const menuRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!menuOpen) return;
    function onPointerDown(event: MouseEvent) {
      if (menuRef.current && !menuRef.current.contains(event.target as Node)) {
        onCloseMenu();
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") onCloseMenu();
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [menuOpen, onCloseMenu]);

  const stay = (event: React.SyntheticEvent) => event.stopPropagation();

  return (
    <li
      ref={setNodeRef}
      {...listeners}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      className={`relative touch-manipulation ${dimmed ? "opacity-40" : ""}`}
    >
      <CardFace row={row} onOpen={onOpen} />
      <div
        ref={menuRef}
        className="absolute top-2.5 right-2 z-20"
        onMouseDown={stay}
        onTouchStart={stay}
        onKeyDown={stay}
      >
        <button
          type="button"
          onClick={onToggleMenu}
          aria-label={`Actions for ${row.title}`}
          aria-expanded={menuOpen}
          className="grid size-6 place-items-center rounded-md text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
        >
          <MoreHorizontal className="size-3.5" />
        </button>

        {menuOpen ? (
          <div className="absolute top-7 right-0 z-30 w-44 rounded-xl border border-[var(--line-strong)] bg-[var(--bg-card)] p-1 text-left shadow-xl">
            <Link
              href={`/rfps/${row.id}`}
              onClick={onCloseMenu}
              className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-xs font-medium text-[var(--ink)] hover:bg-[var(--hover)]"
            >
              Open workspace
            </Link>
            <button
              type="button"
              onClick={onQuickEdit}
              className="flex w-full items-center rounded-lg px-2.5 py-1.5 text-xs text-[var(--ink)] hover:bg-[var(--hover)]"
            >
              Quick edit details
            </button>
            {row.sourceUrl ? (
              <a
                href={row.sourceUrl}
                target="_blank"
                rel="noreferrer"
                className="flex w-full items-center justify-between rounded-lg px-2.5 py-1.5 text-xs text-[var(--ink)] hover:bg-[var(--hover)]"
              >
                <span>Open source link</span>
                <ExternalLink className="size-3" />
              </a>
            ) : null}
            {canMoveUp || canMoveDown ? (
              <>
                <div className="my-1 border-t border-[var(--line)]" />
                {canMoveUp ? (
                  <button
                    type="button"
                    onClick={() => onReorder("up")}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1 text-xs text-[var(--ink)] hover:bg-[var(--hover)]"
                  >
                    <ArrowUp className="size-3 text-[var(--muted)]" />
                    <span>Move up</span>
                  </button>
                ) : null}
                {canMoveDown ? (
                  <button
                    type="button"
                    onClick={() => onReorder("down")}
                    className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1 text-xs text-[var(--ink)] hover:bg-[var(--hover)]"
                  >
                    <ArrowDown className="size-3 text-[var(--muted)]" />
                    <span>Move down</span>
                  </button>
                ) : null}
              </>
            ) : null}
            <div className="my-1 border-t border-[var(--line)]" />
            <p className="px-2.5 py-1 text-[10.5px] font-medium text-[var(--muted)]">
              Move to…
            </p>
            {RFP_STAGES.filter((s) => s !== row.stage).map((target) => (
              <button
                key={target}
                type="button"
                onClick={() => onMove(target)}
                className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1 text-xs text-[var(--ink)] hover:bg-[var(--hover)]"
              >
                <span
                  className={`size-1.5 rounded-full ${RFP_STAGE_META[target].dotClass}`}
                />
                <span>{RFP_STAGE_META[target].label}</span>
              </button>
            ))}
            <div className="my-1 border-t border-[var(--line)]" />
            <button
              type="button"
              onClick={onDelete}
              className="flex w-full items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs text-red-600 hover:bg-red-50 dark:text-red-400 dark:hover:bg-red-950/50"
            >
              <Trash2 className="size-3" />
              <span>Delete</span>
            </button>
          </div>
        ) : null}
      </div>
    </li>
  );
}

function CardFace({
  row,
  lifted = false,
  onOpen,
}: {
  row: RfpListItem;
  lifted?: boolean;
  onOpen?: (event: React.MouseEvent) => void;
}) {
  const issuerLabel = row.issuer || getHostname(row.sourceUrl) || "No issuer";
  const dueFlag = formatDueFlag(row.dueDate);
  const actionLabel = getCardActionLabel(row);
  const stay = (event: React.SyntheticEvent) => event.stopPropagation();

  return (
    <div
      className={`group flex cursor-grab flex-col gap-1 rounded-[10px] border border-[var(--line)] bg-[var(--bg-card)] px-3.5 pt-3 pb-2.5 shadow-sm transition-colors hover:border-[var(--line-strong)] ${
        lifted ? "cursor-grabbing shadow-xl" : ""
      }`}
    >
      <p className="flex min-h-[22px] items-center gap-2 pr-6 text-[11.5px] text-[var(--muted)]">
        <span className="min-w-0 flex-1 truncate">{issuerLabel}</span>
        {row.requirementsTotal ? (
          <SmallMatchRing covered={row.requirementsCovered} total={row.requirementsTotal} />
        ) : (
          <span title={row.fetchNote ?? undefined}>{emptyMatchLabel(row.fetchStatus)}</span>
        )}
      </p>

      <Link
        href={`/rfps/${row.id}`}
        onClick={onOpen}
        draggable={false}
        className="text-[14px] leading-[1.35] font-medium text-pretty text-[var(--ink)] after:absolute after:inset-0 after:rounded-[10px] focus-visible:outline-none focus-visible:after:outline-2 focus-visible:after:outline-offset-2 focus-visible:after:outline-[var(--primary)]"
      >
        {row.title}
      </Link>

      {row.region ? (
        <p className="text-[11.5px] text-[var(--muted)]">{row.region}</p>
      ) : null}

      <div className="mt-1.5 flex flex-col gap-1.5 border-t border-[var(--line)] pt-2 text-[11.5px]">
        {dueFlag ? (
          <span
            className={
              dueFlag.soon
                ? "font-medium text-amber-600 dark:text-amber-400"
                : "text-[var(--muted)]"
            }
          >
            {dueFlag.text}
          </span>
        ) : null}
        {row.requirementsTotal === 0 && row.stage === "drafting" ? (
          <span className="text-[var(--muted)]">
            No requirements · tracking only
          </span>
        ) : null}
        <div className="flex min-h-7 items-center gap-2">
          <Link
            href={`/rfps/${row.id}`}
            onMouseDown={stay}
            onTouchStart={stay}
            onKeyDown={stay}
            draggable={false}
            className="relative z-10 inline-flex flex-none items-center rounded-[7px] border border-[var(--line-strong)] bg-[var(--bg-card)] px-2.5 py-1 text-[11.5px] font-medium text-[var(--ink)] hover:bg-[var(--hover)]"
          >
            {actionLabel}
          </Link>
          <span className="ml-auto flex-none tabular-nums text-[var(--muted)]">
            {formatShortUpdated(row.updatedAt)}
          </span>
        </div>
      </div>
    </div>
  );
}
