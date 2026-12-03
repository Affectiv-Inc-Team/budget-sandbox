import { useState, useEffect, useMemo } from "react";
import { loadConfig } from "../supabase.js";
import { canUnmaskSSN } from "../lib/access.js";
import {
  listReferrals, getReferral, createReferral, updateReferral, addContact, revealSSN, setSSN,
} from "../lib/referrals.js";
import {
  buildDisplayLabel, isSaveable, softWarnings, labelFor, daysInStage,
  SOURCE_TYPES, INTAKE_METHODS, PRIORITIES, ALL_STAGES, PIPELINE_STAGES,
  SERVICES, SERVICE_LEVELS, PAY_SOURCES, LIVING_SITUATIONS, RISK_INDICATORS,
  REPEATABLE_CONTACT_KINDS, SELECTABLE_OUTCOMES, OUTCOME_REASONS,
  outcomeMeta, isClosedOutcome,
} from "../lib/referralShape.js";
import { COMMON_MEDICATIONS, MEDICATION_FREQUENCIES } from "../data/medications.js";
import posthog from "../lib/posthog.js";

const M = { fontFamily: "'Inter',system-ui,sans-serif" };

// Fields stored on first-class columns; everything else goes into details jsonb.
const COLUMN_KEYS = [
  "stage", "priority", "source_type", "intake_method", "date_received",
  "referring_party", "first_name", "last_name", "preferred_name", "dob", "is_minor",
  "city", "county", "region", "state", "service_level", "pay_source", "tsc",
  "next_followup_date", "outcome", "outcome_reason", "decision_date", "client_record_link",
];

function emptyDraft() {
  return {
    stage: "NEW_INQUIRY", priority: "normal",
    source_type: "", intake_method: "", date_received: "",
    referring_party: { name: "", organization: "", role: "", phone: "", email: "" },
    first_name: "", last_name: "", preferred_name: "", dob: "", is_minor: undefined,
    gender: "", pronouns: "", ssn: "", medicaid_id: "", other_ids: "",
    city: "", county: "", region: "", state: "", address: "", living_situation: "",
    services: [], service_level: "", waiver: "", pay_source: "",
    tsc: { name: "", agency: "", phone: "", email: "" },
    authorized_units: "", target_start_date: "",
    diagnoses: "", behavior_notes: "", risk_indicators: [], medical_needs: "",
    mobility_adl: "", medications: [], psychotropic: false, communication_needs: "",
    self_guardian: undefined,
    guardian: { name: "", relationship: "", phone: "", email: "", address: "" },
    poa: "", housing_needed: undefined, preferred_location: "",
    potential_home_match: "", roommate_notes: "",
    next_followup_date: "", outcome: "", outcome_reason: "", decision_date: "",
    outcome_note: "", outcome_destination: "",
    client_record_link: "",
    contactsDraft: [],
  };
}

// Split a draft into top-level columns + a details blob for the long tail.
function buildPayload(draft) {
  const out = { details: {} };
  for (const [k, v] of Object.entries(draft)) {
    if (k === "ssn" || k === "contactsDraft") continue;
    if (COLUMN_KEYS.includes(k)) out[k] = v;
    else out.details[k] = v;
  }
  return out;
}

// ─── Small styled primitives ────────────────────────────────────────────────

const inputStyle = {
  width: "100%", padding: "9px 12px", borderRadius: 9, border: "1px solid #e2e8f0",
  background: "#fff", fontSize: 13, color: "#0f172a", boxSizing: "border-box",
  fontFamily: "'Inter',system-ui,sans-serif",
};
const labelStyle = {
  fontSize: 12, color: "#475569",
  fontWeight: 500, marginBottom: 4, display: "block",
};

function Field({ label, children }) {
  return (
    <label style={{ display: "block", flex: 1, minWidth: 0 }}>
      <span style={labelStyle}>{label}</span>
      {children}
    </label>
  );
}

function Text({ label, value, onChange, type = "text", placeholder, suggestions }) {
  const listId = suggestions ? `dl-${label.replace(/\W+/g, "-").toLowerCase()}` : undefined;
  return (
    <Field label={label}>
      <input type={type} value={type === "date" ? (value ?? "").slice(0, 10) : (value ?? "")} placeholder={placeholder} list={listId}
        onChange={e => onChange(e.target.value)} style={inputStyle} />
      {suggestions && (
        <datalist id={listId}>
          {suggestions.map(s => <option key={s} value={s} />)}
        </datalist>
      )}
    </Field>
  );
}

function Area({ label, value, onChange }) {
  return (
    <Field label={label}>
      <textarea value={value ?? ""} onChange={e => onChange(e.target.value)}
        rows={2} style={{ ...inputStyle, resize: "vertical" }} />
    </Field>
  );
}

function Select({ label, value, onChange, options, blank = "—" }) {
  return (
    <Field label={label}>
      <select value={value ?? ""} onChange={e => onChange(e.target.value)} style={inputStyle}>
        {blank !== null && <option value="">{blank}</option>}
        {options.map(o => <option key={o.value} value={o.value}>{o.label}</option>)}
      </select>
    </Field>
  );
}

function TriToggle({ label, value, onChange }) {
  // undefined | true | false
  const opts = [["Unset", undefined], ["Yes", true], ["No", false]];
  return (
    <Field label={label}>
      <div style={{ display: "flex", gap: 4 }}>
        {opts.map(([lbl, val]) => (
          <button key={lbl} type="button" onClick={() => onChange(val)}
            style={{
              flex: 1, padding: "7px 0", borderRadius: 6, fontSize: 11, cursor: "pointer",
              border: "1px solid #e2e8f0", ...M,
              background: value === val ? "#0E6B78" : "#fff",
              color: value === val ? "#fff" : "#64748b", fontWeight: 700,
            }}>{lbl}</button>
        ))}
      </div>
    </Field>
  );
}

function Section({ title, hint, open, onToggle, children }) {
  return (
    <div style={{ background: "#ffffff", borderRadius: 14, border: "1px solid #e6e9ef", overflow: "hidden", marginBottom: 12, boxShadow: "0 1px 2px rgba(15,23,42,0.04)" }}>
      <button type="button" onClick={onToggle}
        style={{
          width: "100%", display: "flex", alignItems: "center", justifyContent: "space-between",
          padding: "14px 18px", background: "none", border: "none", cursor: "pointer",
        }}>
        <span style={{ fontSize: 14, fontWeight: 600, color: "#0f172a", ...M }}>{title}</span>
        <span style={{ color: "#94a3b8", fontSize: 13 }}>{open ? "▾" : "▸"}</span>
      </button>
      {open && (
        <div style={{ padding: "4px 18px 18px", display: "flex", flexDirection: "column", gap: 12 }}>
          {hint && <div style={{ fontSize: 10.5, color: "#64748b" }}>{hint}</div>}
          {children}
        </div>
      )}
    </div>
  );
}

function Row({ children }) {
  return <div style={{ display: "flex", gap: 10, flexWrap: "wrap" }}>{children}</div>;
}

// ─── SSN field (masked, role-gated reveal) ──────────────────────────────────

function SSNField({ role, referralId, value, onChange }) {
  const [revealed, setRevealed] = useState(null);
  const [busy, setBusy] = useState(false);
  const canUnmask = canUnmaskSSN(role);

  async function reveal() {
    setBusy(true);
    const { ssn, error } = await revealSSN(referralId);
    setBusy(false);
    if (error) { alert("Unable to reveal SSN (access denied or not on file)."); return; }
    setRevealed(ssn ?? "(none on file)");
  }

  return (
    <Field label="SSN (encrypted · access logged)">
      <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
        {revealed != null ? (
          <input value={revealed} readOnly style={{ ...inputStyle, ...M }} />
        ) : (
          <input value={value ?? ""} onChange={e => onChange(e.target.value)}
            placeholder={referralId ? "•••-••-••••" : "Enter SSN"} style={{ ...inputStyle, ...M }} />
        )}
        {referralId && canUnmask && revealed == null && (
          <button type="button" onClick={reveal} disabled={busy}
            style={{ padding: "8px 10px", borderRadius: 6, border: "1px solid #C9921A", background: "#fff", color: "#C9921A", fontSize: 11, fontWeight: 700, cursor: "pointer", whiteSpace: "nowrap", ...M }}>
            {busy ? "…" : "Reveal"}
          </button>
        )}
      </div>
      {!canUnmask && (
        <span style={{ fontSize: 9.5, color: "#64748b", marginTop: 4, display: "block" }}>
          Your role can store but not unmask a full SSN.
        </span>
      )}
    </Field>
  );
}

// ─── Referral list ──────────────────────────────────────────────────────────

function ConversionSummary({ items }) {
  const closed = items.filter(r => isClosedOutcome(r.outcome));
  const won = closed.filter(r => outcomeMeta(r.outcome)?.won);
  const lost = closed.filter(r => !outcomeMeta(r.outcome)?.won);
  const rate = closed.length ? Math.round((won.length / closed.length) * 100) : null;
  const byOutcome = lost.reduce((acc, r) => ({ ...acc, [r.outcome]: (acc[r.outcome] ?? 0) + 1 }), {});
  const rows = Object.entries(byOutcome).sort((a, b) => b[1] - a[1]);

  return (
    <div style={{ background: "#ffffff", borderRadius: 14, border: "1px solid #e6e9ef", padding: "16px 18px", boxShadow: "0 1px 2px rgba(15,23,42,0.04)" }}>
      <div style={{ fontSize: 12, color: "#64748b", fontWeight: 500, ...M }}>Conversion rate</div>
      <div style={{ display: "flex", alignItems: "baseline", gap: 8, marginTop: 5 }}>
        <span style={{ fontSize: 28, fontWeight: 700, letterSpacing: -0.6, color: rate == null ? "#94a3b8" : rate >= 50 ? "#0f9d70" : "#C9921A" }}>
          {rate == null ? "—" : `${rate}%`}
        </span>
        <span style={{ fontSize: 10, color: "#64748b", ...M }}>{won.length} converted / {closed.length} closed</span>
      </div>
      {rows.length > 0 && (
        <div style={{ marginTop: 8, borderTop: "1px dashed #e2e8f0", paddingTop: 7 }}>
          <div style={{ fontSize: 9, color: "#64748b", marginBottom: 4, ...M }}>Why we didn't get them</div>
          {rows.map(([val, n]) => (
            <div key={val} style={{ display: "flex", justifyContent: "space-between", gap: 8, padding: "2px 0" }}>
              <span style={{ fontSize: 10.5, color: outcomeMeta(val)?.color ?? "#64748b" }}>{labelFor("outcome", val)}</span>
              <span style={{ fontSize: 10.5, fontWeight: 700, color: "#0f172a", ...M }}>{n}</span>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}

function ReferralList({ items, onSelect, onNew }) {
  const [view, setView] = useState("open"); // open | closed | all

  const shown = items.filter(r => {
    const closed = isClosedOutcome(r.outcome);
    return view === "all" ? true : view === "closed" ? closed : !closed;
  });
  const counts = {
    open: items.filter(r => !isClosedOutcome(r.outcome)).length,
    closed: items.filter(r => isClosedOutcome(r.outcome)).length,
    all: items.length,
  };

  return (
    <div style={{ width: 320, flexShrink: 0, display: "flex", flexDirection: "column", gap: 8 }}>
      <button type="button" onClick={onNew}
        style={{ padding: "11px", borderRadius: 10, border: "none", background: "#0E6B78", color: "#fff", fontWeight: 600, fontSize: 13, cursor: "pointer", boxShadow: "0 1px 2px rgba(14,107,120,0.3)", ...M }}>
        + New Referral
      </button>

      <ConversionSummary items={items} />

      <div style={{ display: "flex", gap: 5 }}>
        {[["open", "Active"], ["closed", "Closed"], ["all", "All"]].map(([k, lbl]) => (
          <button key={k} type="button" onClick={() => setView(k)}
            style={{
              flex: 1, padding: "6px 0", borderRadius: 7, fontSize: 11, cursor: "pointer", fontWeight: 700, ...M,
              border: `1px solid ${view === k ? "#0E6B78" : "#e2e8f0"}`,
              background: view === k ? "#0E6B78" : "#fff",
              color: view === k ? "#fff" : "#64748b",
            }}>{lbl} {counts[k]}</button>
        ))}
      </div>

      {shown.length === 0 && (
        <div style={{ padding: 16, fontSize: 12, color: "#64748b", textAlign: "center" }}>
          {items.length === 0 ? "No referrals yet. Capture one with a single detail." : `No ${view === "closed" ? "closed" : "active"} referrals.`}
        </div>
      )}
      {shown.map(r => {
        const age = daysInStage(r.stage_entered_at);
        const meta = outcomeMeta(r.outcome);
        const closed = isClosedOutcome(r.outcome);
        return (
          <button key={r.id} type="button" onClick={() => onSelect(r)}
            style={{
              textAlign: "left", padding: "12px 14px", borderRadius: 12, cursor: "pointer", boxShadow: "0 1px 2px rgba(15,23,42,0.04)",
              background: closed ? "#f8fafc" : "#ffffff", border: "1px solid #e2e8f0",
              borderLeft: `3px solid ${closed ? (meta?.color ?? "#94a3b8") : r.priority === "crisis" ? "#f87171" : r.priority === "high" ? "#fb923c" : "#0E6B78"}`,
              opacity: closed ? 0.82 : 1,
            }}>
            <div style={{ color: "#0f172a", fontSize: 13, fontWeight: 700 }}>
              {r.display_label || buildDisplayLabel(r)}
            </div>
            <div style={{ color: "#64748b", fontSize: 12, marginTop: 3, ...M }}>
              {labelFor("stage", r.stage)}{r.city ? ` · ${r.city}` : ""}{age != null && !closed ? ` · ${age}d in stage` : ""}
            </div>
            {meta && (
              <div style={{ marginTop: 5, display: "inline-flex", alignItems: "center", gap: 5, padding: "2px 8px", borderRadius: 20, background: `${meta.color}1f`, border: `1px solid ${meta.color}55` }}>
                <span style={{ fontSize: 9.5, fontWeight: 700, color: meta.color, ...M }}>
                  {meta.won ? "✓" : "✕"} {meta.label}
                </span>
              </div>
            )}
            {closed && r.outcome_reason && (
              <div style={{ fontSize: 9.5, color: "#64748b", marginTop: 4 }}>{r.outcome_reason}</div>
            )}
          </button>
        );
      })}
    </div>
  );
}

// ─── The sectioned capture / edit form ───────────────────────────────────────

function ReferralForm({ role, companyId, existing, onSaved }) {
  const [draft, setDraft] = useState(emptyDraft);
  const [open, setOpen] = useState({ meta: true, identity: true });
  const [saving, setSaving] = useState(false);

  useEffect(() => {
    if (existing) {
      setDraft({ ...emptyDraft(), ...existing, ...(existing.details ?? {}), ssn: "", contactsDraft: [] });
    } else {
      setDraft(emptyDraft());
    }
  }, [existing]);

  const set = (k, v) => setDraft(d => ({ ...d, [k]: v }));
  const setNested = (group, k, v) => setDraft(d => ({ ...d, [group]: { ...d[group], [k]: v } }));
  const toggleArr = (k, v) => setDraft(d => {
    const cur = d[k] ?? [];
    return { ...d, [k]: cur.includes(v) ? cur.filter(x => x !== v) : [...cur, v] };
  });
  const toggleOpen = s => setOpen(o => ({ ...o, [s]: !o[s] }));

  const label = useMemo(() => buildDisplayLabel(draft), [draft]);
  const warnings = useMemo(() => softWarnings(draft), [draft]);
  const saveable = isSaveable(draft);

  async function save() {
    if (!saveable) return;
    setSaving(true);
    const payload = buildPayload(draft);
    let result;
    if (existing) result = await updateReferral(existing.id, payload);
    else result = await createReferral(companyId, payload);

    if (result.error || !result.data) {
      setSaving(false);
      alert("Save failed: " + (result.error?.message ?? "unknown error"));
      return;
    }
    const referralId = result.data.id;
    if (existing) {
      posthog.capture('referral_updated', {
        stage: draft.stage,
        priority: draft.priority,
        source_type: draft.source_type,
        stage_changed: existing.stage !== draft.stage,
        outcome_set: !!draft.outcome && !existing.outcome,
      });
    } else {
      posthog.capture('referral_created', {
        stage: draft.stage,
        priority: draft.priority,
        source_type: draft.source_type,
        service_level: draft.service_level,
        pay_source: draft.pay_source,
      });
    }
    if (draft.ssn && draft.ssn.trim()) await setSSN(referralId, draft.ssn);
    for (const c of draft.contactsDraft) {
      if (isSaveable(c)) await addContact(referralId, c);
    }
    setSaving(false);
    onSaved(referralId);
  }

  return (
    <div style={{ flex: 1, minWidth: 0 }}>
      {/* live label preview + save bar */}
      <div style={{ position: "sticky", top: 0, zIndex: 2, background: "#ffffff", borderRadius: 11, border: "1px solid #e2e8f0", boxShadow: "0 2px 8px rgba(0,0,0,0.06)", padding: "12px 16px", marginBottom: 12, display: "flex", alignItems: "center", justifyContent: "space-between", gap: 12 }}>
        <div style={{ minWidth: 0 }}>
          <div style={{ fontSize: 8.5, color: "#64748b", textTransform: "uppercase", letterSpacing: 1.5, ...M }}>Display label</div>
          <div style={{ fontSize: 15, fontWeight: 800, color: "#0f172a", overflow: "hidden", textOverflow: "ellipsis", whiteSpace: "nowrap" }}>{label}</div>
        </div>
        <button type="button" onClick={save} disabled={!saveable || saving}
          style={{ padding: "10px 18px", borderRadius: 8, border: "none", fontSize: 12, fontWeight: 700, whiteSpace: "nowrap", ...M, cursor: saveable && !saving ? "pointer" : "not-allowed", background: saveable ? "#00e5aa" : "#e2e8f0", color: saveable ? "#06281f" : "#94a3b8" }}>
          {saving ? "Saving…" : existing ? "Save changes" : "Save referral"}
        </button>
      </div>

      {warnings.length > 0 && (
        <div style={{ background: "#f0fdfa", border: "1px solid #99f6e4", borderRadius: 9, padding: "9px 12px", marginBottom: 12, fontSize: 11, color: "#475569" }}>
          {warnings.map((w, i) => <div key={i}>⚠ {w}</div>)}
          <div style={{ fontSize: 10, color: "#0b5a65", marginTop: 3 }}>These are reminders only — you can still save.</div>
        </div>
      )}

      <Section title="1 · Referral metadata" open={open.meta} onToggle={() => toggleOpen("meta")}>
        <Row>
          <Text label="Date received" type="date" value={draft.date_received} onChange={v => set("date_received", v)} />
          <Select label="Intake method" value={draft.intake_method} onChange={v => set("intake_method", v)} options={INTAKE_METHODS} />
          <Select label="Source type" value={draft.source_type} onChange={v => set("source_type", v)} options={SOURCE_TYPES} />
        </Row>
        <Row>
          <Select label="Priority" value={draft.priority} onChange={v => set("priority", v)} options={PRIORITIES} blank="Normal" />
          <Select label="Pipeline stage" value={draft.stage} onChange={v => set("stage", v)} options={ALL_STAGES} blank="New / Inquiry" />
        </Row>
        <div style={{ borderTop: "1px dashed #e2e8f0", paddingTop: 10 }}>
          <div style={{ ...labelStyle, color: "#0f172a" }}>Referring party (can be the whole record)</div>
          <Row>
            <Text label="Name" value={draft.referring_party.name} onChange={v => setNested("referring_party", "name", v)} />
            <Text label="Organization" value={draft.referring_party.organization} onChange={v => setNested("referring_party", "organization", v)} />
            <Text label="Role" value={draft.referring_party.role} onChange={v => setNested("referring_party", "role", v)} />
          </Row>
          <Row>
            <Text label="Phone" value={draft.referring_party.phone} onChange={v => setNested("referring_party", "phone", v)} />
            <Text label="Email" value={draft.referring_party.email} onChange={v => setNested("referring_party", "email", v)} />
          </Row>
        </div>
      </Section>

      <Section title="2 · Participant identity" open={open.identity} onToggle={() => toggleOpen("identity")}>
        <Row>
          <Text label="First name" value={draft.first_name} onChange={v => set("first_name", v)} />
          <Text label="Last name" value={draft.last_name} onChange={v => set("last_name", v)} />
          <Text label="Preferred name" value={draft.preferred_name} onChange={v => set("preferred_name", v)} />
        </Row>
        <Row>
          <Text label="Date of birth" type="date" value={draft.dob} onChange={v => set("dob", v)} />
          <TriToggle label="Minor?" value={draft.is_minor} onChange={v => set("is_minor", v)} />
          <Text label="Gender / pronouns" value={draft.pronouns} onChange={v => set("pronouns", v)} />
        </Row>
        <Row>
          <SSNField role={role} referralId={existing?.id} value={draft.ssn} onChange={v => set("ssn", v)} />
          <Text label="Medicaid / MMIS ID" value={draft.medicaid_id} onChange={v => set("medicaid_id", v)} />
          <Text label="Other ID numbers" value={draft.other_ids} onChange={v => set("other_ids", v)} />
        </Row>
      </Section>

      <Section title="3 · Location" open={open.location} onToggle={() => toggleOpen("location")}>
        <Row>
          <Text label="City" value={draft.city} onChange={v => set("city", v)} />
          <Text label="County" value={draft.county} onChange={v => set("county", v)} />
          <Text label="Region" value={draft.region} onChange={v => set("region", v)} />
          <Text label="State" value={draft.state} onChange={v => set("state", v)} />
        </Row>
        <Text label="Current address" value={draft.address} onChange={v => set("address", v)} />
        <Select label="Current living situation" value={draft.living_situation} onChange={v => set("living_situation", v)} options={LIVING_SITUATIONS} />
      </Section>

      <Section title="4 · Service & funding" open={open.service} onToggle={() => toggleOpen("service")}>
        <div>
          <span style={labelStyle}>Services requested</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {SERVICES.map(s => (
              <Chip key={s.value} active={draft.services.includes(s.value)} onClick={() => toggleArr("services", s.value)}>{s.label}</Chip>
            ))}
          </div>
        </div>
        <Row>
          <Text label="Service level / acuity" value={draft.service_level} onChange={v => set("service_level", v)}
            suggestions={SERVICE_LEVELS.map(o => o.label)} placeholder="Traditional, Blended, Intense…" />
          <Select label="Pay source" value={draft.pay_source} onChange={v => set("pay_source", v)} options={PAY_SOURCES} />
          <Text label="Waiver / program" value={draft.waiver} onChange={v => set("waiver", v)} />
        </Row>
        <Row>
          <Text label="Authorized units / budget" value={draft.authorized_units} onChange={v => set("authorized_units", v)} />
          <Text label="Target start date" type="date" value={draft.target_start_date} onChange={v => set("target_start_date", v)} />
        </Row>
        <div style={{ borderTop: "1px dashed #e2e8f0", paddingTop: 10 }}>
          <div style={{ ...labelStyle, color: "#0f172a" }}>TSC / Plan developer</div>
          <Row>
            <Text label="Name" value={draft.tsc.name} onChange={v => setNested("tsc", "name", v)} />
            <Text label="Agency" value={draft.tsc.agency} onChange={v => setNested("tsc", "agency", v)} />
            <Text label="Phone" value={draft.tsc.phone} onChange={v => setNested("tsc", "phone", v)} />
            <Text label="Email" value={draft.tsc.email} onChange={v => setNested("tsc", "email", v)} />
          </Row>
        </div>
      </Section>

      <Section title="5 · Clinical & behavioral" hint="Risk indicators drive placement & staffing — kept scannable." open={open.clinical} onToggle={() => toggleOpen("clinical")}>
        <Area label="Primary diagnosis / diagnoses" value={draft.diagnoses} onChange={v => set("diagnoses", v)} />
        <div>
          <span style={labelStyle}>Risk indicators</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {RISK_INDICATORS.map(ri => (
              <Chip key={ri.value} danger active={draft.risk_indicators.includes(ri.value)} onClick={() => toggleArr("risk_indicators", ri.value)}>{ri.label}</Chip>
            ))}
          </div>
        </div>
        <Area label="Behavioral / behavior support needs" value={draft.behavior_notes} onChange={v => set("behavior_notes", v)} />
        <Row>
          <Text label="Medical / nursing needs" value={draft.medical_needs} onChange={v => set("medical_needs", v)} />
          <Text label="Mobility & ADL needs" value={draft.mobility_adl} onChange={v => set("mobility_adl", v)} />
          <Text label="Communication needs" value={draft.communication_needs} onChange={v => set("communication_needs", v)} />
        </Row>
        <RepeatableMedications medications={draft.medications} onChange={list => set("medications", list)} />
      </Section>

      <Section title="6 · Guardianship & contacts" open={open.guardian} onToggle={() => toggleOpen("guardian")}>
        <Row>
          <TriToggle label="Self-guardian? (if adult)" value={draft.self_guardian} onChange={v => set("self_guardian", v)} />
        </Row>
        <RepeatableContacts contacts={draft.contactsDraft} onChange={list => set("contactsDraft", list)} />
      </Section>

      <Section title="7 · Placement / housing" open={open.placement} onToggle={() => toggleOpen("placement")}>
        <Row>
          <TriToggle label="Housing needed?" value={draft.housing_needed} onChange={v => set("housing_needed", v)} />
          <Text label="Preferred location / proximity" value={draft.preferred_location} onChange={v => set("preferred_location", v)} />
        </Row>
        <Text label="Potential home match" value={draft.potential_home_match} onChange={v => set("potential_home_match", v)} />
        <Area label="Roommate compatibility notes" value={draft.roommate_notes} onChange={v => set("roommate_notes", v)} />
      </Section>

      <Section title="8 · Follow-up" open={open.followup} onToggle={() => toggleOpen("followup")}>
        <Row>
          <Text label="Next follow-up date" type="date" value={draft.next_followup_date} onChange={v => set("next_followup_date", v)} />
        </Row>
        {existing && <ActivityLog referral={existing} />}
        {!existing && <div style={{ fontSize: 10.5, color: "#64748b" }}>Activity log & status history appear once the referral is saved.</div>}
      </Section>

      <Section title="10 · Outcome / conversion" hint="Closing a referral out moves it off the Active list and records why."
        open={open.outcome ?? !!draft.outcome} onToggle={() => toggleOpen("outcome")}>
        <div>
          <span style={labelStyle}>Convert / close out</span>
          <div style={{ display: "flex", flexWrap: "wrap", gap: 6 }}>
            {SELECTABLE_OUTCOMES.map(o => {
              const active = draft.outcome === o.value;
              return (
                <button key={o.value} type="button"
                  onClick={() => setDraft(d => ({
                    ...d,
                    outcome: active ? "" : o.value,
                    outcome_reason: active ? "" : (OUTCOME_REASONS[o.value] ? "" : d.outcome_reason),
                    stage: active ? d.stage : (o.stage ?? d.stage),
                    decision_date: active ? d.decision_date : (d.decision_date || new Date().toISOString().slice(0, 10)),
                  }))}
                  style={{
                    padding: "6px 12px", borderRadius: 20, fontSize: 11, cursor: "pointer", fontWeight: 700, ...M,
                    border: `1px solid ${active ? o.color : "#e2e8f0"}`,
                    background: active ? o.color : "#fff",
                    color: active ? "#fff" : "#64748b",
                  }}>
                  {o.won ? "✓ " : ""}{o.label}
                </button>
              );
            })}
          </div>
          {draft.outcome && (
            <div style={{ fontSize: 10.5, color: "#64748b", marginTop: 7 }}>
              Stage set to <strong>{labelFor("stage", draft.stage)}</strong>
              {isClosedOutcome(draft.outcome) ? " · this referral will show under Closed." : " · stays on the Active list."}
            </div>
          )}
        </div>

        <Row>
          {OUTCOME_REASONS[draft.outcome] ? (
            <Select label="Reason" value={draft.outcome_reason} onChange={v => set("outcome_reason", v)}
              options={OUTCOME_REASONS[draft.outcome].map(r => ({ value: r, label: r }))} blank="— select a reason —" />
          ) : (
            <Text label="Reason" value={draft.outcome_reason} onChange={v => set("outcome_reason", v)} />
          )}
          <Text label="Decision date" type="date" value={draft.decision_date} onChange={v => set("decision_date", v)} />
        </Row>
        <Area label="Outcome notes" value={draft.outcome_note} onChange={v => set("outcome_note", v)} />
        <Text label="Where did they go? (provider / program)" value={draft.outcome_destination} onChange={v => set("outcome_destination", v)} />
        <Text label="Client record link (placeholder)" value={draft.client_record_link} onChange={v => set("client_record_link", v)} />
      </Section>
    </div>
  );
}

function Chip({ active, danger, onClick, children }) {
  const activeBg = danger ? "#f87171" : "#0E6B78";
  return (
    <button type="button" onClick={onClick}
      style={{
        padding: "5px 11px", borderRadius: 20, fontSize: 11, cursor: "pointer", ...M,
        border: `1px solid ${active ? activeBg : "#e2e8f0"}`,
        background: active ? activeBg : "#fff",
        color: active ? "#fff" : "#64748b", fontWeight: 600,
      }}>{children}</button>
  );
}

function RepeatableContacts({ contacts, onChange }) {
  const add = () => onChange([...contacts, { kind: "family", name: "", relationship: "", phone: "", email: "", is_primary: false, ok_to_share: false }]);
  const upd = (i, k, v) => onChange(contacts.map((c, j) => j === i ? { ...c, [k]: v } : c));
  const rm = i => onChange(contacts.filter((_, j) => j !== i));
  return (
    <div style={{ borderTop: "1px dashed #e2e8f0", paddingTop: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ ...labelStyle, color: "#0f172a", marginBottom: 0 }}>Family / emergency contacts</span>
        <button type="button" onClick={add} style={{ fontSize: 11, color: "#C9921A", background: "none", border: "none", cursor: "pointer", fontWeight: 700, ...M }}>+ Add</button>
      </div>
      {contacts.map((c, i) => (
        <div key={i} style={{ background: "#fff", borderRadius: 8, border: "1px solid #e2e8f0", padding: 10, marginTop: 8 }}>
          <div style={{ display: "flex", gap: 6, marginBottom: 8 }}>
            {REPEATABLE_CONTACT_KINDS.map(k => (
              <Chip key={k.value} active={c.kind === k.value} onClick={() => upd(i, "kind", k.value)}>{k.label}</Chip>
            ))}
          </div>
          <Row>
            <Text label="Name" value={c.name} onChange={v => upd(i, "name", v)} />
            <Text label="Relationship" value={c.relationship} onChange={v => upd(i, "relationship", v)} />
          </Row>
          <Row>
            <Text label="Phone" value={c.phone} onChange={v => upd(i, "phone", v)} />
            <Text label="Email" value={c.email} onChange={v => upd(i, "email", v)} />
          </Row>
          <div style={{ display: "flex", gap: 14, marginTop: 8, alignItems: "center" }}>
            <CheckRow label="Primary contact" checked={c.is_primary} onChange={v => upd(i, "is_primary", v)} />
            <CheckRow label="OK to share info" checked={c.ok_to_share} onChange={v => upd(i, "ok_to_share", v)} />
            <button type="button" onClick={() => rm(i)} style={{ marginLeft: "auto", fontSize: 11, color: "#b04040", background: "none", border: "none", cursor: "pointer", ...M }}>Remove</button>
          </div>
        </div>
      ))}
    </div>
  );
}

function RepeatableMedications({ medications, onChange }) {
  const list = Array.isArray(medications) ? medications : [];
  const add = () => onChange([...list, { name: "", dosage: "", frequency: "", purpose: "" }]);
  const upd = (i, k, v) => onChange(list.map((m, j) => (j === i ? { ...m, [k]: v } : m)));
  const rm = i => onChange(list.filter((_, j) => j !== i));
  return (
    <div style={{ borderTop: "1px dashed #e2e8f0", paddingTop: 10 }}>
      <div style={{ display: "flex", justifyContent: "space-between", alignItems: "center" }}>
        <span style={{ ...labelStyle, color: "#0f172a", marginBottom: 0 }}>Medications</span>
        <button type="button" onClick={add} style={{ fontSize: 11, color: "#C9921A", background: "none", border: "none", cursor: "pointer", fontWeight: 700, ...M }}>+ Add Medication</button>
      </div>
      {list.length === 0 && <div style={{ fontSize: 10.5, color: "#64748b", marginTop: 6 }}>No medications added.</div>}
      {list.map((m, i) => (
        <div key={i} style={{ background: "#fff", borderRadius: 8, border: "1px solid #e2e8f0", padding: 10, marginTop: 8 }}>
          <Row>
            <Text label="Medication" value={m.name} onChange={v => upd(i, "name", v)} suggestions={COMMON_MEDICATIONS} placeholder="Start typing a name…" />
            <Text label="Dosage" value={m.dosage} onChange={v => upd(i, "dosage", v)} placeholder="e.g. 10 mg" />
          </Row>
          <Row>
            <Text label="Frequency" value={m.frequency} onChange={v => upd(i, "frequency", v)} suggestions={MEDICATION_FREQUENCIES} placeholder="e.g. Twice daily (BID)" />
            <Text label="Purpose" value={m.purpose} onChange={v => upd(i, "purpose", v)} placeholder="e.g. mood stabilization" />
          </Row>
          <div style={{ display: "flex", marginTop: 8 }}>
            <button type="button" onClick={() => rm(i)} style={{ marginLeft: "auto", fontSize: 11, color: "#b04040", background: "none", border: "none", cursor: "pointer", ...M }}>Remove</button>
          </div>
        </div>
      ))}
    </div>
  );
}

function CheckRow({ label, checked, onChange }) {
  return (
    <label style={{ display: "flex", alignItems: "center", gap: 6, fontSize: 11, color: "#6a5a30", cursor: "pointer" }}>
      <input type="checkbox" checked={!!checked} onChange={e => onChange(e.target.checked)} />
      {label}
    </label>
  );
}

function ActivityLog({ referral }) {
  const items = referral.activity ?? [];
  return (
    <div>
      <span style={labelStyle}>Activity log</span>
      {items.length === 0 && <div style={{ fontSize: 11, color: "#64748b" }}>No activity yet.</div>}
      {items.map(a => (
        <div key={a.id} style={{ fontSize: 11, color: "#5a4a20", padding: "5px 0", borderBottom: "1px solid #f1f5f9" }}>
          <span style={{ color: "#64748b", ...M }}>{new Date(a.created_at).toLocaleString()}</span> — {a.body}
        </div>
      ))}
    </div>
  );
}

// ─── Page container ───────────────────────────────────────────────────────────

export default function ReferralTracker({ userRole, onSignOut, onSwitchModule }) {
  const [companies, setCompanies] = useState([]);
  const [companyId, setCompanyId] = useState(null);
  const [referrals, setReferrals] = useState([]);
  const [selected, setSelected] = useState(null);   // existing referral or null
  const [mode, setMode] = useState("idle");          // idle | edit (form shown)

  useEffect(() => {
    loadConfig().then(cfg => {
      const cos = (cfg?.companies ?? []).filter(c => !c.archived);
      setCompanies(cos);
      setCompanyId(cfg?.selectedCompanyId ?? cos[0]?.id ?? null);
    });
  }, []);

  async function refresh(id = companyId) {
    if (!id) return;
    setReferrals(await listReferrals(id));
  }
  useEffect(() => { refresh(companyId); }, [companyId]);

  function openNew() { setSelected(null); setMode("edit"); }
  async function openExisting(r) {
    const full = await getReferral(r.id);
    setSelected(full ?? r);
    setMode("edit");
  }
  async function handleSaved() {
    setMode("idle"); setSelected(null);
    await refresh();
  }

  return (
    <div style={{ minHeight: "100vh", background: "#f6f7f9", padding: "20px 24px", fontFamily: "'Inter',system-ui,sans-serif" }}>
      <header style={{ display: "flex", alignItems: "center", justifyContent: "space-between", margin: "-20px -24px 24px", padding: "16px 24px", background: "rgba(255,255,255,0.85)", backdropFilter: "blur(12px)", borderBottom: "1px solid #e6e9ef", position: "sticky", top: 0, zIndex: 20 }}>
        <div style={{ display: "flex", alignItems: "center", gap: 16 }}>
          <div><div style={{ fontSize: 12, fontWeight: 600, color: "#0E6B78", ...M }}>Intrinsic</div><div style={{ fontSize: 22, fontWeight: 700, color: "#0f172a", letterSpacing: -0.4, ...M }}>Referrals & intake</div></div>
          <select value={companyId ?? ""} onChange={e => setCompanyId(e.target.value)}
            style={{ ...inputStyle, width: "auto", padding: "6px 10px" }}>
            {companies.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select>
        </div>
        <div style={{ display: "flex", gap: 8 }}>
          {onSwitchModule && (
            <button type="button" onClick={onSwitchModule}
              style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #e6e9ef", background: "#fff", color: "#0f172a", fontSize: 12, fontWeight: 700, cursor: "pointer", ...M }}>
              ← Financial Tool
            </button>
          )}
          {onSignOut && (
            <button type="button" onClick={onSignOut}
              style={{ padding: "8px 14px", borderRadius: 8, border: "1px solid #e6e9ef", background: "#fff", color: "#475569", fontSize: 12, cursor: "pointer", ...M }}>
              Sign out
            </button>
          )}
        </div>
      </header>

      <div style={{ display: "flex", gap: 20, alignItems: "flex-start" }}>
        <ReferralList items={referrals} onSelect={openExisting} onNew={openNew} />
        {mode === "edit" && companyId ? (
          <ReferralForm key={selected?.id ?? "new"} role={userRole} companyId={companyId} existing={selected} onSaved={handleSaved} />
        ) : (
          <div style={{ flex: 1, padding: 40, textAlign: "center", color: "#64748b", fontSize: 14, background: "#ffffff", borderRadius: 14, border: "1px dashed #d5dbe3" }}>
            Select a referral or capture a new one. A single detail is enough to save.
          </div>
        )}
      </div>
    </div>
  );
}
