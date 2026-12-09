"use client";
// Top bar with the work-queue tabs. BR-02: a Reviewer sees Upload Checks, Review, Results and Dashboard only
// (Extraction was shown to Reviewers 24 Nov - 1 Dec 2026; Results now has the check image instead). The API checks the role again on every request, so hiding a tab is not the
// only protection.
// 07 Dec 2026 (Option A): navy top bar. A tab with lists opens a menu on click (Review: All, Classification,
// Extraction, Duplicates ...); the list chosen goes in the address (?f=… or ?tab=…). The pages have no title and no
// row of filter buttons any more: the highlighted tab says where you are.
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { Suspense, useEffect, useRef, useState } from "react";
import { api } from "@/lib/api";
import type { Role } from "@/lib/types";
import { useApp, type ReviewCounts } from "@/components/providers";

interface MenuItem { label: string; href: string; value?: string; count?: keyof ReviewCounts }
interface TabDef { href: string; label: string; roles: Role[]; param?: string; menu?: MenuItem[] }

const list = (href: string, items: [string, string, (keyof ReviewCounts)?][]): MenuItem[] =>
  items.map(([label, value, count]) => ({ label, value, count, href: `${href}?f=${value}` }));

const TABS: TabDef[] = [
  { href: "/upload", label: "Upload Checks", roles: ["Reviewer", "Administrator"],   // + batch history (everyone), files in Error (Administrators)
    menu: [{ label: "Upload files", href: "/upload" }, { label: "All batches", href: "/upload#all-batches" }] },
  { href: "/review", label: "Review", roles: ["Reviewer", "Administrator"], param: "f",
    menu: list("/review", [["All", "all", "all"], ["Classification", "cls", "cls"], ["Extraction", "ext", "ext"], ["Duplicates", "dup", "dup"]]) },
  { href: "/ocr", label: "OCR", roles: ["Administrator"] },
  { href: "/classification", label: "Classification", roles: ["Administrator"], param: "f",
    menu: list("/classification", [["All", "all"], ["Auto", "auto"], ["Pending", "pending"], ["Manual", "manual"]]) },
  { href: "/extraction", label: "Extraction", roles: ["Administrator"], param: "f",
    menu: list("/extraction", [["All", "all"], ["Auto", "auto"], ["Pending", "pending"], ["Manual", "manual"]]) },
  { href: "/results", label: "Results", roles: ["Reviewer", "Administrator"], param: "f",
    menu: list("/results", [["All", "all"], ["Auto-approved", "auto"], ["Manually approved", "manual"], ["Pending review", "pending"]]) },
  { href: "/dashboard", label: "Dashboard", roles: ["Reviewer", "Administrator"] },
  { href: "/status", label: "System Status", roles: ["Administrator"] },   // 09 Dec 2026: GPU / Granite / worker status
  { href: "/settings", label: "Settings", roles: ["Administrator"], param: "tab",   // System Admin + Developer Portal
    menu: [{ label: "Users", value: "users", href: "/settings?tab=users" }, { label: "System settings", value: "system", href: "/settings?tab=system" },
      { label: "Developer Portal", value: "developer", href: "/settings?tab=developer" }] },
];

const Chevron = () => (
  <svg className="chev" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.6" aria-hidden="true"><path d="M6 9l6 6 6-6" /></svg>
);

export default function AppLayout({ children }: { children: React.ReactNode }) {
  const { me, setMe, loading } = useApp();
  const path = usePathname();
  const router = useRouter();
  const tab = TABS.find((t) => path.startsWith(t.href));
  const allowed = !!me && (!tab || tab.roles.includes(me.role));

  useEffect(() => {
    if (loading) return;
    if (!me || me.must_change_password) router.replace("/login");
    else if (!allowed) router.replace("/upload");
  }, [me, loading, allowed, router]);

  if (loading || !me || me.must_change_password || !allowed) return null;

  const signOut = async () => {
    await api("/api/auth/logout", { method: "POST" }).catch(() => {});
    setMe(null);
    try { sessionStorage.removeItem("ais-current-batch"); } catch { /* storage blocked */ }
    router.replace("/login");
  };
  const initials = me.name.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";

  return (
    <div id="app">
      <header className="topbar"><div className="topbar-inner">
        <div className="brand">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img className="logo" src="/ais-logo.png" alt="AIS" />
          <div className="brand-name">AIS IDP<span>Check Processing</span></div>
        </div>
        <Suspense fallback={<nav className="tabs" />}><Tabs role={me.role} active={tab?.href} /></Suspense>
        <div className="me">
          <span className="avatar" aria-hidden="true">{initials}</span>
          <span className="who"><strong>{me.name}</strong><small id="meRole">{me.role}</small></span>
          <button className="btn sm" onClick={signOut}>Sign out</button>
        </div>
      </div></header>
      <main><Suspense fallback={null}>{children}</Suspense></main>
    </div>
  );
}

function Tabs({ role, active }: { role: Role; active?: string }) {
  const { reviewCount, reviewCounts } = useApp();
  const params = useSearchParams();
  const [open, setOpen] = useState<string | null>(null);
  const nav = useRef<HTMLElement>(null);

  const query = params.toString();
  useEffect(() => { setOpen(null); }, [active, query]);        // a choice was made: close the menu
  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => {
      if (e.type === "keydown" && (e as KeyboardEvent).key !== "Escape") return;
      if (e.type === "mousedown" && nav.current?.contains(e.target as Node)) return;
      setOpen(null);
    };
    document.addEventListener("mousedown", close);
    document.addEventListener("keydown", close);
    return () => { document.removeEventListener("mousedown", close); document.removeEventListener("keydown", close); };
  }, [open]);

  return (
    <nav className="tabs" ref={nav} aria-label="Main">
      {TABS.filter((t) => t.roles.includes(role)).map((t) => {
        const on = active === t.href;
        const badge = t.href === "/review" && <span className="count" data-zero={reviewCount === 0}>{reviewCount}</span>;
        if (!t.menu) {
          return <div key={t.href} className="navi">
            <Link href={t.href} className="tab" aria-selected={on} aria-current={on ? "page" : undefined}>{t.label}{badge}</Link>
          </div>;
        }
        const chosen = on && t.param ? (params.get(t.param) || t.menu[0].value) : null;
        return (
          <div key={t.href} className="navi">
            <button type="button" className="tab" aria-selected={on} aria-haspopup="menu" aria-expanded={open === t.href}
              onClick={() => setOpen((o) => (o === t.href ? null : t.href))}>{t.label}{badge}<Chevron /></button>
            {open === t.href && (
              <div className="menu" role="menu" aria-label={t.label}>
                {t.menu.map((m) => {
                  const cur = !!chosen && m.value === chosen;
                  return (
                    <Link key={m.href} href={m.href} role="menuitem" aria-current={cur} onClick={() => setOpen(null)}>
                      <span className="tick">{cur ? "✓" : ""}</span><span className="lbl">{m.label}</span>
                      {m.count && <span className="n num">{reviewCounts[m.count]}</span>}
                    </Link>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </nav>
  );
}
