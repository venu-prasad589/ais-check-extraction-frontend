"use client";
// Settings (Administrators): System Admin and Developer Portal in one tab, as three sections -
// Users (BR-14, BR-16), System settings (BR-06 threshold, upload limit, retention) and Developer Portal (prompts).
// The open section is kept in the address (?tab=users|system|developer) so a link or refresh opens the same one.
// 07 Dec 2026 (Option A): the section is chosen in the Settings tab's menu; no page title and no row of section tabs.
import { UsersSection } from "@/components/settings/users";
import { SystemSection } from "@/components/settings/system";
import { DeveloperSection } from "@/components/settings/developer";
import { useView } from "@/components/ui";

const KEYS = ["users", "system", "developer"] as const;

export default function SettingsPage() {
  const tab = useView(KEYS, "tab");      // the layout wraps every page in <Suspense> (useSearchParams)
  return (<>
    {tab === "users" && <UsersSection />}
    {tab === "system" && <SystemSection />}
    {tab === "developer" && <DeveloperSection />}
  </>);
}
