"use client";

import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useState, useSyncExternalStore } from "react";
import {
  BookOpen,
  Briefcase,
  ChevronDown,
  ChevronRight,
  FileBadge2,
  FileText,
  Home,
  Menu,
  Moon,
  PanelLeftClose,
  PanelLeftOpen,
  Plus,
  Search,
  Settings,
  ShieldCheck,
  Sun,
  UserRound,
  X,
} from "lucide-react";
import type { RfpStage } from "@/db/schema";
import type { SidebarCounts } from "@/lib/navigation/counts";

const STAGE_ITEMS: Array<{
  stage: RfpStage;
  label: string;
  dotClass: string;
}> = [
  { stage: "intake", label: "Intake", dotClass: "bg-stone-400" },
  { stage: "go_no_go", label: "Go / No-Go", dotClass: "bg-sky-500" },
  { stage: "drafting", label: "Drafting", dotClass: "bg-violet-500" },
  { stage: "review", label: "Review", dotClass: "bg-amber-500" },
  { stage: "submitted", label: "Submitted", dotClass: "bg-teal-500" },
  { stage: "won", label: "Won", dotClass: "bg-emerald-500" },
  { stage: "lost", label: "Lost", dotClass: "bg-stone-500" },
];

const PROFILE_SUBPAGES = [
  { label: "Certifications", href: "/profile?category=certification", key: "certification" as const, icon: FileBadge2 },
  { label: "Security", href: "/profile?category=security", key: "security" as const, icon: ShieldCheck },
  { label: "Case Studies", href: "/profile?category=case_study", key: "case_study" as const, icon: Briefcase },
  { label: "Boilerplate", href: "/profile?category=boilerplate", key: "boilerplate" as const, icon: FileText },
];

const JUMP_ITEMS = [
  { label: "Dashboard", group: "Main", href: "/" },
  { label: "New RFP", group: "Actions", href: "/rfps?new=1" },
  { label: "All Opportunities", group: "Track", href: "/rfps" },
  ...STAGE_ITEMS.map((item) => ({
    label: `Stage: ${item.label}`,
    group: "Track",
    href: `/rfps?stage=${item.stage}`,
  })),
  { label: "Master Profile (All Facts)", group: "Knowledge Base", href: "/profile" },
  ...PROFILE_SUBPAGES.map((item) => ({
    label: `Profile: ${item.label}`,
    group: "Knowledge Base",
    href: item.href,
  })),
  { label: "Settings", group: "Workspace", href: "/settings" },
];

const SIDEBAR_EVENT = "rfp-sidebar-change";
const THEME_EVENT = "rfp-theme-change";

function subscribeEvent(eventName: string) {
  return (callback: () => void) => {
    window.addEventListener(eventName, callback);
    window.addEventListener("storage", callback);
    return () => {
      window.removeEventListener(eventName, callback);
      window.removeEventListener("storage", callback);
    };
  };
}

const subscribeSidebar = subscribeEvent(SIDEBAR_EVENT);
const subscribeTheme = subscribeEvent(THEME_EVENT);

function getCollapsedSnapshot(): boolean {
  try {
    return window.localStorage.getItem("rfp_sidebar_collapsed") === "1";
  } catch {
    return false;
  }
}

function getDarkSnapshot(): boolean {
  return document.documentElement.classList.contains("dark");
}

interface AppShellProps {
  children: React.ReactNode;
  counts: SidebarCounts;
}

export function AppShell({ children, counts }: AppShellProps) {
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const router = useRouter();

  const collapsed = useSyncExternalStore(
    subscribeSidebar,
    getCollapsedSnapshot,
    () => false,
  );
  const isDark = useSyncExternalStore(subscribeTheme, getDarkSnapshot, () => false);
  const [mobileOpen, setMobileOpen] = useState(false);
  const [stagesOpen, setStagesOpen] = useState(true);
  const [profileOpen, setProfileOpen] = useState(true);
  const [jumpOpen, setJumpOpen] = useState(false);
  const [jumpQuery, setJumpQuery] = useState("");
  const [expandedDetailPath, setExpandedDetailPath] = useState<string | null>(null);

  useEffect(() => {
    function onKeyDown(event: KeyboardEvent) {
      if ((event.metaKey || event.ctrlKey) && event.key.toLowerCase() === "k") {
        event.preventDefault();
        setJumpOpen((prev) => !prev);
      } else if (event.key === "Escape") {
        setJumpOpen(false);
        setMobileOpen(false);
      }
    }
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, []);

  const isDetailRoute = /^\/rfps\/[^/]+$/.test(pathname);
  const effectiveCollapsed = isDetailRoute
    ? expandedDetailPath !== pathname
    : collapsed;

  function toggleCollapsed() {
    if (isDetailRoute) {
      setExpandedDetailPath((prev) => (prev === pathname ? null : pathname));
      return;
    }
    const next = !collapsed;
    try {
      window.localStorage.setItem("rfp_sidebar_collapsed", next ? "1" : "0");
    } catch {
      // Ignore storage failures.
    }
    window.dispatchEvent(new Event(SIDEBAR_EVENT));
  }

  function toggleDarkMode() {
    const next = !isDark;
    document.documentElement.classList.toggle("dark", next);
    try {
      window.localStorage.setItem("rfp_theme", next ? "dark" : "light");
    } catch {
      // Ignore storage failures.
    }
    window.dispatchEvent(new Event(THEME_EVENT));
  }

  const activeStage = pathname === "/rfps" ? searchParams.get("stage") : null;
  const activeCategory = pathname === "/profile" ? searchParams.get("category") : null;
  const verifiedRatio =
    counts.factsTotal > 0
      ? Math.round((counts.factsVerified / counts.factsTotal) * 100)
      : 0;

  const filteredJumpItems = useMemo(() => {
    const q = jumpQuery.trim().toLowerCase();
    if (!q) return JUMP_ITEMS;
    return JUMP_ITEMS.filter(
      (item) =>
        item.label.toLowerCase().includes(q) ||
        item.group.toLowerCase().includes(q),
    );
  }, [jumpQuery]);

  function renderSidebarContent(isMobile: boolean) {
    const compact = effectiveCollapsed && !isMobile;

    return (
      <div className="flex h-full flex-col">
        {/* Header / Wordmark */}
        <div
          className={`flex items-center px-3 pt-4 pb-3 ${compact ? "justify-center" : "justify-between"}`}
        >
          <Link
            href="/"
            onClick={() => setMobileOpen(false)}
            className="flex min-w-0 items-center gap-2.5 text-[var(--ink)] no-underline"
          >
            <div className="grid size-7 shrink-0 place-items-center rounded-[7px] bg-[var(--primary)] font-serif text-sm font-bold text-[var(--on-primary)]">
              R
            </div>
            {!compact ? (
              <span className="truncate font-serif text-[17px] font-semibold tracking-tight">
                RFP Manager
              </span>
            ) : null}
          </Link>

          {isMobile ? (
            <button
              type="button"
              onClick={() => setMobileOpen(false)}
              className="grid size-7 shrink-0 place-items-center rounded-md text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
              aria-label="Close menu"
            >
              <X className="h-4 w-4" />
            </button>
          ) : !compact ? (
            <button
              type="button"
              onClick={toggleCollapsed}
              className="grid size-7 shrink-0 place-items-center rounded-md text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
              aria-label="Collapse sidebar"
            >
              <PanelLeftClose className="h-4 w-4" />
            </button>
          ) : null}
        </div>

        {compact ? (
          <div className="flex justify-center pb-2">
            <button
              type="button"
              onClick={toggleCollapsed}
              className="grid size-7 place-items-center rounded-md text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
              aria-label="Expand sidebar"
            >
              <PanelLeftOpen className="h-4 w-4" />
            </button>
          </div>
        ) : null}

        {/* Jump to & New RFP */}
        <div className="space-y-2 px-3 pb-3">
          <button
            type="button"
            onClick={() => {
              setJumpQuery("");
              setJumpOpen(true);
            }}
            className={`flex h-[34px] w-full items-center gap-2 rounded-[8px] border border-[var(--line)] bg-[var(--bg-surface)] text-[13.5px] text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)] ${
              compact ? "justify-center px-0" : "px-2.5"
            }`}
            aria-label="Jump to"
          >
            <Search className="h-3.5 w-3.5 shrink-0" />
            {!compact ? (
              <>
                <span className="flex-1 text-left">Jump to…</span>
                <kbd className="rounded border border-[var(--line)] bg-[var(--bg-card)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                  ⌘K
                </kbd>
              </>
            ) : null}
          </button>

          <Link
            href="/rfps?new=1"
            onClick={() => setMobileOpen(false)}
            className={`flex h-[34px] w-full items-center gap-1.5 rounded-[8px] bg-[var(--primary)] text-sm font-semibold text-[var(--on-primary)] transition-colors hover:bg-[var(--primary-hover)] ${
              compact ? "justify-center px-0" : "px-3"
            }`}
            aria-label="New RFP"
          >
            <Plus className="h-4 w-4 shrink-0" />
            {!compact ? <span>New RFP</span> : null}
          </Link>
        </div>

        {/* Main navigation */}
        <nav
          aria-label="Main"
          className="flex-1 space-y-5 overflow-y-auto px-3 py-1"
        >
          {/* Dashboard */}
          <div>
            <Link
              href="/"
              onClick={() => setMobileOpen(false)}
              className={`flex h-[34px] items-center gap-2 rounded-[8px] px-2.5 text-sm transition-colors ${
                pathname === "/"
                  ? "bg-[var(--selected)] font-medium text-[var(--ink)]"
                  : "text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
              } ${compact ? "justify-center px-0" : ""}`}
              title={compact ? "Dashboard" : undefined}
            >
              <Home className="h-4 w-4 shrink-0" />
              {!compact ? <span>Dashboard</span> : null}
            </Link>
          </div>

          {/* Track group */}
          <div className="space-y-1">
            {!compact ? (
              <p className="px-2.5 pb-1 text-[11.5px] font-medium text-[var(--muted)]">
                Track
              </p>
            ) : null}

            <div className="relative flex items-center">
              <Link
                href="/rfps"
                onClick={() => setMobileOpen(false)}
                className={`flex h-[34px] flex-1 items-center gap-2 rounded-[8px] px-2.5 text-sm transition-colors ${
                  pathname === "/rfps" && !activeStage
                    ? "bg-[var(--selected)] font-medium text-[var(--ink)]"
                    : pathname === "/rfps"
                      ? "font-medium text-[var(--ink)] hover:bg-[var(--hover)]"
                      : "text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                } ${compact ? "justify-center px-0" : "pr-14"}`}
                title={compact ? "Opportunities" : undefined}
              >
                <Briefcase className="h-4 w-4 shrink-0" />
                {!compact ? (
                  <span className="truncate">Opportunities</span>
                ) : null}
              </Link>

              {!compact ? (
                <div className="absolute top-1/2 right-1.5 flex -translate-y-1/2 items-center gap-1">
                  <span className="text-xs tabular-nums text-[var(--muted)]">
                    {counts.rfpsTotal}
                  </span>
                  <button
                    type="button"
                    onClick={() => setStagesOpen((prev) => !prev)}
                    className="grid size-6 place-items-center rounded-[6px] text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                    aria-label={stagesOpen ? "Hide stages" : "Show stages"}
                  >
                    {stagesOpen ? (
                      <ChevronDown className="h-3.5 w-3.5" />
                    ) : (
                      <ChevronRight className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              ) : null}
            </div>

            {!compact && stagesOpen ? (
              <ul aria-label="Opportunities by stage" className="space-y-0.5 pl-2">
                {STAGE_ITEMS.map(({ stage, label, dotClass }) => {
                  const isActive = activeStage === stage;
                  return (
                    <li key={stage}>
                      <Link
                        href={`/rfps?stage=${stage}`}
                        onClick={() => setMobileOpen(false)}
                        className={`flex h-[31px] items-center justify-between rounded-[8px] px-2.5 text-[13.5px] transition-colors ${
                          isActive
                            ? "bg-[var(--selected)] font-medium text-[var(--ink)]"
                            : "text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <span className={`size-1.5 rounded-full ${dotClass}`} />
                          <span>{label}</span>
                        </span>
                        <span className="text-xs tabular-nums text-[var(--muted)]">
                          {counts.byStage[stage]}
                        </span>
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>

          {/* Knowledge Base / Profile group */}
          <div className="space-y-1">
            {!compact ? (
              <div className="flex items-center justify-between px-2.5 pb-1">
                <p className="text-[11.5px] font-medium text-[var(--muted)]">
                  Knowledge base
                </p>
                <Link
                  href="/profile"
                  onClick={() => setMobileOpen(false)}
                  className="grid size-5 place-items-center rounded text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                  aria-label="Open Master Profile"
                  title="Master Profile"
                >
                  <Plus className="h-3.5 w-3.5" />
                </Link>
              </div>
            ) : null}

            <div className="relative flex items-center">
              <Link
                href="/profile"
                onClick={() => setMobileOpen(false)}
                className={`flex h-[34px] flex-1 items-center gap-2 rounded-[8px] px-2.5 text-sm transition-colors ${
                  pathname === "/profile"
                    ? "font-medium text-[var(--ink)] hover:bg-[var(--hover)]"
                    : "text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                } ${compact ? "justify-center px-0" : "pr-8"}`}
                title={compact ? "Master Profile" : undefined}
              >
                <UserRound className="h-4 w-4 shrink-0" />
                {!compact ? (
                  <span className="truncate">Master Profile</span>
                ) : null}
              </Link>

              {!compact ? (
                <button
                  type="button"
                  onClick={() => setProfileOpen((prev) => !prev)}
                  className="absolute top-1/2 right-1.5 grid size-6 -translate-y-1/2 place-items-center rounded-[6px] text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                  aria-label={
                    profileOpen ? "Hide profile pages" : "Show profile pages"
                  }
                >
                  {profileOpen ? (
                    <ChevronDown className="h-3.5 w-3.5" />
                  ) : (
                    <ChevronRight className="h-3.5 w-3.5" />
                  )}
                </button>
              ) : null}
            </div>

            {!compact && profileOpen ? (
              <ul aria-label="Master Profile pages" className="space-y-0.5 pl-4">
                <li>
                  <Link
                    href="/profile"
                    onClick={() => setMobileOpen(false)}
                    className={`flex h-[31px] items-center justify-between gap-2 rounded-[8px] px-2.5 text-[13.5px] transition-colors ${
                      pathname === "/profile" && !activeCategory
                        ? "bg-[var(--selected)] font-medium text-[var(--ink)]"
                        : "text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                    }`}
                  >
                    <span className="flex items-center gap-2">
                      <BookOpen className="h-3.5 w-3.5 shrink-0" />
                      <span>All facts</span>
                    </span>
                    <span
                      className="flex items-center gap-1.5"
                      title={`${counts.factsVerified} of ${counts.factsTotal} facts verified`}
                    >
                      <span className="h-1 w-7 overflow-hidden rounded-full bg-[var(--line-strong)]">
                        <span
                          className="block h-full rounded-full bg-emerald-700 dark:bg-emerald-500"
                          style={{ width: `${verifiedRatio}%` }}
                        />
                      </span>
                    </span>
                  </Link>
                </li>
                {PROFILE_SUBPAGES.map((page) => {
                  const Icon = page.icon;
                  const isActive = activeCategory === page.key;
                  const count = counts.factsByCategory[page.key];
                  return (
                    <li key={page.key}>
                      <Link
                        href={page.href}
                        onClick={() => setMobileOpen(false)}
                        className={`flex h-[31px] items-center justify-between rounded-[8px] px-2.5 text-[13.5px] transition-colors ${
                          isActive
                            ? "bg-[var(--selected)] font-medium text-[var(--ink)]"
                            : "text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
                        }`}
                      >
                        <span className="flex items-center gap-2">
                          <Icon className="h-3.5 w-3.5 shrink-0" />
                          <span>{page.label}</span>
                        </span>
                        {count > 0 ? (
                          <span className="text-xs tabular-nums text-[var(--muted)]">
                            {count}
                          </span>
                        ) : null}
                      </Link>
                    </li>
                  );
                })}
              </ul>
            ) : null}
          </div>

          {/* Settings */}
          <div className="pt-1">
            <Link
              href="/settings"
              onClick={() => setMobileOpen(false)}
              className={`flex h-[34px] items-center gap-2 rounded-[8px] px-2.5 text-sm transition-colors ${
                pathname === "/settings"
                  ? "bg-[var(--selected)] font-medium text-[var(--ink)]"
                  : "text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
              } ${compact ? "justify-center px-0" : ""}`}
              title={compact ? "Settings" : undefined}
            >
              <Settings className="h-4 w-4 shrink-0" />
              {!compact ? <span>Settings</span> : null}
            </Link>
          </div>
        </nav>

        {/* Footer */}
        <div className="space-y-1 border-t border-[var(--line)] px-3 py-3">
          <button
            type="button"
            onClick={toggleDarkMode}
            className={`flex h-8 w-full items-center gap-2 rounded-[8px] px-2.5 text-sm font-medium text-[var(--muted)] transition-colors hover:bg-[var(--hover)] hover:text-[var(--ink)] ${
              compact ? "justify-center px-0" : ""
            }`}
            aria-label={isDark ? "Light mode" : "Dark mode"}
          >
            {isDark ? (
              <Sun className="h-4 w-4 shrink-0" />
            ) : (
              <Moon className="h-4 w-4 shrink-0" />
            )}
            {!compact ? <span>{isDark ? "Light mode" : "Dark mode"}</span> : null}
          </button>

          {!compact ? (
            <div className="px-2.5 pt-2 text-[11.5px] leading-snug text-[var(--muted)]">
              <p className="font-medium text-[var(--ink)]">RFP Manager</p>
              <p>Self-hosted · ELv2 · v0.1.0</p>
            </div>
          ) : null}
        </div>
      </div>
    );
  }

  return (
    <div className="min-h-screen bg-[var(--bg-surface)] text-[var(--ink)]">
      {/* Mobile top bar */}
      <div className="sticky top-0 z-30 flex h-12 items-center justify-between border-b border-[var(--line)] bg-[var(--bg-sidebar)] px-4 md:hidden">
        <button
          type="button"
          onClick={() => setMobileOpen(true)}
          className="grid size-8 place-items-center rounded-md text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
          aria-label="Open menu"
        >
          <Menu className="h-4 w-4" />
        </button>
        <span className="font-serif text-base font-semibold">RFP Manager</span>
        <button
          type="button"
          onClick={() => setJumpOpen(true)}
          className="grid size-8 place-items-center rounded-md text-[var(--muted)] hover:bg-[var(--hover)] hover:text-[var(--ink)]"
          aria-label="Jump to"
        >
          <Search className="h-4 w-4" />
        </button>
      </div>

      {/* Mobile drawer */}
      {mobileOpen ? (
        <div className="fixed inset-0 z-50 flex md:hidden">
          <div
            className="fixed inset-0 bg-black/40"
            onClick={() => setMobileOpen(false)}
          />
          <aside className="relative z-10 h-full w-[264px] border-r border-[var(--line)] bg-[var(--bg-sidebar)]">
            {renderSidebarContent(true)}
          </aside>
        </div>
      ) : null}

      <div className="flex min-h-screen">
        {/* Desktop sticky sidebar */}
        <aside
          aria-label="Sidebar"
          className={`sticky top-0 hidden h-screen shrink-0 flex-col border-r border-[var(--line)] bg-[var(--bg-sidebar)] transition-[width] duration-200 md:flex ${
            effectiveCollapsed ? "w-[64px]" : "w-[264px]"
          }`}
        >
          {renderSidebarContent(false)}
        </aside>

        <main
          className={`min-w-0 flex-1 ${isDetailRoute ? "p-0" : "px-6 py-8 md:px-10"}`}
        >
          {children}
        </main>
      </div>

      {/* Quick jump palette (⌘K) */}
      {jumpOpen ? (
        <div
          className="fixed inset-0 z-50 flex items-start justify-center bg-black/40 p-4 pt-[12vh]"
          role="dialog"
          aria-modal="true"
          aria-label="Jump to"
          onClick={() => setJumpOpen(false)}
        >
          <div
            className="w-full max-w-md overflow-hidden rounded-xl border border-[var(--line-strong)] bg-[var(--bg-card)] shadow-2xl"
            onClick={(event) => event.stopPropagation()}
          >
            <div className="flex items-center gap-2 border-b border-[var(--line)] px-3 py-2.5">
              <Search className="h-4 w-4 shrink-0 text-[var(--muted)]" />
              <input
                autoFocus
                type="text"
                value={jumpQuery}
                onChange={(event) => setJumpQuery(event.target.value)}
                placeholder="Jump to stage, profile section, or page…"
                className="w-full bg-transparent text-sm text-[var(--ink)] outline-none placeholder:text-[var(--muted)]"
              />
              <kbd className="rounded border border-[var(--line)] px-1.5 py-0.5 font-mono text-[10px] text-[var(--muted)]">
                ESC
              </kbd>
            </div>
            <ul className="max-h-72 overflow-y-auto p-1.5">
              {filteredJumpItems.length === 0 ? (
                <li className="px-3 py-6 text-center text-xs text-[var(--muted)]">
                  No matches found.
                </li>
              ) : (
                filteredJumpItems.map((item) => (
                  <li key={item.href}>
                    <button
                      type="button"
                      onClick={() => {
                        setJumpOpen(false);
                        router.push(item.href);
                      }}
                      className="flex w-full items-center justify-between rounded-[7px] px-3 py-2 text-left text-sm text-[var(--ink)] hover:bg-[var(--hover)]"
                    >
                      <span>{item.label}</span>
                      <span className="text-xs text-[var(--muted)]">
                        {item.group}
                      </span>
                    </button>
                  </li>
                ))
              )}
            </ul>
          </div>
        </div>
      ) : null}
    </div>
  );
}
