import Event from "../models/Event.js";
import User from "../models/User.js";
import Registration from "../models/Registration.js";
import Festival from "../models/Festival.js";
import {
  act,
  check,
  emptyBook,
  occupied,
  open,
  queue,
  blockers,
} from "../utils/entries.js";

import { createHash } from "node:crypto";
import { bill, allocation, clash } from "../utils/ledger.js";
import { operate, view } from "../utils/program.js";
async function snapshot() {
  const festival = await Festival.findOne().select("+book +revision").lean();
  check(festival, "Festival clock is not configured");
  const events = await Event.find({ isPublished: true }).lean();
  const b = festival.book ?? emptyBook();
  // Import once on first successful write. The old collection stays untouched.
  if (!festival.book) {
    for (const r of await Registration.find().sort({ createdAt: 1 }).lean()) {
      const e = events.find((e) => String(e._id) === String(r.event));
      check(e, "Review legacy registration with unavailable event");
      const captain = String(r.participant);
      b.entries.push({
        id: String(r._id),
        code: e.code,
        captain,
        members: [captain],
        status: "Confirmed",
        time: r.createdAt,
        confirmed: r.createdAt,
        legacy: true,
      });
    }
  }
  for (const x of b.entries)
    if (x.confirmed != null && !b.bills?.some((i) => i.id === x.id)) {
      const e = events.find((e) => e.code === x.code);
      if (e) bill(b, x, e, festival.festivalClock);
    }
  return { festival, events, b };
}
async function participants() {
  return (
    await User.find({ role: "participant" })
      .select("name email division")
      .lean()
  ).map((u) => ({ ...u, id: String(u._id) }));
}
const endpoint = (fn) => async (req, res, next) => {
  try {
    await fn(req, res);
  } catch (err) {
    if (err.httpStatus)
      return res.status(err.httpStatus).json({ message: err.message });
    next(err);
  }
};
const participant = (req) =>
  check(req.user.role === "participant", "Participants only", 403);
const compatible = (x, events) => ({
  ...x,
  createdAt: x.time,
  event: events.find((e) => e.code === x.code),
});
export const getMyRegistrations = endpoint(async (req, res) => {
  participant(req);
  const { b, events } = await snapshot();
  res.json({
    registrations: b.entries
      .filter((x) => x.members.includes(String(req.user._id)))
      .reverse()
      .map((x) => compatible(x, events)),
  });
});
export const overview = endpoint(async (req, res) => {
  const { b, events, festival } = await snapshot();
  const time = festival.festivalClock;
  const me = String(req.user?._id);
  const owner = req.user?.role === "organizer";
  if (req.user && !owner) participant(req);
  const visible = events.filter((e) => !owner || String(e.organizer) === me);
  const stats = visible.map((e) => {
    const p = allocation(b, e.code),
      slot = p?.slot;
    return {
      code: e.code,
      title: e.title,
      format: e.format,
      capacity: e.capacity,
      fee: e.fee,
      closingAt: e.closingAt,
      occupied: occupied(b, e),
      waiting: queue(b, e).length,
      open: !p?.canceled && open(e, time),
      canceled: Boolean(p?.canceled),
      session: slot && {
        day: slot.day,
        start: slot.start,
        end: slot.end,
        venue: b.venues.find((v) => v.id === slot.venue)?.name,
      },
    };
  });
  if (!req.user) return res.json({ events: stats });
  const teams = owner ? [] : b.teams.filter((t) => t.members.includes(me));
  const invites = owner
    ? []
    : b.invites.filter(
        (i) =>
          i.to === me ||
          i.from === me ||
          (i.status === "Pending" && teams.some((t) => t.id === i.team)),
      );
  const entries = b.entries
    .filter((x) =>
      owner ? visible.some((e) => e.code === x.code) : x.members.includes(me),
    )
    .map((x) => {
      if (!owner || x.status !== "Waiting") return x;
      return {
        ...x,
        blocked: x.members.filter(
          (m) =>
            blockers(b, x).includes(m) ||
            clash(b, { code: x.code, members: [m] }),
        ),
        position: queue(b, x).findIndex((y) => y.id === x.id) + 1,
      };
    });
  const ids = new Set(
    [...entries, ...teams]
      .flatMap((x) => x.members)
      .concat(invites.flatMap((i) => [i.to, i.from])),
  );
  const names = Object.fromEntries(
    (await participants())
      .filter((p) => ids.has(p.id))
      .map((p) => [p.id, p.name]),
  );
  const notices = b.notices.filter((n) => n.recipient === me).reverse();
  const teamNames = Object.fromEntries(
    b.teams
      .filter((t) =>
        [...entries, ...invites, ...notices].some((x) => x.team === t.id),
      )
      .map((t) => [t.id, t.name]),
  );
  res.set("Cache-Control", "private, no-store").json({
    events: stats,
    entries,
    teams,
    invites,
    notices,
    names,
    teamNames,
    time,
    me,
  });
});

export const program = endpoint(async (req, res) => {
  const people = ["organizer", "admin"].includes(req.user?.role)
    ? await User.find({}).select("_id name role").lean()
    : [];
  res
    .set("Cache-Control", "private, no-store")
    .json(view(await snapshot(), req.user, req.query, people));
});
export const change = endpoint(async (req, res) =>
  res.json(await apply(req.user, req.body ?? {}, true)),
);
export async function apply(user, input, task3 = false) {
  check(
    typeof input.action === "string" && !Array.isArray(input),
    "Supply an action",
    400,
  );
  const key = input.transactionId;
  if (task3 || key !== undefined)
    check(
      typeof key === "string" && /^[a-zA-Z0-9_-]{1,100}$/.test(key),
      "Supply a transaction ID",
      400,
    );
  const digest =
    key &&
    createHash("sha256")
      .update(
        JSON.stringify([String(user._id), task3, input], (_, v) =>
          v && typeof v === "object" && !Array.isArray(v)
            ? Object.fromEntries(
                Object.keys(v)
                  .sort()
                  .map((k) => [k, v[k]]),
              )
            : v,
        ),
      )
      .digest("hex");
  // A failed comparison discards all changes including sequence numbers and notices.
  for (let attempt = 0; attempt < 30; attempt++) {
    const { festival, b, events } = await snapshot();
    const prior = b.receipts?.find((r) => r.key === key);
    if (prior) {
      check(prior.digest === digest, "Transaction ID already used");
      return prior.result;
    }
    const x = task3
      ? operate(
          { festival, b, events },
          user,
          input,
          input.action === "schedule"
            ? await User.find({ role: "judge" }).select("_id").lean()
            : [],
        )
      : act(
          b,
          events,
          festival.festivalClock,
          await participants(),
          user,
          input,
        );
    if (x === false && !key) return { success: true };
    const result = x
      ? { registration: compatible(x, events) }
      : { success: true, ...(key ? { transactionId: key } : {}) };
    if (key) (b.receipts ??= []).push({ key, digest, result });
    const saved = await Festival.updateOne(
      {
        _id: festival._id,
        revision: festival.revision ?? null,
        festivalClock: festival.festivalClock,
      },
      { $set: { book: b }, $inc: { revision: 1 } },
    );
    if (saved.matchedCount) return result;
  }
  check(false, "Festival is busy. Please retry.", 503);
}
export const mutate = endpoint(async (req, res) =>
  res.json(await apply(req.user, req.body ?? {})),
);
export const registerForEvent = endpoint(async (req, res) => {
  participant(req);
  res.status(201).json(
    await apply(req.user, {
      action: "submit",
      code: req.params.code.trim().toUpperCase(),
      transactionId: req.body?.transactionId,
    }),
  );
});
