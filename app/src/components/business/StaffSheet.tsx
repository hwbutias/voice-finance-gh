import { useState, useSyncExternalStore } from "react";
import { UserMinus, X } from "lucide-react";
import { activeStaff, STAFF_ROLES, type StaffMember, type StaffRole } from "../../../../src/business-staff.js";
import { formatPhone, normalizeGhanaPhone } from "../../../../src/phone.js";
import type { BusinessBackend } from "../../business/store";
import type { Strings } from "../../i18n";
import { dayLabel } from "../../business/messages";
import { ICON } from "../icon";

/** The owner's staff list: add someone by phone number with a role, or remove them (BIZ-001). */
export function StaffSheet({ store, t, onClose }: { store: BusinessBackend; t: Strings; onClose: () => void }) {
  const s = t.business.staff;
  const { staff, error } = useSyncExternalStore(store.subscribe, store.getState);
  const [name, setName] = useState("");
  const [phone, setPhone] = useState("");
  const [role, setRole] = useState<StaffRole>("clerk");
  const [busy, setBusy] = useState(false);
  const [removing, setRemoving] = useState<StaffMember | null>(null);
  const current = activeStaff(staff);
  const removed = staff.filter((m) => m.removedAt !== null);
  const field = "mt-1 min-h-11 w-full rounded-xl border border-line bg-canvas px-3 text-ink";
  const close = () => (store.clearError(), onClose());

  const add = async () => {
    setBusy(true);
    const ok = await store.addStaff(name, phone, role);
    setBusy(false);
    if (ok) {
      setName("");
      setPhone("");
    }
  };
  const remove = async (m: StaffMember) => {
    setBusy(true);
    const ok = await store.removeStaff(m.id);
    setBusy(false);
    if (ok) setRemoving(null);
  };

  return (
    <div className="absolute inset-0 z-30 flex items-end bg-black/40" role="dialog" aria-modal="true" aria-labelledby="staff-title">
      <div className="max-h-[92%] w-full overflow-y-auto rounded-t-3xl bg-surface px-5 pt-5 pb-6">
        <div className="flex items-start justify-between gap-2">
          <h2 id="staff-title" className="text-lg font-semibold">
            {s.title}
          </h2>
          <button type="button" onClick={close} aria-label={s.close} className="grid size-10 place-items-center rounded-full text-muted">
            <X {...ICON} size={20} />
          </button>
        </div>
        <p className="mt-1 text-sm text-muted">{s.intro}</p>

        <section aria-label={s.current} className="mt-4">
          <h3 className="text-sm font-semibold">{s.current}</h3>
          {current.length === 0 ? (
            <p className="mt-1 text-sm text-muted">{s.none}</p>
          ) : (
            <ul className="mt-2 divide-y divide-line rounded-2xl border border-line">
              {current.map((m) => (
                <li key={m.id} className="flex items-center gap-3 px-4 py-3">
                  <div className="min-w-0 flex-1">
                    <p className="font-medium">{m.name}</p>
                    <p className="text-sm text-muted">
                      {phoneText(m.phoneE164)} · {s.roles[m.role]}
                    </p>
                    <p className="text-xs text-muted">{s.addedOn(dayLabel(m.addedAt.slice(0, 10)))}</p>
                  </div>
                  <button type="button" onClick={() => setRemoving(m)} aria-label={s.remove(m.name)} className="grid size-10 place-items-center rounded-full border border-line text-error">
                    <UserMinus {...ICON} size={18} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </section>

        {removing ? (
          <section role="alertdialog" aria-labelledby="remove-staff-title" className="mt-4 rounded-2xl border border-error/30 bg-error/5 p-4">
            <h3 id="remove-staff-title" className="font-semibold">
              {s.removeTitle(removing.name)}
            </h3>
            <p className="mt-1 text-sm">{s.removeBody}</p>
            <div className="mt-3 grid grid-cols-2 gap-3">
              <button type="button" onClick={() => setRemoving(null)} className="min-h-11 rounded-xl border border-line bg-surface font-medium">
                {s.keep}
              </button>
              <button type="button" disabled={busy} onClick={() => void remove(removing)} className="min-h-11 rounded-xl bg-error font-medium text-white disabled:opacity-50">
                {s.confirmRemove}
              </button>
            </div>
          </section>
        ) : (
          <section aria-label={s.add} className="mt-5">
            <h3 className="text-sm font-semibold">{s.add}</h3>
            <label className="mt-2 block text-sm font-medium">
              {s.nameLabel}
              <input className={field} maxLength={60} value={name} onChange={(e) => setName(e.target.value)} />
            </label>
            <label className="mt-3 block text-sm font-medium">
              {s.phoneLabel}
              <input className={field} inputMode="tel" autoComplete="off" maxLength={20} value={phone} onChange={(e) => setPhone(e.target.value)} placeholder="024 123 4567" />
              <span className="mt-1 block text-xs font-normal text-muted">{s.phoneHint}</span>
            </label>
            <fieldset className="mt-3">
              <legend className="text-sm font-medium">{s.roleLabel}</legend>
              {STAFF_ROLES.map((r) => (
                <label key={r} className="mt-2 flex gap-3 rounded-xl border border-line p-3">
                  <input type="radio" name="staff-role" checked={role === r} onChange={() => setRole(r)} className="mt-1" />
                  <span>
                    <span className="block font-medium">{s.roles[r]}</span>
                    <span className="block text-xs text-muted">{s.roleHelp[r]}</span>
                  </span>
                </label>
              ))}
            </fieldset>
            <button
              type="button"
              disabled={name.trim().length < 2 || phone.trim().length < 9 || busy}
              onClick={() => void add()}
              className="mt-4 min-h-12 w-full rounded-xl bg-brand px-4 font-medium text-white disabled:opacity-50 dark:bg-[linear-gradient(90deg,#1463f3,#853bff)] dark:text-white dark:shadow-[0_0_22px_-4px_rgba(23,107,255,0.7)]"
            >
              {s.save}
            </button>
          </section>
        )}

        {error && (
          <p role="alert" className="mt-3 rounded-xl border border-error/30 bg-error/5 p-3 text-sm text-error">
            {error}
          </p>
        )}

        {removed.length > 0 && (
          <section aria-label={s.removed} className="mt-5">
            <h3 className="text-sm font-semibold">{s.removed}</h3>
            <ul className="mt-2 space-y-1 text-sm text-muted">
              {removed.map((m) => (
                <li key={m.id}>
                  {m.name} · {s.roles[m.role]} · {s.removedOn(dayLabel(m.removedAt!.slice(0, 10)))}
                </li>
              ))}
            </ul>
          </section>
        )}

        {store.mode === "local" && <p className="mt-4 text-xs text-muted">{s.localNote}</p>}
      </div>
    </div>
  );
}

function phoneText(e164: string): string {
  const p = normalizeGhanaPhone(e164);
  return p.ok ? formatPhone(p.phone) : e164;
}
