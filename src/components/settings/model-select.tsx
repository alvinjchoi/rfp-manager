"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { Check, ChevronDown, Search } from "lucide-react";

export interface ModelOption {
  id: string;
  label: string;
}

interface ModelSelectProps {
  id?: string;
  value: string;
  onChange: (modelId: string) => void;
  options: ModelOption[];
  placeholder?: string;
  groupLabel?: string;
}

/**
 * Dossier-style popover selector for LLM models: warm card surface,
 * rotating chevron, search filter, check mark, and custom model ID entry.
 */
export function ModelSelect({
  id = "llm-model-name",
  value,
  onChange,
  options,
  placeholder = "Select or type a model",
  groupLabel = "Available models",
}: ModelSelectProps) {
  const [open, setOpen] = useState(false);
  const [query, setQuery] = useState("");
  const rootRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (!open) return;
    const focusTimer = setTimeout(() => inputRef.current?.focus(), 0);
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
      clearTimeout(focusTimer);
      document.removeEventListener("mousedown", onPointerDown);
      document.removeEventListener("keydown", onKeyDown);
    };
  }, [open]);

  const trimmedQuery = query.trim();
  const filtered = useMemo(() => {
    if (!trimmedQuery) return options;
    const needle = trimmedQuery.toLowerCase();
    return options.filter(
      (opt) =>
        opt.id.toLowerCase().includes(needle) ||
        opt.label.toLowerCase().includes(needle),
    );
  }, [options, trimmedQuery]);

  const exactMatch = useMemo(
    () =>
      trimmedQuery
        ? options.some((opt) => opt.id.toLowerCase() === trimmedQuery.toLowerCase())
        : true,
    [options, trimmedQuery],
  );

  const selectedOption = options.find((opt) => opt.id === value);

  function selectModel(nextId: string) {
    onChange(nextId);
    setQuery("");
    setOpen(false);
  }

  return (
    <div ref={rootRef} className="relative w-full">
      <button
        id={id}
        type="button"
        aria-haspopup="listbox"
        aria-expanded={open}
        onClick={() => {
          setQuery("");
          setOpen((prev) => !prev);
        }}
        className={`flex h-10 w-full items-center justify-between gap-2 rounded-lg border bg-[var(--bg-card)] px-3 text-left text-sm transition-colors ${
          open
            ? "border-[var(--primary)]"
            : "border-[var(--line-strong)] hover:border-[var(--ink)]/35"
        }`}
      >
        <span
          className={`min-w-0 truncate font-mono text-[13px] ${
            value ? "text-[var(--ink)]" : "text-[var(--muted)]"
          }`}
        >
          {value ? (selectedOption?.label ?? value) : placeholder}
        </span>
        <ChevronDown
          aria-hidden="true"
          className={`size-4 shrink-0 text-[var(--muted)] transition-transform ${
            open ? "rotate-180" : ""
          }`}
        />
      </button>

      {open ? (
        <div
          role="listbox"
          aria-label={groupLabel}
          className="absolute top-11.5 left-0 z-30 w-full rounded-xl border border-[var(--line-strong)] bg-[var(--bg-card)] p-1.5 shadow-xl"
        >
          <div className="relative mb-1 border-b border-[var(--line)] pb-1.5">
            <Search
              aria-hidden="true"
              className="pointer-events-none absolute top-2.5 left-2.5 size-3.5 text-[var(--muted)]"
            />
            <input
              ref={inputRef}
              type="text"
              value={query}
              onChange={(event) => setQuery(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === "Enter") {
                  event.preventDefault();
                  const exact = options.find(
                    (opt) => opt.id.toLowerCase() === trimmedQuery.toLowerCase(),
                  );
                  if (exact) {
                    selectModel(exact.id);
                  } else if (filtered.length === 1) {
                    selectModel(filtered[0]!.id);
                  } else if (trimmedQuery) {
                    selectModel(trimmedQuery);
                  }
                }
              }}
              placeholder="Search models or type a custom ID…"
              className="w-full rounded-lg bg-[var(--bg-surface)] py-1.5 pr-2.5 pl-8 font-mono text-[12.5px] text-[var(--ink)] placeholder:font-sans placeholder:text-[var(--muted)] focus:outline-none"
            />
          </div>

          <p className="px-2.5 pt-1 pb-1 text-[11px] font-medium text-[var(--muted)]">
            {groupLabel}
            {options.length > 0 ? ` · ${filtered.length}` : ""}
          </p>

          <div className="max-h-60 overflow-y-auto">
            {trimmedQuery && !exactMatch ? (
              <button
                type="button"
                role="option"
                aria-selected={value === trimmedQuery}
                onClick={() => selectModel(trimmedQuery)}
                className="flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-2 text-left text-[12.5px] text-[var(--ink)] transition-colors hover:bg-[var(--hover)]"
              >
                <span className="truncate">
                  Use custom:{" "}
                  <span className="font-mono font-medium">{trimmedQuery}</span>
                </span>
              </button>
            ) : null}

            {filtered.length > 0 ? (
              filtered.map((item) => {
                const selected = item.id === value;
                return (
                  <button
                    key={item.id}
                    type="button"
                    role="option"
                    aria-selected={selected}
                    onClick={() => selectModel(item.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-lg px-2.5 py-1.5 text-left text-[12.5px] transition-colors ${
                      selected
                        ? "bg-[var(--selected)] font-medium text-[var(--ink)]"
                        : "text-[var(--ink)] hover:bg-[var(--hover)]"
                    }`}
                  >
                    <span className="min-w-0 truncate font-mono">
                      {item.label}
                    </span>
                    {selected ? (
                      <Check
                        aria-hidden="true"
                        className="size-3.5 shrink-0 text-[var(--ink)]"
                      />
                    ) : null}
                  </button>
                );
              })
            ) : !trimmedQuery ? (
              <p className="px-2.5 py-3 text-center text-xs text-[var(--muted)]">
                Type a model ID above or click Fetch Models.
              </p>
            ) : (
              <p className="px-2.5 py-2 text-xs text-[var(--muted)]">
                No matching models in list.
              </p>
            )}
          </div>
        </div>
      ) : null}
    </div>
  );
}
