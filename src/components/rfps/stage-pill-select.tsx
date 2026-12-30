"use client";

import { useEffect, useRef, useState } from "react";
import { Check, ChevronDown } from "lucide-react";
import { RFP_STAGES, type RfpStage } from "@/db/schema";
import { RFP_STAGE_META } from "@/lib/rfps/types";

interface StagePillSelectProps {
  value: RfpStage;
  onChange: (stage: RfpStage) => void | Promise<void>;
  disabled?: boolean;
}

/**
 * Dossier-style status pill control: 8px colored dot, stage label, inset chevron,
 * and a clean floating menu to move an opportunity across stages.
 */
export function StagePillSelect({
  value,
  onChange,
  disabled = false,
}: StagePillSelectProps) {
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!open) return;
    function onPointerDown(event: MouseEvent) {
      if (rootRef.current && !rootRef.current.contains(event.target as Node)) {
        setOpen(false);
      }
    }
    function onKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }
    document.addEventListener("mousedown", onPointerDown);
    document.addEventListener("keydown", onKeyDown);
    return () => {
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const current = RFP_STAGE_META[value];

  return (
    <div ref={rootRef} className="relative inline-block">
      <button
        type="button"
        disabled={disabled}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`Status: ${current.label}`}
        onClick={() => setOpen((prev) => !prev)}
        className={`inline-flex h-9 items-center gap-[9px] rounded-full border bg-[var(--bg-card)] pr-3 pl-3.5 text-[13.5px] font-medium text-[var(--ink)] transition-colors disabled:opacity-60 ${
          open
            ? "border-[var(--primary)]"
            : "border-[var(--line-strong)] hover:border-[var(--ink)]/35"
        }`}
      >
        <span
          aria-hidden="true"
          className={`size-2 shrink-0 rounded-full ${current.dotClass}`}
        />
        <span>{current.label}</span>
        <ChevronDown
          aria-hidden="true"
          className={`size-3.5 shrink-0 text-[var(--muted)] transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open ? (
        <div
          role="menu"
          aria-label="Move this opportunity to"
          className="absolute top-11 right-0 z-30 w-52 rounded-xl border border-[var(--line-strong)] bg-[var(--bg-card)] p-1.5 shadow-xl"
        >
          <p className="px-2.5 pt-1.5 pb-1 text-[11px] font-medium text-[var(--muted)]">
            Move this opportunity to
          </p>
          {RFP_STAGES.map((stage) => {
            const meta = RFP_STAGE_META[stage];
            const selected = stage === value;
            return (
              <button
                key={stage}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                onClick={() => {
                  setOpen(false);
                  if (stage !== value) void onChange(stage);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[13px] transition-colors ${
                  selected
                    ? "bg-[var(--selected)] font-medium text-[var(--ink)]"
                    : "text-[var(--ink)] hover:bg-[var(--hover)]"
                }`}
              >
                <span className="flex items-center gap-2.5">
                  <span
                    aria-hidden="true"
                    className={`size-2 shrink-0 rounded-full ${meta.dotClass}`}
                  />
                  {meta.label}
                </span>
                {selected ? (
                  <Check aria-hidden="true" className="size-3.5 text-[var(--ink)]" />
                ) : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
