export const allocation = (b, code) => b.program?.find((p) => p.code === code);
export const overlaps = (a, z) =>
  a && z && a.day === z.day && a.start < z.end && z.start < a.end;
export const clash = (b, x, slot = allocation(b, x.code)?.slot) =>
  slot &&
  b.entries.find(
    (y) =>
      y.status === "Confirmed" &&
      y.code !== x.code &&
      overlaps(slot, allocation(b, y.code)?.slot) &&
      x.members.some((m) => y.members.includes(m)),
  );
export function audit(b, code, action, actor, time, before, after) {
  (b.audit ??= []).push(
    structuredClone({ code, action, actor, time, before, after }),
  );
}
export function bill(b, x, e, time) {
  if (x.confirmed == null || b.bills?.some((i) => i.id === x.id)) return;
  const early = 2 * +x.confirmed < +e.openingAt + +e.closingAt;
  const charge = early ? Math.floor((3 * e.fee + 2) / 4) : e.fee;
  const voided = x.status === "Withdrawn";
  const i = {
    id: x.id,
    code: x.code,
    confirmed: x.confirmed,
    fee: e.fee,
    discount: e.fee - charge,
    rate: early ? 25 : 0,
    charge,
    verified: 0,
    balance: voided ? 0 : charge,
    voided,
    entitlement: 0,
    paid: 0,
    due: 0,
    payments: [],
    refunds: [],
  };
  (b.bills ??= []).push(i);
  audit(b, x.code, "invoice", "System", time, null, i);
}
export function revoke(b, x, full, time, actor) {
  const i = b.bills?.find((i) => i.id === x.id);
  if (!i) return;
  const before = structuredClone(i);
  i.voided = true;
  i.balance = 0;
  for (const p of i.payments)
    if (p.status === "Pending")
      Object.assign(p, { status: "Void", resolved: time });
  i.entitlement = full ? i.verified : Math.round((i.verified * 3) / 5);
  i.due = i.entitlement - i.paid;
  audit(b, x.code, "void", actor, time, before, i);
}
