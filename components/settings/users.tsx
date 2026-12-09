"use client";
// Settings > Users (BR-14, BR-16): users and roles, temporary passwords, unlock, deactivate, recent activity.
// 07 Dec 2026 (Option A): three cards - Users (full width), Role access and Recent activity side by side. Recent activity's
// second column is "Related to": a tag says what it is (User, File, Batch, Check, Setting, Prompt, Export) - it was "User".
// 09 Dec 2026: row buttons one width (act-btn), Reviewer/Administrator pills one width (role-pill), Recent activity
// headers "Date & Time" and "Performed by"; filter buttons one small width with short labels (user-chip); Reviewer in teal (p-reviewer).
import { useCallback, useEffect, useState } from "react";
import { api, errMsg, post } from "@/lib/api";
import { fmtDate, fmtDT, short } from "@/lib/format";
import type { Role } from "@/lib/types";
import { SmallModal } from "@/components/modal";
import { useApp } from "@/components/providers";

interface U { id: number; name: string; username: string; role: Role; status: "Active" | "Locked" | "Deactivated"; created_at: string; last_signin: string | null }
interface Act { at: string; actor: string; category: string; subject: string | null; event: string }

const ROLE_TABS: Record<Role, string> = {
  Reviewer: "Upload Checks · Review · Results · Dashboard",
  Administrator: "All tabs: Upload Checks (with batch history) · Review · OCR · Classification · Extraction · Results · Dashboard · Settings",
};
const ST: Record<string, string> = { Active: "p-auto", Locked: "p-pending", Deactivated: "p-excluded" };
type F = "all" | Role | "Locked" | "Deactivated";
const initials = (n: string) => n.split(/\s+/).filter(Boolean).slice(0, 2).map((w) => w[0].toUpperCase()).join("") || "?";

/** What an activity row is about (AuditLog.category + subject): a user, a file, a batch (8-character id), a check ... */
function related(a: Act): { tag: string; pill: string; mono?: boolean } {
  switch (a.category) {
    case "signin": case "user": return { tag: "User", pill: "p-user", mono: true };
    case "review": return { tag: "Check", pill: "p-pending" };
    case "export": return { tag: "Export", pill: "p-auto" };
    case "settings": return { tag: "Setting", pill: "p-non" };
    case "prompt": return { tag: "Prompt", pill: "p-non" };
    case "file": return /^[0-9a-f]{8}$/i.test(a.subject || "") ? { tag: "Batch", pill: "p-auto", mono: true } : { tag: "File", pill: "p-non" };
    default: return { tag: a.category || "Other", pill: "p-non" };
  }
}

export function UsersSection() {
  const { me, toast } = useApp();
  const [users, setUsers] = useState<U[]>([]);
  const [acts, setActs] = useState<Act[]>([]);
  const [f, setF] = useState<F>("all");
  const [allActs, setAllActs] = useState(false);
  const [edit, setEdit] = useState<U | "new" | null>(null);
  const [pw, setPw] = useState<{ u: U; pw: string; title: string } | null>(null);
  const load = useCallback(() => {
    api<U[]>("/api/admin/users").then(setUsers).catch(() => {});
    api<Act[]>(`/api/admin/activity?limit=${allActs ? 100 : 12}`).then(setActs).catch(() => {});
  }, [allActs]);
  useEffect(() => { load(); }, [load]);

  const c: Record<F, number> = { all: users.length, Reviewer: 0, Administrator: 0, Locked: 0, Deactivated: 0 };
  users.forEach((u) => { c[u.role]++; if (u.status !== "Active") c[u.status]++; });
  const shown = users.filter((u) => f === "all" || u.role === f || u.status === f);
  const act = async (u: U, a: "unlock" | "reactivate" | "reset") => {
    try {
      if (a === "reset") { const r = await post<{ temp_password: string }>(`/api/admin/users/${u.id}/reset-password`); setPw({ u, pw: r.temp_password, title: "Password reset" }); }
      else { await post(`/api/admin/users/${u.id}/${a}`); toast(`${u.username} ${a === "unlock" ? "unlocked" : "reactivated"}`); }
      load();
    } catch (e) { toast(errMsg(e)); }
  };

  return (<>
    <section className="card">
      <div className="card-head">
        <div style={{ display: "flex", alignItems: "center", gap: 16, flexWrap: "wrap" }}>
          <h2>Users</h2>
          <div className="chips">
            {([["all", "All"], ["Reviewer", "Reviewer"], ["Administrator", "Admin"], ["Locked", "Locked"], ["Deactivated", "Inactive"]] as [F, string][]).map(([k, l]) => (
              <button key={k} className="chip user-chip" aria-pressed={f === k} onClick={() => setF(k)}>{l}<b className="num">{c[k]}</b></button>
            ))}
          </div>
          {c.Locked > 0 && <span style={{ color: "var(--warn)", fontWeight: 500 }}>{c.Locked} account(s) locked</span>}
        </div>
        <button className="btn primary" onClick={() => setEdit("new")}>+ Add user</button>
      </div>
      <div className="table-wrap"><table className="data"><thead><tr>
        <th>Name</th><th>Username</th><th>Role</th><th>Status</th><th>Created</th><th>Last sign-in</th><th />
      </tr></thead><tbody>
        {shown.map((u) => (
          <tr key={u.id}>
            <td><span className="uname"><span className={`avatar ${u.role === "Reviewer" ? "rev" : ""}`} aria-hidden="true">{initials(u.name)}</span>
              <b style={{ fontWeight: 600 }}>{u.name}</b>{u.username === me?.username && <span className="faint"> (you)</span>}</span></td>
            <td className="mono muted">{u.username}</td>
            <td><span className={`pill role-pill ${u.role === "Administrator" ? "p-manual" : "p-reviewer"}`}>{u.role}</span></td>
            <td><span className={`pill ${ST[u.status]}`}>{u.status}</span></td>
            <td className="num muted">{fmtDate(u.created_at)}</td>
            <td className="muted">{u.last_signin ? fmtDT(u.last_signin) : "Never"}</td>
            <td className="r" style={{ whiteSpace: "nowrap" }}>
              <button className="btn sm act-btn" onClick={() => setEdit(u)}>Edit</button>{" "}
              {u.status === "Locked" ? <button className="btn sm act-btn" onClick={() => act(u, "unlock")}>Unlock</button>
                : u.status === "Deactivated" ? <button className="btn sm act-btn" onClick={() => act(u, "reactivate")}>Reactivate</button>
                  : <button className="btn sm act-btn" onClick={() => act(u, "reset")}>Reset password</button>}
            </td>
          </tr>
        ))}
        {!shown.length && <tr><td colSpan={7} className="empty">No users in this list.</td></tr>}
      </tbody></table></div>
    </section>

    <div className="set-grid">
      <section className="card">
        <div className="card-head"><h2>Role access</h2></div>
        <div className="table-wrap"><table className="data" style={{ minWidth: 0 }}><thead><tr><th style={{ width: 150 }}>Role</th><th>Tabs visible</th></tr></thead><tbody>
          <tr><td><span className="pill role-pill p-reviewer">Reviewer</span></td><td style={{ whiteSpace: "normal" }}>{ROLE_TABS.Reviewer}</td></tr>
          <tr><td style={{ verticalAlign: "top" }}><span className="pill role-pill p-manual">Administrator</span></td><td style={{ whiteSpace: "normal" }}>{ROLE_TABS.Administrator}</td></tr>
        </tbody></table></div>
      </section>
      <section className="card">
        <div className="card-head"><h2>Recent activity</h2>
          <button className="link" onClick={() => setAllActs((x) => !x)}>{allActs ? "Show latest 12" : "See all"}</button></div>
        <div className="table-wrap scroll" style={{ maxHeight: allActs ? "70vh" : undefined }}><table className="data" style={{ minWidth: 0 }}><thead><tr>
          <th>Date &amp; Time</th><th>Related to</th><th>Event</th><th>Performed by</th></tr></thead><tbody>
          {acts.map((a, i) => {
            const r = related(a);
            return (
              <tr key={i}><td className="muted" style={{ whiteSpace: "nowrap" }}>{fmtDT(a.at)}</td>
                <td title={a.subject || undefined} style={{ whiteSpace: "nowrap" }}><span className={`pill rel ${r.pill}`}>{r.tag}</span>
                  <span className={r.mono ? "mono" : undefined}>{a.subject ? short(a.subject) : "—"}</span></td>
                <td style={{ whiteSpace: "normal" }}>{a.event}</td><td className="muted">{a.actor}</td></tr>
            );
          })}
          {!acts.length && <tr><td colSpan={4} className="empty">No activity yet.</td></tr>}
        </tbody></table></div>
      </section>
    </div>

    {edit && <UserModal u={edit === "new" ? null : edit} onClose={() => setEdit(null)}
      onCreated={(u, p) => { setEdit(null); setPw({ u, pw: p, title: "User created" }); load(); }}
      onSaved={(m) => { setEdit(null); toast(m); load(); }} />}
    {pw && <PwModal {...pw} onClose={() => setPw(null)} />}
  </>);
}

function UserModal({ u, onClose, onCreated, onSaved }: { u: U | null; onClose: () => void; onCreated: (u: U, pw: string) => void; onSaved: (m: string) => void }) {
  const { me } = useApp();
  const [name, setName] = useState(u?.name || "");
  const [username, setUsername] = useState("");
  const [role, setRole] = useState<Role>(u?.role || "Reviewer");
  const [deact, setDeact] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const submit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErr(null);
    try {
      if (!u) { const r = await post<{ user: U; temp_password: string }>("/api/admin/users", { name, username, role }); onCreated(r.user, r.temp_password); }
      else {
        const r = await api<{ changes: string[] }>(`/api/admin/users/${u.id}`, { method: "PATCH", json: { name, role, deactivate: deact } });
        onSaved(r.changes.length ? `${u.username}: ${r.changes.join(", ")}` : "No changes");
      }
    } catch (x) { setErr(errMsg(x)); }
  };
  return (
    <SmallModal title={u ? "Edit user" : "Add user"} sub={u ? <span className="mono">{u.username}</span> : undefined} onClose={onClose}>
      <form onSubmit={submit} noValidate style={{ display: "flex", flexDirection: "column", gap: 14 }}>
        <div className="field" style={{ margin: 0 }}><label htmlFor="uName">Full name</label>
          <input className="input" id="uName" value={name} onChange={(e) => setName(e.target.value)} placeholder="e.g. Priya Sharma" autoFocus /></div>
        {!u && <div className="field" style={{ margin: 0 }}><label htmlFor="uUser">Username</label>
          <input className="input" id="uUser" value={username} onChange={(e) => setUsername(e.target.value)} placeholder="e.g. priya.sharma" /></div>}
        <div className="field" style={{ margin: 0 }}><label>Role</label>
          {(["Reviewer", "Administrator"] as Role[]).map((r) => (
            <label key={r} className="role-opt"><input type="radio" name="uRole" checked={role === r} onChange={() => setRole(r)} />
              <span><b>{r}</b>{ROLE_TABS[r]}</span></label>
          ))}</div>
        {u && u.status !== "Deactivated" && u.username !== me?.username && (
          <label style={{ display: "flex", gap: 8, alignItems: "center", fontSize: 13.5, color: "var(--bad)" }}>
            <input type="checkbox" checked={deact} onChange={(e) => setDeact(e.target.checked)} style={{ accentColor: "var(--bad)" }} />
            Deactivate this user (they can no longer sign in; history is kept)</label>
        )}
        {err && <div className="err">{err}</div>}
        <div className="actions" style={{ justifyContent: "flex-end" }}>
          <button className="btn" type="button" onClick={onClose}>Cancel</button>
          <button className="btn primary" type="submit">{u ? "Save changes" : "Create user"}</button>
        </div>
      </form>
    </SmallModal>
  );
}

function PwModal({ u, pw, title, onClose }: { u: U; pw: string; title: string; onClose: () => void }) {
  const { toast } = useApp();
  return (
    <SmallModal title={title} width={480} onClose={onClose} sub={<>{u.name} · <span className="mono">{u.username}</span> · {u.role}</>}>
      <div style={{ fontSize: 13.5, fontWeight: 500 }}>One-time temporary password</div>
      <div className="temp-pw"><span style={{ flex: 1 }}>{pw}</span>
        <button className="btn sm" type="button" onClick={() => navigator.clipboard.writeText(pw).then(() => toast("Copied"), () => toast("Select the password and press Ctrl+C"))}>Copy</button></div>
      <div className="muted" style={{ fontSize: 13 }}>Shown only once. Share it with the user securely; they must set a new password at first sign-in.</div>
      <div className="actions" style={{ justifyContent: "flex-end" }}><button className="btn primary" onClick={onClose}>Done</button></div>
    </SmallModal>
  );
}
