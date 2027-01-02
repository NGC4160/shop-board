"use client";

import { Check, Copy, Lock, Plus } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { StockShell } from "@/components/stock/stock-shell";
import { Chip, Empty, ErrorNotice, Loading, Notice } from "@/components/stock/stock-ui";
import { flipPermission, isLocked, PERMISSIONS, type Permission, type PermissionTable } from "@/lib/people/permissions";
import { roleName } from "@/lib/plain-copy";
import type { TechRole } from "@/lib/tech/roster";

export type PersonRow = { id: string; name: string; email: string; role: TechRole; hcpName: string; active: boolean; lastSignIn: string; inviteUntil: string };
type Change = { id: string; who: string; what: string; when: string };
type Invite = { id: string; link: string; until: string };
type Data = { me: string; locked?: string; people: PersonRow[]; permissions: PermissionTable; history: Change[] };
type Form = { name: string; email: string; role: TechRole; hcpName: string };

const ROLES: TechRole[] = ["admin", "service_manager", "office", "tech"];
const ROLE_HINTS: Record<TechRole, string> = {
  admin: "Full access, including people and permissions.",
  service_manager: "Service manager board and threads, plus inventory.",
  office: "Office threads, plus inventory.",
  tech: "Their own jobs in the tech app, plus inventory.",
};
const BLANK: Form = { name: "", email: "", role: "tech", hcpName: "" };

function RolePicker({ value, onPick, disabled }: { value: TechRole; onPick: (role: TechRole) => void; disabled?: boolean }) {
  return (
    <div className="stock-field" role="group" aria-label="Role">
      <p className="stock-label">Role</p>
      {ROLES.map((role) => (
        <button key={role} type="button" className="stock-pick" aria-pressed={value === role} disabled={disabled && value !== role} onClick={() => onPick(role)}>
          <span className="stock-pick-mark">{value === role ? <Check size={18} strokeWidth={3} aria-hidden /> : null}</span>
          <span className="stock-row-main">
            <span className="stock-strong">{roleName(role)}</span>
            <span className="stock-muted">{ROLE_HINTS[role]}</span>
          </span>
        </button>
      ))}
    </div>
  );
}

export function PersonForm({
  start,
  isNew,
  isMe = false,
  busy,
  error,
  onSave,
  onCancel,
}: {
  start: Form;
  isNew: boolean;
  isMe?: boolean;
  busy: boolean;
  error: string;
  onSave: (form: Form) => void;
  onCancel: () => void;
}) {
  const [form, setForm] = useState(start);
  const [edited, setEdited] = useState(false);
  const set = (patch: Partial<Form>) => {
    setForm((current) => ({ ...current, ...patch }));
    setEdited(true);
  };
  return (
    <form
      className="stock-card stock-card-focus stock-stack"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        setEdited(false);
        onSave(form);
      }}
    >
      <h2 className="stock-h2">{isNew ? "Add person" : `Edit ${start.name}`}</h2>
      <label className="stock-field">
        <span className="stock-label">Name</span>
        <input className="stock-input" value={form.name} maxLength={80} autoComplete="off" onChange={(event) => set({ name: event.target.value })} />
      </label>
      <label className="stock-field">
        <span className="stock-label">Work email</span>
        <input className="stock-input" type="email" inputMode="email" value={form.email} maxLength={200} autoComplete="off" autoCapitalize="none" onChange={(event) => set({ email: event.target.value })} />
      </label>
      <RolePicker value={form.role} onPick={(role) => set({ role })} disabled={isMe} />
      {isMe ? <p className="stock-muted">Another admin has to change your role.</p> : null}
      <div className="stock-field">
        <label className="stock-label" htmlFor="person-hcp">
          Housecall Pro name (optional)
        </label>
        <input id="person-hcp" className="stock-input" value={form.hcpName} maxLength={80} autoComplete="off" aria-describedby="person-hcp-help" onChange={(event) => set({ hcpName: event.target.value })} />
        <p id="person-hcp-help" className="stock-muted">
          Their name exactly as it appears in Housecall Pro, so their jobs show up.
        </p>
      </div>
      {error && !edited ? <ErrorNotice>{error}</ErrorNotice> : null}
      <div className="stock-buttons">
        <button type="submit" disabled={busy} className="stock-btn stock-btn-primary stock-btn-lg">
          {busy ? "Saving…" : isNew ? "Add person" : "Save changes"}
        </button>
        <button type="button" className="stock-btn stock-btn-secondary" onClick={onCancel}>
          Cancel
        </button>
      </div>
    </form>
  );
}

function InviteLink({ invite, name }: { invite: Invite; name: string }) {
  const [copied, setCopied] = useState(false);
  return (
    <Notice tone="ok">
      <p className="stock-strong">Invite link for {name}</p>
      <p>Send this link to them yourself. It works once and expires {invite.until}.</p>
      <input className="stock-input" readOnly value={invite.link} aria-label="Invite link" onFocus={(event) => event.currentTarget.select()} />
      <button
        type="button"
        className="stock-btn stock-btn-secondary stock-btn-fit"
        onClick={() =>
          void navigator.clipboard?.writeText(invite.link).then(
            () => setCopied(true),
            () => undefined,
          )
        }
      >
        {copied ? <Check size={18} aria-hidden /> : <Copy size={18} aria-hidden />}
        {copied ? "Copied" : "Copy link"}
      </button>
    </Notice>
  );
}

export function PersonCard({
  person,
  isMe,
  busy,
  confirming,
  invite,
  error,
  onEdit,
  onInvite,
  onAsk,
  onAccess,
}: {
  person: PersonRow;
  isMe: boolean;
  busy: boolean;
  confirming: boolean;
  invite: Invite | null;
  error: string;
  onEdit: () => void;
  onInvite: () => void;
  onAsk: (ask: boolean) => void;
  onAccess: (on: boolean) => void;
}) {
  const again = Boolean(person.inviteUntil || person.lastSignIn);
  return (
    <li className={person.active ? "stock-card stock-stack-tight" : "stock-card stock-stack-tight stock-import-skipped"}>
      <div className="stock-entry-head">
        <p className="stock-strong">
          {person.name}
          {isMe ? " (you)" : ""}
        </p>
        <Chip tone={person.active ? "info" : "warn"}>{person.active ? roleName(person.role) : "Access off"}</Chip>
      </div>
      <p className="stock-muted stock-link-wrap">{person.email || "No email on file"}</p>
      {person.active ? (
        <p className="stock-muted">
          {person.inviteUntil ? `Invite waiting. Expires ${person.inviteUntil}.` : person.lastSignIn ? `Last signed in ${person.lastSignIn}` : "No sign-in recorded yet"}
        </p>
      ) : (
        <p className="stock-muted">Was {roleName(person.role)}</p>
      )}
      {invite ? <InviteLink invite={invite} name={person.name} /> : null}
      {error ? <ErrorNotice>{error}</ErrorNotice> : null}
      {confirming ? (
        <>
          <p className="stock-text stock-text-warn">Turn off access for {person.name}? They are signed out right away and cannot sign in. Their history stays.</p>
          <div className="stock-pair">
            <button type="button" disabled={busy} className="stock-btn stock-btn-primary" onClick={() => onAccess(false)}>
              {busy ? "Saving…" : "Yes, turn off"}
            </button>
            <button type="button" className="stock-btn stock-btn-secondary" onClick={() => onAsk(false)}>
              Keep on
            </button>
          </div>
        </>
      ) : person.active ? (
        <div className={isMe ? "stock-pair stock-import-actions" : "stock-dock stock-import-actions"}>
          <button type="button" disabled={busy} className="stock-btn stock-btn-secondary" aria-label={`${again ? "Re-invite" : "Invite"} ${person.name}`} onClick={onInvite}>
            {again ? "Re-invite" : "Invite"}
          </button>
          <button type="button" className="stock-btn stock-btn-secondary" aria-label={`Edit ${person.name}`} onClick={onEdit}>
            Edit
          </button>
          {isMe ? null : (
            <button type="button" className="stock-btn stock-btn-secondary" aria-label={`Turn off access for ${person.name}`} onClick={() => onAsk(true)}>
              Turn off
            </button>
          )}
        </div>
      ) : (
        <button type="button" disabled={busy} className="stock-btn stock-btn-secondary" aria-label={`Turn on access for ${person.name}`} onClick={() => onAccess(true)}>
          Turn access back on
        </button>
      )}
    </li>
  );
}

export function PermissionsTable({ table, onFlip }: { table: PermissionTable; onFlip: (role: TechRole, key: Permission, on: boolean) => void }) {
  const [role, setRole] = useState<TechRole>("tech");
  const box = (who: TechRole, key: Permission, label?: string) => (
    <input
      type="checkbox"
      className="stock-switch"
      role="switch"
      checked={table[who][key]}
      disabled={isLocked(key)}
      aria-label={label}
      onChange={(event) => onFlip(who, key, event.target.checked)}
    />
  );
  return (
    <div className="stock-stack">
      <p className="stock-intro">Everyone signed in can look up, receive, use, and count stock. Choose what else each role can do. Changes apply right away.</p>
      <div className="stock-rows-phone stock-stack">
        <div className="stock-chips" role="group" aria-label="Role to adjust">
          {ROLES.map((key) => (
            <button key={key} type="button" aria-pressed={role === key} onClick={() => setRole(key)}>
              {roleName(key)}
            </button>
          ))}
        </div>
        <ul className="stock-count-list" aria-label={`Permissions for ${roleName(role)}`}>
          {PERMISSIONS.map((row) => (
            <li key={row.key}>
              <label className="stock-perm">
                <span className="stock-row-main">
                  <span className="stock-strong">{row.label}</span>
                  {row.hint ? <span className="stock-muted">{row.hint}</span> : null}
                </span>
                {isLocked(row.key) ? <Lock size={16} aria-hidden /> : null}
                {box(role, row.key)}
              </label>
            </li>
          ))}
        </ul>
      </div>
      <div className="stock-table-wrap">
        <table className="stock-table stock-perm-table">
          <thead>
            <tr>
              <th scope="col">Permission</th>
              {ROLES.map((key) => (
                <th key={key} scope="col">
                  {roleName(key)}
                </th>
              ))}
            </tr>
          </thead>
          <tbody>
            {PERMISSIONS.map((row) => (
              <tr key={row.key}>
                <th scope="row">
                  <span className="stock-strong">{row.label}</span>
                  {row.hint ? <span className="stock-muted">{row.hint}</span> : null}
                </th>
                {ROLES.map((key) => (
                  <td key={key}>
                    <label className="stock-perm-cell">{box(key, row.key, `${row.label} for ${roleName(key)}`)}</label>
                  </td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

type Tab = "people" | "permissions" | "history";
type Open = { mode: "add" } | { mode: "edit" | "off"; id: string } | null;

export function StockPeople() {
  const [data, setData] = useState<Data | null>(null);
  const [loadError, setLoadError] = useState("");
  const [tab, setTab] = useState<Tab>("people");
  const [open, setOpen] = useState<Open>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<{ id: string; text: string } | null>(null);
  const [saved, setSaved] = useState("");
  const [invite, setInvite] = useState<Invite | null>(null);

  const load = useCallback(async () => {
    try {
      const response = await fetch("/api/people", { cache: "no-store" });
      const body = await response.json();
      if (!response.ok) {
        setLoadError(body.error || "Could not load people.");
        return;
      }
      setLoadError("");
      setData(body);
    } catch {
      setLoadError("Could not load people. Check your signal and try again.");
    }
  }, []);

  useEffect(() => {
    const timer = window.setTimeout(() => void load(), 0);
    return () => window.clearTimeout(timer);
  }, [load]);

  function show(next: Open) {
    setOpen(next);
    setError(null);
    setSaved("");
  }

  async function send(where: string, body: Record<string, unknown>, done: string): Promise<boolean> {
    if (busy) return false;
    setBusy(true);
    setError(null);
    setSaved("");
    try {
      const response = await fetch("/api/people", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
      const result = await response.json().catch(() => ({}));
      if (!response.ok) {
        setError({ id: where, text: result.error || "Could not save. Try again." });
        return false;
      }
      setData(result);
      setOpen(null);
      setSaved(done);
      if (result.invite) setInvite(result.invite);
      else if (invite && body.id === invite.id && body.action === "deactivate") setInvite(null);
      return true;
    } catch {
      setError({ id: where, text: "Could not save. Check your signal and try again." });
      return false;
    } finally {
      setBusy(false);
    }
  }

  async function flip(role: TechRole, key: Permission, on: boolean) {
    if (!data || busy) return;
    const before = data;
    setData({ ...data, permissions: { ...data.permissions, [role]: flipPermission(data.permissions[role], key, on) } });
    if (!(await send("table", { action: "permission", role, permission: key, on }, `Saved for ${roleName(role)}.`))) setData(before);
  }

  const errorFor = (id: string) => (error?.id === id ? error.text : "");
  const card = (person: PersonRow) => {
    const mine = open && open.mode !== "add" && open.id === person.id ? open.mode : null;
    if (mine === "edit") {
      const { name, email, role, hcpName } = person;
      return (
        <li key={person.id}>
          <PersonForm
            start={{ name, email, role, hcpName }}
            isNew={false}
            isMe={person.id === data?.me}
            busy={busy}
            error={errorFor(person.id)}
            onCancel={() => show(null)}
            onSave={(form) => void send(person.id, { action: "update", id: person.id, ...form }, `Saved ${form.name.trim()}.`)}
          />
        </li>
      );
    }
    return (
      <PersonCard
        key={person.id}
        person={person}
        isMe={person.id === data?.me}
        busy={busy}
        confirming={mine === "off"}
        invite={invite?.id === person.id ? invite : null}
        error={errorFor(person.id)}
        onEdit={() => show({ mode: "edit", id: person.id })}
        onInvite={() => void send(person.id, { action: "invite", id: person.id }, "")}
        onAsk={(ask) => show(ask ? { mode: "off", id: person.id } : null)}
        onAccess={(on) => void send(person.id, { action: on ? "reactivate" : "deactivate", id: person.id }, on ? `${person.name} has access again. Send them a new invite.` : `${person.name} no longer has access.`)}
      />
    );
  };

  const active = data?.people.filter((person) => person.active) ?? [];
  const off = data?.people.filter((person) => !person.active) ?? [];

  return (
    <StockShell title="People">
      {loadError ? <ErrorNotice onRetry={() => void load()}>{loadError}</ErrorNotice> : null}
      {!data && !loadError ? <Loading label="Loading people…" /> : null}
      {data ? (
        <div className={tab === "permissions" ? "stock-stack" : "stock-form stock-stack"}>
          <div className="stock-segment stock-segment-3 stock-form" role="group" aria-label="People sections">
            {(
              [
                ["people", "People"],
                ["permissions", "Permissions"],
                ["history", "History"],
              ] as const
            ).map(([key, label]) => (
              <button
                key={key}
                type="button"
                aria-pressed={tab === key}
                className="stock-nav-link"
                onClick={() => {
                  setTab(key);
                  show(null);
                }}
              >
                {label}
              </button>
            ))}
          </div>
          {data.locked ? (
            <Notice tone="warn">
              <p>{data.locked}</p>
            </Notice>
          ) : null}
          {tab === "permissions" ? (
            <p className={errorFor("table") ? "stock-text stock-text-err stock-perm-status" : "stock-text stock-perm-status"} role="status">
              {errorFor("table") || (busy ? "Saving…" : saved)}
            </p>
          ) : saved ? (
            <Notice tone="ok">
              <p>{saved}</p>
            </Notice>
          ) : null}
          {tab === "people" ? (
            <>
              {open?.mode === "add" ? (
                <PersonForm start={BLANK} isNew busy={busy} error={errorFor("add")} onCancel={() => show(null)} onSave={(form) => void send("add", { action: "add", ...form }, `Added ${form.name.trim()}. Send them an invite so they can sign in.`)} />
              ) : (
                <button type="button" className="stock-btn stock-btn-primary stock-btn-add" onClick={() => show({ mode: "add" })}>
                  <Plus size={20} aria-hidden />
                  Add person
                </button>
              )}
              <ul className="stock-rows">{active.map(card)}</ul>
              {off.length > 0 ? (
                <section className="stock-section">
                  <h2 className="stock-h2 stock-h2-rule">Access turned off</h2>
                  <ul className="stock-rows">{off.map(card)}</ul>
                </section>
              ) : null}
            </>
          ) : tab === "permissions" ? (
            <>
              <PermissionsTable table={data.permissions} onFlip={(role, key, on) => void flip(role, key, on)} />
            </>
          ) : data.history.length === 0 ? (
            <Empty title="No changes yet.">Changes to people and permissions show up here.</Empty>
          ) : (
            <ul className="stock-rows">
              {data.history.map((row) => (
                <li key={row.id} className="stock-card stock-entry">
                  <p className="stock-text">{row.what}</p>
                  <p className="stock-muted">
                    {row.who} · {row.when}
                  </p>
                </li>
              ))}
            </ul>
          )}
        </div>
      ) : null}
    </StockShell>
  );
}
