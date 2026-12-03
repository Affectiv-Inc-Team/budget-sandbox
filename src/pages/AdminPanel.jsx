import { useState, useEffect, useCallback, useMemo, useRef } from "react";
import { supabase, resendSetupLink, fetchEmailDeliveryStatus } from "../supabase.js";
import ResetPasswordControl from "../components/ResetPasswordControl.jsx";
import DeliveryStatus from "../components/DeliveryStatus.jsx";
import { ROLE_TIERS, ROLE_LABELS } from "../lib/access.js";
import InviteEmailHistory from "../components/InviteEmailHistory.jsx";
import { memberAccountState, effectiveInviteStatus } from "../lib/memberAccountStatus.js";

const FONT    = "'Inter', system-ui, -apple-system, sans-serif";
const wrap    = { minHeight: "100vh", background: "#f6f7f9", color: "#0f172a", fontFamily: FONT };
const card    = { background: "#ffffff", border: "1px solid #e6e9ef", borderRadius: 14, padding: 24, marginBottom: 20, boxShadow: "0 1px 2px rgba(15,23,42,0.04), 0 4px 16px -8px rgba(15,23,42,0.08)" };
const h1      = { fontSize: 24, fontWeight: 700, margin: 0, letterSpacing: -0.4 };
const h2      = { fontSize: 16, fontWeight: 650, margin: "0 0 16px", color: "#0f172a", display: "flex", alignItems: "center", gap: 8, letterSpacing: -0.2 };
const input   = { background: "#ffffff", border: "1px solid #d5dbe3", color: "#0f172a", padding: "9px 12px", borderRadius: 9, fontSize: 13, marginRight: 8, fontFamily: FONT, outlineColor: "#0E6B78" };
const btn     = { background: "#0E6B78", color: "#fff", border: "1px solid #0E6B78", padding: "9px 16px", borderRadius: 9, fontSize: 13, fontWeight: 600, cursor: "pointer", fontFamily: FONT, boxShadow: "0 1px 2px rgba(14,107,120,0.25)" };
const btnGhost= { ...btn, background: "#ffffff", border: "1px solid #d5dbe3", color: "#334155", boxShadow: "none" };
const table   = { width: "100%", borderCollapse: "separate", borderSpacing: 0, fontSize: 13 };
const th      = { textAlign: "left", padding: "10px 8px", borderBottom: "1px solid #e6e9ef", background: "#f8fafc", color: "#64748b", fontWeight: 600, fontSize: 11, textTransform: "uppercase", letterSpacing: 0.4 };
const td      = { padding: "10px 8px", borderBottom: "1px solid #eef1f5", verticalAlign: "middle" };
const label   = { fontSize: 12, color: "#475569", fontWeight: 500, marginBottom: 6, display: "flex", alignItems: "center", gap: 6 };

function StatCard({ label: l, value, hint, accent = "#0E6B78" }) {
  return (
    <div style={{ ...card, marginBottom: 0, padding: 18, flex: 1, minWidth: 160 }}>
      <div style={{ fontSize: 12, color: "#64748b", fontWeight: 500 }}>{l}</div>
      <div style={{ fontSize: 28, fontWeight: 700, color: accent, letterSpacing: -0.6, marginTop: 4 }}>{value}</div>
      {hint && <div style={{ fontSize: 12, color: "#94a3b8", marginTop: 2 }}>{hint}</div>}
    </div>
  );
}

const ADMIN_TABS = [
  ["overview", "Overview"], ["companies", "Companies"], ["access", "Who has access"],
  ["invites", "Invitations"], ["help", "Help"],
];

const ACCOUNT_LABELS = {
  active: "● Signed up",
  confirmed: "Email confirmed — not signed in",
  invited: "○ Invited — not signed up",
  not_signed_up: "○ Not signed up",
  unavailable: "Status unavailable",
};
function statusDate(value) {
  return value ? new Date(value).toLocaleString() : "—";
}

const ACCESS_ROLES = ["admin", "editor", "read_only"];
const ACCESS_ROLE_HELP = {
  admin: "Full control of this company — edit the model AND manage teammates.",
  editor: "Can edit the financial model, cannot invite/remove teammates.",
  read_only: "Can view the model, cannot make changes.",
};

const ORG_ROLES = [
  { value: "",                  label: "— not set —",              tier: null },
  { value: "OWNER",             label: "Owner",                    tier: 1 },
  { value: "CEO",               label: "CEO",                      tier: 2 },
  { value: "FINANCE",           label: "Finance",                  tier: 3 },
  { value: "REGIONAL_DIRECTOR", label: "Regional Director",        tier: 4 },
  { value: "PROGRAM_MANAGER",   label: "Program Manager",          tier: 5 },
  { value: "HR_MANAGER",        label: "HR Manager",               tier: 6 },
  { value: "SCHEDULER",         label: "Scheduler",                tier: 7 },
  { value: "HOUSE_LEAD",        label: "House Lead",               tier: 8 },
];

function newCompanyId() {
  return "co_" + Math.random().toString(36).slice(2, 10);
}

// ── Info bubble with hover tooltip ────────────────────────────────────────────
function Info({ text, width = 280 }) {
  const [open, setOpen] = useState(false);
  return (
    <span
      style={{ position: "relative", display: "inline-flex", cursor: "help" }}
      onMouseEnter={() => setOpen(true)}
      onMouseLeave={() => setOpen(false)}
      onClick={(e) => { e.stopPropagation(); setOpen(o => !o); }}
    >
      <span style={{
        display: "inline-flex", alignItems: "center", justifyContent: "center",
        width: 15, height: 15, borderRadius: "50%",
        background: "#e2e8f0", color: "#64748b",
        fontSize: 10, fontWeight: 700, fontFamily: "serif",
        border: "1px solid #d5dbe3",
      }}>i</span>
      {open && (
        <span style={{
          position: "absolute", bottom: "calc(100% + 6px)", left: "50%",
          transform: "translateX(-50%)", zIndex: 100,
          background: "#f8fafc", border: "1px solid #d5dbe3", borderRadius: 6,
          padding: "8px 10px", width, fontSize: 12, color: "#1e293b",
          fontWeight: 400, textTransform: "none", letterSpacing: 0,
          boxShadow: "0 4px 12px rgba(0,0,0,0.4)", lineHeight: 1.5,
          textAlign: "left", pointerEvents: "none",
        }}>{text}</span>
      )}
    </span>
  );
}

// ── Step pill for the workflow banner ─────────────────────────────────────────
function Step({ n, title, desc }) {
  return (
    <div style={{
      flex: 1, minWidth: 200, background: "#f8fafc",
      border: "1px solid #e2e8f0", borderRadius: 8, padding: 14,
    }}>
      <div style={{ display: "flex", alignItems: "center", gap: 8, marginBottom: 6 }}>
        <span style={{
          display: "inline-flex", alignItems: "center", justifyContent: "center",
          width: 22, height: 22, borderRadius: "50%",
          background: "#0E6B78", color: "#fff", fontSize: 12, fontWeight: 700,
        }}>{n}</span>
        <div style={{ fontWeight: 600, fontSize: 13 }}>{title}</div>
      </div>
      <div style={{ color: "#64748b", fontSize: 12, lineHeight: 1.5 }}>{desc}</div>
    </div>
  );
}

export default function AdminPanel({ onExit }) {
  const [companies, setCompanies]   = useState([]);
  const [emailLogKey, setEmailLogKey] = useState(0);
  const [tab, setTab]               = useState("overview");
  const [licensees, setLicensees]   = useState([]);
  const [assigns, setAssigns]       = useState([]);
  const [profiles, setProfiles]     = useState([]);
  const [orgRolesByCo, setOrgRolesByCo] = useState({}); // { companyId: { emailLower: statusRow } }
  const [invites, setInvites]       = useState([]);
  const [deliveryByEmail, setDeliveryByEmail] = useState({});
  const [revokingIds, setRevokingIds] = useState(() => new Set());
  const [resendingEmails, setResendingEmails] = useState(() => new Set());
  const [loading, setLoading]       = useState(true);
  const [err, setErr]               = useState(null);
  const [notice, setNotice]         = useState(null);
  const [updatedAt, setUpdatedAt] = useState(null);
  const reloadInFlight = useRef(false);

  // Quick-add (combined) form
  const [qaEmail, setQaEmail]   = useState("");
  const [qaCo, setQaCo]         = useState([]); // array of company ids (multi-assign)
  const [qaAccess, setQaAccess] = useState("editor");
  const [qaOrg, setQaOrg]       = useState("");

  // Company create
  const [coName, setCoName] = useState("");

  const reload = useCallback(async (background = false) => {
    if (reloadInFlight.current) return;
    reloadInFlight.current = true;
    if (!background) setLoading(true);
    setErr(null);
    try {
    const [c, l, lc, p, inv] = await Promise.all([
      supabase.from("companies").select("id, name, archived, created_at, config->serviceLines").order("created_at"),
      supabase.from("licensees").select("id, name, created_at").order("created_at"),
      supabase.from("licensee_companies").select("licensee_id, company_id, role, assigned_at"),
      supabase.from("profiles").select("id, email, is_super_admin, role"),
      supabase.rpc("admin_list_invites"),
    ]);
    const e = c.error || l.error || lc.error || p.error || inv.error;
    if (e) throw e;
    setCompanies(c.data ?? []);
    setLicensees(l.data ?? []);
    setAssigns(lc.data ?? []);
    setProfiles(p.data ?? []);

    // Fetch org-role status per company
    const cos = c.data ?? [];
    const results = await Promise.all(cos.map(co =>
      supabase.rpc("get_company_member_status", { p_company_id: co.id })
        .then(r => [co.id, r.data ?? [], r.error])
    ));
    const byCo = {};
    const statusErrors = [];
    for (const [coId, rows, error] of results) {
      if (error) {
        statusErrors.push(`${cos.find(co => co.id === coId)?.name ?? coId}: ${error.message}`);
        continue;
      }
      const m = {};
      rows.forEach(r => { if (r.email) m[r.email.toLowerCase()] = r; });
      byCo[coId] = m;
    }
    setOrgRolesByCo(byCo);
    setInvites(inv.data ?? []);
    setDeliveryByEmail(await fetchEmailDeliveryStatus());
    if (statusErrors.length) setErr(`Account status could not be refreshed. ${statusErrors.join("; ")}`);
    else setUpdatedAt(new Date());
    } catch (error) {
      setErr(`Admin data could not be refreshed: ${error.message ?? "Please try again."}`);
    } finally {
      reloadInFlight.current = false;
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    reload();
    const refreshVisible = () => {
      if (document.visibilityState === "visible") reload(true);
    };
    const timer = setInterval(refreshVisible, 30000);
    window.addEventListener("focus", refreshVisible);
    document.addEventListener("visibilitychange", refreshVisible);
    return () => {
      clearInterval(timer);
      window.removeEventListener("focus", refreshVisible);
      document.removeEventListener("visibilitychange", refreshVisible);
    };
  }, [reload]);

  const licByEmail = useMemo(
    () => Object.fromEntries(licensees.map(l => [l.name.toLowerCase(), l])),
    [licensees]
  );

  // ── Quick-add: one form does create licensee + assign + set org role ───────
  async function quickAdd(e) {
    e.preventDefault();
    setErr(null); setNotice(null);
    const email = qaEmail.trim().toLowerCase();
    const coIds = Array.isArray(qaCo) ? qaCo.filter(Boolean) : (qaCo ? [qaCo] : []);
    if (!email || coIds.length === 0) return;

    // 1. Ensure licensee exists
    let lic = licByEmail[email];
    if (!lic) {
      const { data, error } = await supabase.from("licensees")
        .insert({ name: email }).select("id, name").single();
      if (error) return setErr(`Register licensee: ${error.message}`);
      lic = data;
    }

    // 2. Assign to every selected company with access role (bulk upsert)
    const rows = coIds.map(cid => ({ licensee_id: lic.id, company_id: cid, role: qaAccess }));
    const { error: aErr } = await supabase.from("licensee_companies")
      .upsert(rows, { onConflict: "licensee_id,company_id" });
    if (aErr) return setErr(`Assign: ${aErr.message}`);

    // 3. Set org role (optional) on each company — org role is per-company
    if (qaOrg) {
      for (const cid of coIds) {
        const { error: oErr } = await supabase.rpc("set_member_org_role", {
          p_company_id: cid, p_target_email: email, p_role: qaOrg,
        });
        if (oErr) return setErr(`Org role (${cid}): ${oErr.message}`);
      }
    }

    const coNames = coIds
      .map(cid => companies.find(c => c.id === cid)?.name ?? cid)
      .join(", ");

    // 4. Email the setup link right away — provisioning alone sends nothing.
    const mail = await resendSetupLink(email, coIds[0]);
    if (mail?.error) {
      setErr(`${email} was added to ${coNames}, but the setup email failed: ${mail.error}. Use “Resend email” on their row to retry.`);
    } else {
      setNotice(`✓ ${email} added to ${coNames} as ${qaAccess}${qaOrg ? ` / ${qaOrg}` : ""} — account setup email sent.`);
    }
    setQaEmail(""); setQaOrg(""); setQaCo([]);
    reload();
  }


  async function createCompany(e) {
    e.preventDefault();
    if (!coName.trim()) return;
    const { error } = await supabase.from("companies").insert({
      id: newCompanyId(),
      name: coName.trim(),
      archived: false,
      config: { shared: {}, serviceLines: [] },
    });
    if (error) return setErr(error.message);
    setCoName("");
    reload();
  }

  async function unassign(licensee_id, company_id) {
    if (!confirm("Remove this user's access to this company?")) return;
    const { error } = await supabase.from("licensee_companies")
      .delete().eq("licensee_id", licensee_id).eq("company_id", company_id);
    if (error) return setErr(error.message);
    reload();
  }

  async function changeAccess(licensee_id, company_id, nextRole) {
    const { error } = await supabase.from("licensee_companies")
      .update({ role: nextRole }).eq("licensee_id", licensee_id).eq("company_id", company_id);
    if (error) return setErr(error.message);
    reload();
  }

  async function changeOrgRole(companyId, email, nextRole) {
    const { error } = await supabase.rpc("set_member_org_role", {
      p_company_id: companyId, p_target_email: email, p_role: nextRole || null,
    });
    if (error) return setErr(error.message);
    reload();
  }

  async function archiveCompany(id, archived) {
    const { error } = await supabase.from("companies").update({ archived: !archived }).eq("id", id);
    if (error) return setErr(error.message);
    reload();
  }

  async function renameCompany(id, currentName) {
    const next = prompt("Rename company", currentName);
    if (next == null) return;
    const trimmed = next.trim();
    if (!trimmed || trimmed === currentName) return;
    const { error } = await supabase.from("companies").update({ name: trimmed }).eq("id", id);
    if (error) return setErr(error.message);
    reload();
  }

  async function deleteCompany(id, name) {
    if (!confirm(`Delete company "${name}"? This removes all access assignments to it. The financial model config will be lost.`)) return;
    const { error } = await supabase.from("companies").delete().eq("id", id);
    if (error) return setErr(error.message);
    reload();
  }

  async function deleteLicensee(id, name) {
    if (!confirm(`Delete licensee "${name}" and all their company assignments? Their auth account (if any) is NOT deleted, but they lose all access.`)) return;
    const { error } = await supabase.from("licensees").delete().eq("id", id);
    if (error) return setErr(error.message);
    reload();
  }

  async function resendInviteEmail(email) {
    const addr = String(email || "").trim().toLowerCase();
    if (!addr || resendingEmails.has(addr)) return;
    setErr(null); setNotice(null);
    setResendingEmails(prev => new Set(prev).add(addr));
    const result = await resendSetupLink(addr);
    setResendingEmails(prev => {
      const next = new Set(prev);
      next.delete(addr);
      return next;
    });
    setEmailLogKey(k => k + 1);
    // Queue rows land a second or two later — refresh the delivery column twice.
    fetchEmailDeliveryStatus().then(setDeliveryByEmail);
    setTimeout(() => { fetchEmailDeliveryStatus().then(setDeliveryByEmail); }, 4000);
    if (result.ok) setNotice(`✓ Setup email re-sent to ${addr}.`);
    else setErr(`Resend to ${addr}: ${result.error}`);

  }

  async function revokeInvite(id, email) {
    if (revokingIds.has(id)) return; // already in flight — ignore a fast double-click
    if (!confirm(`Revoke the invite for ${email}? Their pending access to the company is removed.`)) return;
    setRevokingIds(prev => new Set(prev).add(id));
    const { error } = await supabase.rpc("revoke_invite", { p_invite_id: id });
    if (error) setErr(error.message);
    setRevokingIds(prev => {
      const next = new Set(prev);
      next.delete(id);
      return next;
    });
    if (!error) reload();
  }

  // Group assignments by company for the "who has access" view
  const assignsByCo = useMemo(() => {
    const m = {};
    for (const a of assigns) {
      (m[a.company_id] ||= []).push(a);
    }
    return m;
  }, [assigns]);

  const profileByEmail = useMemo(
    () => Object.fromEntries(profiles.map(p => [p.email.toLowerCase(), p])),
    [profiles]
  );

  // Licensees that have no company assignment yet (orphans)
  const orphans = useMemo(() => {
    const assigned = new Set(assigns.map(a => a.licensee_id));
    return licensees.filter(l => !assigned.has(l.id));
  }, [licensees, assigns]);

  // Service line names by company, for resolving invite scope ids to labels
  const slNameByCo = useMemo(() => {
    const m = {};
    for (const co of companies) {
      const byId = {};
      for (const sl of co.serviceLines ?? []) byId[sl.id] = sl.name;
      m[co.id] = byId;
    }
    return m;
  }, [companies]);

  return (
    <div style={wrap}>
      <header style={{ position: "sticky", top: 0, zIndex: 50, background: "rgba(255,255,255,0.85)", backdropFilter: "blur(12px)", borderBottom: "1px solid #e6e9ef" }}>
        <div style={{ maxWidth: 1240, margin: "0 auto", padding: "18px 32px 0" }}>
          <div style={{ display: "flex", alignItems: "center", justifyContent: "space-between", gap: 16, flexWrap: "wrap" }}>
            <div>
              <div style={{ fontSize: 12, fontWeight: 600, color: "#0E6B78", letterSpacing: 0.3 }}>Intrinsic · Super Admin</div>
              <h1 style={h1}>Admin portal</h1>
            </div>
            <div style={{ display: "flex", alignItems: "center", gap: 8 }}>
              {updatedAt && <span style={{ fontSize: 12, color: "#94a3b8", marginRight: 4 }}>Updated {updatedAt.toLocaleTimeString()}</span>}
              <button style={btnGhost} disabled={loading} onClick={() => reload()}>
                {loading ? "Refreshing…" : "↻ Refresh"}
              </button>
              <button style={btnGhost} onClick={onExit}>← Back to tool</button>
            </div>
          </div>
          <nav role="tablist" style={{ display: "flex", gap: 4, marginTop: 14, overflowX: "auto" }}>
            {ADMIN_TABS.map(([k, l]) => (
              <button key={k} role="tab" aria-selected={tab === k} onClick={() => setTab(k)}
                style={{ background: "none", border: "none", borderBottom: `2px solid ${tab === k ? "#0E6B78" : "transparent"}`,
                  color: tab === k ? "#0f172a" : "#64748b", fontWeight: tab === k ? 600 : 500, fontSize: 14,
                  padding: "10px 14px", cursor: "pointer", fontFamily: FONT, whiteSpace: "nowrap" }}>
                {l}
                {k === "invites" && invites.length > 0 && (
                  <span style={{ marginLeft: 6, fontSize: 11, background: "#e6f3f4", color: "#0E6B78", borderRadius: 999, padding: "1px 7px", fontWeight: 600 }}>{invites.length}</span>
                )}
              </button>
            ))}
          </nav>
        </div>
      </header>

      <main style={{ maxWidth: 1240, margin: "0 auto", padding: "28px 32px 48px" }}>
      {err && <div style={{ ...card, padding: 14, background: "#fef2f2", borderColor: "#fecaca", color: "#b91c1c" }}>{err}</div>}
      {notice && <div style={{ ...card, padding: 14, background: "#f0fdf4", borderColor: "#bbf7d0", color: "#166534" }}>{notice}</div>}
      {loading && !companies.length && <div style={card}>Loading…</div>}

      {tab === "overview" && (<>
      <div style={{ display: "flex", gap: 16, flexWrap: "wrap", marginBottom: 20 }}>
        <StatCard label="Active companies" value={companies.filter(c => !c.archived).length} hint={`${companies.filter(c => c.archived).length} archived`} />
        <StatCard label="Users" value={licensees.length} hint={`${orphans.length} not assigned`} accent="#0f172a" />
        <StatCard label="Invitations" value={invites.length} hint="sent from Team screens" accent="#0f172a" />
      </div>
      {/* ── Workflow banner ───────────────────────────────────────────────── */}
      <div style={card}>
        <h2 style={h2}>How onboarding works</h2>
        <div style={{ display: "flex", gap: 12, flexWrap: "wrap" }}>
          <Step n={1} title="Create the company"
            desc="The portfolio company (e.g. RHI-Boise) that will be financially modeled." />
          <Step n={2} title="Add a user to it"
            desc="Enter their exact email. This registers them as a licensee AND grants access in one step." />
          <Step n={3} title="Set access + org role"
            desc="Access controls what they can do; org role controls what numbers they see inside the model." />
          <Step n={4} title="They sign in"
            desc="User requests a setup link at the login page. Their profile auto-joins on first sign-in." />
        </div>
      </div>

      {/* ── Quick add (combined create licensee + assign + org role) ────── */}
      <div style={card}>
        <h2 style={h2}>
          Add a user
          <Info text="One-step user provisioning. Registers the licensee if new, assigns them to the company, and sets their org role — all at once." />
        </h2>
        <form onSubmit={quickAdd} style={{ display: "grid", gridTemplateColumns: "2fr 2fr 1fr 1fr auto", gap: 12, alignItems: "end" }}>
          <div>
            <div style={label}>
              Email
              <Info text="Must be the exact email the user will sign in with. Access is joined on this email — a typo means they get 'not_provisioned' at sign-in." />
            </div>
            <input style={{ ...input, marginRight: 0, width: "100%" }}
              type="email" placeholder="user@agency.org"
              value={qaEmail} onChange={e => setQaEmail(e.target.value)} required />
          </div>
          <div>
            <div style={label}>
              Companies
              <Info text="The portfolio companies they'll be able to open in the tool. Hold Ctrl/Cmd (or Shift) to pick multiple — the same access + org role will be applied to each." />
            </div>
            <select
              multiple
              size={Math.min(6, Math.max(3, companies.filter(c => !c.archived).length))}
              style={{ ...input, marginRight: 0, width: "100%", height: "auto", padding: 8 }}
              value={qaCo}
              onChange={e => setQaCo(Array.from(e.target.selectedOptions, o => o.value))}
              required
            >
              {companies.filter(c => !c.archived).map(c => (
                <option key={c.id} value={c.id}>{c.name}</option>
              ))}
            </select>
            <div style={{ color: "#64748b", fontSize: 11, marginTop: 4 }}>
              {qaCo.length === 0 ? "Pick one or more" : `${qaCo.length} selected`} · Ctrl/Cmd-click to multi-select
            </div>
          </div>
          <div>
            <div style={label}>
              Access
              <Info width={320} text={
                "admin: manages teammates + edits model.\n" +
                "editor: edits the model.\n" +
                "read_only: view only."
              } />
            </div>
            <select style={{ ...input, marginRight: 0, width: "100%" }}
              value={qaAccess} onChange={e => setQaAccess(e.target.value)}>
              {ACCESS_ROLES.map(r => <option key={r} value={r}>{r}</option>)}
            </select>
          </div>
          <div>
            <div style={label}>
              Org role
              <Info width={320} text="Optional. Controls what data the user sees inside the model (dollars, wages, referral tracker, SSN unmask). Owner sees everything; House Lead sees least. Can be set later in the Team Panel." />
            </div>
            <select style={{ ...input, marginRight: 0, width: "100%" }}
              value={qaOrg} onChange={e => setQaOrg(e.target.value)}>
              {ORG_ROLES.map(r => (
                <option key={r.value} value={r.value}>
                  {r.tier ? `T${r.tier} — ${r.label}` : r.label}
                </option>
              ))}
            </select>
          </div>
          <button style={btn} type="submit">+ Add user</button>
        </form>
        <div style={{ color: "#64748b", fontSize: 12, marginTop: 12, lineHeight: 1.6 }}>
          Access hint: <b>{qaAccess}</b> — {ACCESS_ROLE_HELP[qaAccess]}
        </div>
      </div>

      </>)}

      {tab === "companies" && (<>
      {/* ── Companies ─────────────────────────────────────────────────────── */}
      <div style={card}>
        <h2 style={h2}>
          Companies ({companies.length})
          <Info text="Each company is a distinct portfolio entity being financially modeled. It gets its own service lines, staffing, and P&L." />
        </h2>
        <form onSubmit={createCompany} style={{ marginBottom: 14 }}>
          <input style={input} placeholder="Company name (e.g. RHI-Boise)" value={coName} onChange={e => setCoName(e.target.value)} />
          <button style={btn} type="submit">+ Create company</button>
        </form>
        <table style={table}>
          <thead><tr>
            <th style={th}>Name</th>
            <th style={th}>Members</th>
            <th style={th}>Status</th>
            <th style={th}>ID</th>
            <th style={th}></th>
          </tr></thead>
          <tbody>
            {companies.map(c => (
              <tr key={c.id}>
                <td style={{ ...td, fontWeight: 600 }}>{c.name}</td>
                <td style={td}>{(assignsByCo[c.id] ?? []).length}</td>
                <td style={td}>
                  {c.archived
                    ? <span style={{ color: "#64748b" }}>Archived</span>
                    : <span style={{ color: "#15803d" }}>● Active</span>}
                </td>
                <td style={{ ...td, fontFamily: "monospace", color: "#64748b", fontSize: 11 }}>{c.id}</td>
                <td style={{ ...td, whiteSpace: "nowrap" }}>
                  <button style={{ ...btnGhost, marginRight: 6 }} onClick={() => renameCompany(c.id, c.name)}>Rename</button>
                  <button style={{ ...btnGhost, marginRight: 6 }} onClick={() => archiveCompany(c.id, c.archived)}>{c.archived ? "Unarchive" : "Archive"}</button>
                  <button style={{ ...btnGhost, borderColor: "#fecaca", color: "#b91c1c" }} onClick={() => deleteCompany(c.id, c.name)}>Delete</button>
                </td>
              </tr>
            ))}
            {!companies.length && <tr><td style={{ ...td, color: "#64748b" }} colSpan={5}>No companies yet — create one to begin.</td></tr>}
          </tbody>
        </table>
      </div>

      </>)}

      {tab === "access" && (<>
      {/* ── Access by company (the main management view) ──────────────────── */}
      <div style={{ ...card, overflowX: "auto" }}>
        <h2 style={h2}>
          Who has access
          <Info width={340} text="Grouped by company. Each row shows a user's Access role (what they can do) and Org role (what they see). Change either inline. Use 'Remove' to revoke access to that company only — the licensee record stays." />
        </h2>
        {companies.filter(c => !c.archived).length === 0 && (
          <div style={{ color: "#64748b", fontSize: 13 }}>No active companies.</div>
        )}
        {companies.filter(c => !c.archived).map(c => {
          const rows = assignsByCo[c.id] ?? [];
          const orgMap = orgRolesByCo[c.id] ?? {};
          return (
            <div key={c.id} style={{ marginBottom: 24 }}>
              <div style={{ fontSize: 14, fontWeight: 600, marginBottom: 8, color: "#0f172a" }}>
                {c.name} <span style={{ color: "#64748b", fontSize: 12, fontWeight: 400 }}>· {rows.length} member{rows.length === 1 ? "" : "s"}</span>
              </div>
              {rows.length === 0 ? (
                <div style={{ color: "#64748b", fontSize: 12, padding: "6px 10px", background: "#f8fafc", borderRadius: 6 }}>
                  No members yet. Use "Add a user" above.
                </div>
              ) : (
                <table style={table}>
                  <thead><tr>
                    <th style={th}>Email</th>
                    <th style={th}>Account</th>
                    <th style={th}>Email confirmed</th>
                    <th style={th}>Last sign-in</th>
                    <th style={th}>Access</th>
                    <th style={th}>Org role</th>
                    <th style={th}>Last email</th>
                    <th style={th}></th>
                  </tr></thead>
                  <tbody>
                    {rows.map(a => {
                      const lic = licensees.find(l => l.id === a.licensee_id);
                      const email = lic?.name ?? a.licensee_id;
                      const prof = profileByEmail[email.toLowerCase()];
                      const status = orgMap[email.toLowerCase()];
                      const accountState = memberAccountState(status);
                      const orgRole = status?.org_role ?? status?.pending_org_role ?? "";
                      const isPending = !status?.org_role && status?.pending_org_role;
                      return (
                        <tr key={a.licensee_id + a.company_id}>
                          <td style={td}>
                            {email}
                            {prof?.is_super_admin && (
                              <span style={{ marginLeft: 6, fontSize: 10, color: "#b45309", border: "1px solid #7c5a10", padding: "1px 5px", borderRadius: 3 }}>SUPER</span>
                            )}
                          </td>
                          <td style={td}>
                            <span style={label}>{ACCOUNT_LABELS[accountState]}</span>
                          </td>
                          <td style={td}>{statusDate(status?.confirmed_at)}</td>
                          <td style={td}>{status?.last_sign_in_at ? statusDate(status.last_sign_in_at) : status ? "Never" : "Unavailable"}</td>
                          <td style={td}>
                            <select style={{ ...input, marginRight: 0 }}
                              value={a.role} onChange={e => changeAccess(a.licensee_id, a.company_id, e.target.value)}>
                              {ACCESS_ROLES.map(r => <option key={r} value={r}>{r}</option>)}
                            </select>
                          </td>
                          <td style={td}>
                            <select style={{ ...input, marginRight: 0, minWidth: 190 }}
                              value={orgRole}
                              onChange={e => changeOrgRole(c.id, email, e.target.value)}>
                              {ORG_ROLES.map(r => (
                                <option key={r.value} value={r.value}>
                                  {r.tier ? `T${r.tier} — ${r.label}` : r.label}
                                </option>
                              ))}
                            </select>
                            {isPending && orgRole && (
                              <div style={{ color: "#b45309", fontSize: 11, marginTop: 4 }}>Pending — applies at first sign-in</div>
                            )}
                          </td>
                          <td style={td}>
                            <DeliveryStatus record={deliveryByEmail[email.toLowerCase()]} />
                          </td>
                          <td style={{ ...td, whiteSpace: "nowrap" }}>
                            <button style={{ ...btnGhost, marginRight: 6 }}
                              disabled={resendingEmails.has(email.toLowerCase())}
                              title="Re-send the account setup / sign-in email"
                              onClick={() => resendInviteEmail(email)}>
                              {resendingEmails.has(email.toLowerCase()) ? "Sending…" : "Resend email"}
                            </button>
                            <ResetPasswordControl email={email} companyId={c.id} />
                            <button style={{ ...btnGhost, borderColor: "#fecaca", color: "#b91c1c" }}
                              onClick={() => unassign(a.licensee_id, a.company_id)}>Remove</button>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
          );
        })}
      </div>

      </>)}

      {tab === "companies" && (<>
      {/* ── Orphaned licensees (registered but not assigned anywhere) ─────── */}
      {orphans.length > 0 && (
        <div style={card}>
          <h2 style={h2}>
            Unassigned licensees ({orphans.length})
            <Info text="Users registered but not granted access to any company. They can't sign in successfully until assigned. Delete them if they were added by mistake." />
          </h2>
          <table style={table}>
            <thead><tr><th style={th}>Email</th><th style={th}>Account exists?</th><th style={th}></th></tr></thead>
            <tbody>
              {orphans.map(l => {
                const p = profileByEmail[l.name.toLowerCase()];
                return (
                  <tr key={l.id}>
                    <td style={td}>{l.name}</td>
                    <td style={td}>{p ? <span style={{ color: "#15803d" }}>✓ signed up</span> : <span style={{ color: "#b45309" }}>○ not yet</span>}</td>
                    <td style={td}>
                      <button style={{ ...btnGhost, borderColor: "#fecaca", color: "#b91c1c" }}
                        onClick={() => deleteLicensee(l.id, l.name)}>Delete</button>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      </>)}

      {tab === "help" && (<>
      {/* ── Glossary ──────────────────────────────────────────────────────── */}
      <div style={card}>
        <h2 style={h2}>Terms cheat sheet</h2>
        <div style={{ display: "grid", gridTemplateColumns: "1fr 1fr", gap: 16, fontSize: 12, lineHeight: 1.6 }}>
          <div>
            <b style={{ color: "#0f172a" }}>Company</b> — a portfolio entity being modeled (e.g. RHI-Boise). Not the Intrinsic subscriber.<br/>
            <b style={{ color: "#0f172a" }}>Licensee</b> — a user record, keyed by email. Must match their sign-in email exactly.<br/>
            <b style={{ color: "#0f172a" }}>Assignment</b> — the link between a licensee and a company, with an access role.
          </div>
          <div>
            <b style={{ color: "#0f172a" }}>Access role</b> — what they can DO in the app (admin / editor / read_only). Set per company.<br/>
            <b style={{ color: "#0f172a" }}>Org role</b> — what they can SEE inside the model. Tier 1 (Owner) → Tier 8 (House Lead). Gates dollars, wages, referral tracker, SSN unmask.<br/>
            <b style={{ color: "#0f172a" }}>Super admin</b> — Intrinsic-level. Sees this panel and every company. Managed at the database level.
          </div>
        </div>
      </div>

      </>)}

      {tab === "invites" && (<>
      <div style={card}>
        <h2 style={h2}>Invitations ({invites.length})</h2>
        <div style={{ color: "#64748b", fontSize: 12, marginBottom: 10 }}>
          Owner-delegated invites, read-only. Licensees send these from their Team screen;
          Intrinsic sees every one here and can revoke any that haven't been accepted yet.
        </div>
        <table style={table}>
          <thead>
            <tr>
              <th style={th}>Company</th>
              <th style={th}>Email</th>
              <th style={th}>Tier</th>
              <th style={th}>Scope</th>
              <th style={th}>Invited by</th>
              <th style={th}>Status</th>
              <th style={th}>Sent</th>
              <th style={th}></th>
            </tr>
          </thead>
          <tbody>
            {invites.map(i => {
              const inviteStatus = effectiveInviteStatus(i, orgRolesByCo[i.company_id]?.[i.email?.toLowerCase()]);
              const revocable = ["pending", "sent", "failed"].includes(inviteStatus);
              const statusColor =
                inviteStatus === "accepted" ? "#15803d"
                : inviteStatus === "revoked" ? "#64748b"
                : inviteStatus === "failed" ? "#b91c1c"
                : "#b45309";
              return (
                <tr key={i.id}>
                  <td style={td}>{i.company_name}</td>
                  <td style={td}>{i.email}</td>
                  <td style={td}>
                    {ROLE_LABELS[i.org_role]
                      ? `${ROLE_LABELS[i.org_role]} (T${ROLE_TIERS[i.org_role]})`
                      : i.org_role}
                  </td>
                  <td style={{ ...td, fontFamily: "monospace", fontSize: 11, color: "#64748b" }}>
                    {i.service_line_scope
                      ? String(i.service_line_scope)
                          .split(",")
                          .map((s) => s.trim())
                          .filter(Boolean)
                          .map((id) => slNameByCo[i.company_id]?.[id] ?? id)
                          .join(", ")
                      : "whole company"}
                  </td>

                  <td style={td}>{i.invited_by_email}</td>
                  <td style={{ ...td, color: statusColor }}>{inviteStatus}</td>
                  <td style={td}>
                    <DeliveryStatus
                      record={deliveryByEmail[i.email?.toLowerCase()]}
                      fallbackSentAt={i.email_sent_at}
                    />
                  </td>
                  <td style={{ ...td, whiteSpace: "nowrap" }}>
                    {revocable && (
                      <>
                        <button
                          style={{ ...btnGhost, marginRight: 6 }}
                          disabled={resendingEmails.has(i.email?.toLowerCase())}
                          title="Re-send the invitation email"
                          onClick={() => resendInviteEmail(i.email)}
                        >
                          {resendingEmails.has(i.email?.toLowerCase()) ? "Sending…" : "Resend"}
                        </button>
                        <button
                          style={{ ...btnGhost, borderColor: "#fecaca", color: "#b91c1c" }}
                          disabled={revokingIds.has(i.id)}
                          onClick={() => revokeInvite(i.id, i.email)}
                        >
                          {revokingIds.has(i.id) ? "Revoking…" : "Revoke"}
                        </button>
                      </>
                    )}
                  </td>
                </tr>
              );
            })}
            {!invites.length && (
              <tr><td style={{ ...td, color: "#64748b" }} colSpan={8}>No invites yet.</td></tr>
            )}
          </tbody>
        </table>
      </div>

      <InviteEmailHistory
        companyNames={Object.fromEntries(companies.map(c => [c.id, c.name]))}
        refreshKey={emailLogKey}
      />
      </>)}
      </main>
    </div>
  );
}
