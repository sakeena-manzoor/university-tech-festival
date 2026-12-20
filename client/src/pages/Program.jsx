import { useEffect, useState } from "react";
import { apiRequest } from "../api.js";
import "./program.css";
const criteria = ["Design", "Execution", "Impact"];
const stamp = (t) =>
  new Date(t).toLocaleString("en-GB", {
    timeZone: "Asia/Karachi",
    dateStyle: "medium",
    timeStyle: "short",
  });
const money = (n) => "PKR " + n.toLocaleString("en-PK");
function Field({ name, label = name, options, value = "", ...rest }) {
  return (
    <label>
      {label}
      {options ? (
        <select name={name} defaultValue={value} required {...rest}>
          <option value="">Choose…</option>
          {options.map((o) => {
            const [key, title] = Array.isArray(o) ? o : [o, o];
            return (
              <option key={key} value={key}>
                {title}
              </option>
            );
          })}
        </select>
      ) : (
        <input
          name={name}
          defaultValue={value}
          required
          maxLength={500}
          {...rest}
        />
      )}
    </label>
  );
}
function Command({ run, action, data = {}, label, children, confirm }) {
  return (
    <form
      onSubmit={(event) => {
        event.preventDefault();
        if (confirm && !window.confirm(confirm)) return;
        const fields = Object.fromEntries(new FormData(event.currentTarget));
        for (const k of ["seats", "venue", "amount", "certified"])
          if (k in fields) fields[k] = Number(fields[k]);
        if (fields.j1) {
          fields.judges = [fields.j1, fields.j2, fields.j3];
          delete fields.j1;
          delete fields.j2;
          delete fields.j3;
        }
        run({ action, ...data, ...fields });
      }}
    >
      {children}
      <button>{label}</button>
    </form>
  );
}
function Venue({ v, run }) {
  return (
    <section>
      <Command
        run={run}
        action="venue"
        data={{ id: v?.id }}
        label={v ? "Save venue" : "Add venue"}
      >
        <Field name="key" label="Venue code" value={v?.key} />
        <Field name="name" value={v?.name} />
        <Field name="seats" type="number" min="1" value={v?.seats} />
      </Command>
      {v && (
        <Command
          run={run}
          action="removeVenue"
          data={{ id: v.id }}
          label="Remove"
          confirm={"Remove " + v.name + "?"}
        />
      )}
    </section>
  );
}
function Statement({ invoice: i, admin, canPay, run }) {
  const data = { id: i.id, code: i.code };
  const pending = i.payments.find((p) => p.status === "Pending");
  return (
    <section>
      <h3>
        {i.code} · Invoice #{i.id}{" "}
        <small>
          {i.voided
            ? "Void"
            : pending
              ? "Pending"
              : i.balance
                ? "Due"
                : "Settled"}
        </small>
      </h3>
      <p>
        Confirmed {stamp(i.confirmed)} · {i.rate}% discount
      </p>
      <div className="figures">
        {[
          "fee",
          "discount",
          "charge",
          "verified",
          "balance",
          "entitlement",
          "paid",
          "due",
        ].map((k, j) => (
          <div key={k}>
            {
              [
                "Original fee",
                "Discount",
                "Charge",
                "Verified",
                "Balance",
                "Refund entitlement",
                "Refunded",
                "Refund due",
              ][j]
            }
            <strong>{money(i[k])}</strong>
          </div>
        ))}
      </div>
      {i.payments.map((p) => (
        <p key={p.reference}>
          {stamp(p.time)} · {p.reference} · {money(p.amount)} · {p.status}{" "}
          {p.resolved && stamp(p.resolved)} {p.reason}
        </p>
      ))}
      {i.refunds.map((r) => (
        <p key={r.transactionId}>
          {stamp(r.time)} · Refunded {money(r.amount)} · {r.transactionId}
        </p>
      ))}
      {canPay && i.balance > 0 && !pending && (
        <Command
          run={run}
          action="pay"
          data={{ ...data, amount: i.balance }}
          label={"Simulate payment · " + money(i.balance)}
          confirm="Submit this simulated payment?"
        >
          <Field name="reference" label="Fresh payment reference" />
        </Command>
      )}
      {admin && pending && (
        <>
          <Command
            run={run}
            data={{ ...data, reference: pending.reference }}
            action="verify"
            label="Verify payment"
            confirm="Confirm receipt in full?"
          />
          <Command
            run={run}
            data={{ ...data, reference: pending.reference }}
            action="reject"
            label="Reject payment"
          >
            <Field name="reason" />
          </Command>
        </>
      )}
      {admin && i.due > 0 && (
        <Command
          run={run}
          data={data}
          action="refund"
          label="Record refund"
          confirm="Record this installment?"
        >
          <Field type="number" name="amount" min="1" max={i.due} />
          <Field
            name="transactionId"
            label="Transaction ID"
            pattern="[a-zA-Z0-9_-]{1,100}"
          />
        </Command>
      )}
    </section>
  );
}
function Organizer({ e, d, run }) {
  const { slot: s, attendance: a, code } = e;
  const contest = e.format === "Competition";
  return (
    <>
      <p>
        Requires {e.capacity * (contest ? 5 : 1)} seats · Allocation v
        {e.version} · Registration closes {stamp(e.closingAt)}
      </p>
      {!e.results.length && (!a || (contest && !e.panelLocked)) && (
        <Command
          key={e.version}
          run={run}
          action="schedule"
          label={a ? "Update panel" : "Save session"}
          data={{
            code,
            version: e.version,
            ...(a
              ? { venue: s.venue, day: s.day, start: s.start, end: s.end }
              : {}),
          }}
        >
          {!a && (
            <>
              <Field
                name="venue"
                options={d.venues.map((v) => [v.id, v.name + " · " + v.seats])}
                value={s?.venue}
              />
              <Field name="day" options={d.days} value={s?.day} />
              {["start", "end"].map((k) => (
                <Field
                  key={k}
                  name={k}
                  type="time"
                  step="1800"
                  min="09:00"
                  max="18:00"
                  value={s?.[k]}
                />
              ))}
            </>
          )}
          {contest &&
            [0, 1, 2].map((j) => (
              <Field
                key={j}
                name={"j" + (j + 1)}
                label={"Judge " + (j + 1)}
                value={s?.judges[j]}
                options={d.judges.map((u) => [u._id, u.name])}
              />
            ))}
        </Command>
      )}
      {e.panelNames?.length > 0 && (
        <p>
          Judges / {e.panelNames.join(", ")} {e.panelLocked && " / Locked"}
        </p>
      )}
      {s && !a && new Date(d.time) >= new Date(e.closingAt) && (
        <Command
          run={run}
          action="open"
          label="Open attendance"
          data={{ code }}
          confirm="Freeze this session and roster?"
        />
      )}
      {a && (
        <>
          <h3>Attendance · {a.final ? "Final" : "Open"}</h3>
          {e.entries.map((x) => (
            <section key={x.id}>
              <strong>
                #{x.id} {x.team} {x.settled ? " / Settled " : " / Unpaid "}{" "}
                {a.final && contest && (x.excluded || "Eligible")}
              </strong>
              {x.members.map((m) => (
                <div className="line" key={m.id}>
                  {m.name} {m.captain && contest ? "(captain)" : ""} ·{" "}
                  {a.marks[m.id] === undefined
                    ? "Undecided"
                    : a.marks[m.id]
                      ? "Present"
                      : "Absent"}
                  {!a.final &&
                    (x.settled ? [true, false] : [false]).map((present) => (
                      <Command
                        key={String(present)}
                        run={run}
                        action="mark"
                        data={{ code, id: x.id, member: m.id, present }}
                        label={present ? "Present" : "Absent"}
                      />
                    ))}
                </div>
              ))}
            </section>
          ))}
          {!a.final ? (
            <Command
              run={run}
              action="finalize"
              data={{ code }}
              label="Finalize attendance"
              confirm="Make attendance permanent?"
            />
          ) : (
            contest &&
            !e.results.length && (
              <Command
                run={run}
                action="publish"
                data={{ code }}
                label="Publish results"
                confirm="Lock submissions and publish rankings?"
              />
            )
          )}
        </>
      )}
    </>
  );
}
function Evaluation({ x, code, run, locked }) {
  const latest = x.vote?.history.at(-1);
  return (
    <section>
      <h3>
        {x.team} · #{x.id}{" "}
        <small>
          {latest ? "Submitted v" + latest.version : "Awaiting submission"}{" "}
          {x.vote?.draft && " · Draft saved"}
        </small>
      </h3>
      {x.vote?.history.map((v) => (
        <p key={v.version}>
          v{v.version} · {stamp(v.time)} ·{" "}
          {criteria.map((k) => k + " " + v.scores[k]).join(" / ")}
        </p>
      ))}
      {!locked && (
        <form
          onSubmit={(event) => {
            event.preventDefault();
            const action = event.nativeEvent.submitter.value;
            const scores = Object.fromEntries(
              [...new FormData(event.currentTarget)]
                .filter(([, v]) => v !== "")
                .map(([k, v]) => [k, Number(v)]),
            );
            run({ code, id: x.id, action, scores });
          }}
        >
          {criteria.map((k) => (
            <Field
              key={k}
              name={k}
              type="number"
              min="0"
              max="100"
              value={(x.vote?.draft ?? latest?.scores)?.[k]}
            />
          ))}
          <button formNoValidate value="draft">
            Save private draft
          </button>
          <button value="submitScores">
            {latest ? "Revise submission" : "Submit scores"}
          </button>
        </form>
      )}
    </section>
  );
}
function Results({ e, admin, run }) {
  const [version, setVersion] = useState("");
  const latest = e.results.at(-1);
  if (!latest) return null;
  const r = e.results[Number(version) - 1] ?? latest;
  return (
    <section>
      <h3>Results · {stamp(r.time)} PKT</h3>
      <label>
        Publication
        <select value={version} onChange={(ev) => setVersion(ev.target.value)}>
          <option value="">Latest · {latest.version}</option>
          {e.results.map((v) => (
            <option key={v.version} value={v.version}>
              Version {v.version}
            </option>
          ))}
        </select>
      </label>
      <div className="scroll">
        <table>
          <thead>
            <tr>
              {["Rank", "Team", "Design", "Execution", "Impact", "Total"].map(
                (k) => (
                  <th key={k}>{k}</th>
                ),
              )}
            </tr>
          </thead>
          <tbody>
            {r.rows.map((z) => (
              <tr key={z.id}>
                <td>{z.rank}</td>
                <td>
                  {z.team} #{z.id}
                </td>
                {z.averages.map((n, j) => (
                  <td key={j}>{n}</td>
                ))}
                <td>{z.score}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      {e.entries
        ?.filter(
          (x) =>
            e.appealOpen &&
            x.captain &&
            latest.rows.some((z) => z.id === x.id) &&
            !e.appeals.some((z) => z.id === x.id),
        )
        .map((x) => (
          <Command
            key={x.id}
            run={run}
            action="appeal"
            label={"Appeal #" + x.id}
            data={{ code: e.code, id: x.id }}
            confirm="Submit your one appeal?"
          >
            <Field name="criterion" options={criteria} />
            <Field
              name="reason"
              label={
                "Grounds · closes " +
                stamp(Date.parse(e.results[0].time) + 43200000)
              }
            />
          </Command>
        ))}
      {e.appeals?.map((z) => (
        <section key={z.id}>
          <strong>
            Appeal #{z.id} · {z.criterion}
          </strong>
          <p>
            {z.grounds} · {z.decision || "Pending"} {z.reason} {z.certified}
          </p>
          {admin &&
            !z.decision &&
            r === latest &&
            ["Accept", "Reject"].map((decision) => (
              <Command
                key={decision + r.version}
                run={run}
                action="rule"
                label={decision}
                data={{ code: e.code, id: z.id, version: r.version, decision }}
                confirm={decision + " appeal against v" + r.version + "?"}
              >
                {decision === "Accept" && (
                  <Field name="certified" type="number" min="0" max="100" />
                )}
                <Field name="reason" />
              </Command>
            ))}
        </section>
      ))}
    </section>
  );
}

function session(e) {
  const s = e.slot;
  return e.canceled
    ? "Canceled · " +
        stamp(e.canceled.time) +
        " · " +
        (e.canceled.reason || "") +
        " " +
        [e.canceled.venue, e.canceled.day, e.canceled.start, e.canceled.end]
          .filter(Boolean)
          .join(" ")
    : s
      ? s.day + " · " + s.start + "–" + s.end + " · " + s.name
      : "Unscheduled";
}
function Agenda({ events }) {
  const rows = events.flatMap((e) =>
    e.entries
      .filter((x) => ["Confirmed", "Waiting"].includes(x.status))
      .map((x) => ({
        e,
        x,
        group: x.status === "Waiting" ? 2 : e.slot ? 0 : 1,
      })),
  );
  return (
    <article>
      {["My timetable", "Unscheduled commitments", "Waiting list"].map(
        (label, i) => {
          const matches = rows.filter((r) => r.group === i);
          return (
            <section key={label}>
              <h3>{label}</h3>
              {matches.length
                ? matches.map(({ x, e }) => (
                    <p key={x.id}>
                      {session(e)} · {e.title} #{x.id} {x.excluded}
                    </p>
                  ))
                : "No entries"}
            </section>
          );
        },
      )}
    </article>
  );
}
function Reports({ d, run, filter }) {
  return (
    <article>
      <h2>Finance & audit</h2>
      <form
        onSubmit={(ev) => {
          ev.preventDefault();
          filter(
            new URLSearchParams(new FormData(ev.currentTarget)).toString(),
          );
        }}
      >
        <Field
          name="organizer"
          required={false}
          options={[...new Map(d.events.map((e) => [e.organizer, e.owner]))]}
        />
        <Field
          name="event"
          required={false}
          options={d.events.map((e) => e.code)}
        />
        <Field name="entry" required={false} label="Entry ID" />
        <Field name="reference" required={false} label="Payment reference" />
        <Field name="action" required={false} label="Audit action" />
        <button>Apply filters</button>
      </form>
      <div className="figures">
        {Object.entries({
          ...d.report.counts,
          receipts: money(d.report.receipts),
          refunded: money(d.report.paid),
          outstanding: money(d.report.outstanding),
          "net retained": money(d.report.net),
        }).map(([k, v]) => (
          <div key={k}>
            {k}
            <strong>{v}</strong>
          </div>
        ))}
      </div>
      <details>
        <summary>Audit history ({d.audit.length})</summary>
        {d.audit.map((z, j) => (
          <details key={j}>
            <summary>
              {stamp(z.time)} · {z.code} · {z.action} · {z.actor}
            </summary>
            <pre>
              {JSON.stringify({ before: z.before, after: z.after }, null, 2)}
            </pre>
          </details>
        ))}
      </details>
      <h3>Statements ({d.statements.length})</h3>
      {d.statements.map((i) => (
        <Statement admin key={i.id} invoice={i} run={run} />
      ))}
    </article>
  );
}
export default function Program({ user }) {
  const publicPage = window.location.pathname.replace(/\/$/, "") === "/program";
  const role = publicPage ? "guest" : user.role;
  const admin = role === "admin",
    participant = role === "participant",
    judge = role === "judge";
  const [d, setData] = useState(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false),
    [revision, refresh] = useState(0),
    [query, filter] = useState("");
  const [day, setDay] = useState(""),
    [venue, setVenue] = useState(""),
    [code, setCode] = useState("");
  const [tab, choose] = useState("Events");
  useEffect(() => {
    const controller = new AbortController();
    apiRequest(
      "/api/registrations/" + (publicPage ? "program" : "workspace?" + query),
      { signal: controller.signal },
    )
      .then((r) => {
        if (!controller.signal.aborted) {
          setData(r);
          setBusy(false);
        }
      })
      .catch((err) => {
        if (!controller.signal.aborted) {
          setError(err.message);
          setBusy(false);
        }
      });
    return () => controller.abort();
  }, [publicPage, query, revision, role]);
  async function run(input) {
    setBusy(true);
    setError("");
    const body = { transactionId: crypto.randomUUID(), ...input };
    const send = () =>
      apiRequest("/api/registrations/operations", { method: "POST", body });
    try {
      try {
        await send();
      } catch (err) {
        if (err.status) throw err;
        await send();
      }
      window.dispatchEvent(new Event("festival-change"));
      refresh((n) => n + 1);
    } catch (err) {
      setError(err.message);
      setBusy(false);
    }
  }
  const events = [...(d?.events ?? [])].sort((a, b) =>
    ((a.slot?.day ?? "z") + a.slot?.start).localeCompare(
      (b.slot?.day ?? "z") + b.slot?.start,
    ),
  );
  const visible = events.filter(
    (e) =>
      (!day || day === e.slot?.day) &&
      (!venue || Number(venue) === e.slot?.venue) &&
      (!code || code === e.code),
  );
  return (
    <main className="program">
      <header>
        <small>
          {d ? stamp(d.time) + " PKT" : "University Technology Festival"}
        </small>
        <h1>
          {
            {
              guest: "Festival program",
              admin: "Festival operations",
              organizer: "Sessions & attendance",
              judge: "Judging desk",
              participant: "My festival",
            }[role]
          }
        </h1>
        <button
          onClick={() => {
            setError("");
            refresh((n) => n + 1);
          }}
        >
          Refresh
        </button>
      </header>
      {error && (
        <p className="warning" role="alert">
          {error} <button onClick={() => setError("")}>Dismiss</button>
        </p>
      )}
      {((!d && !error) || busy) && <p role="status">Updating festival…</p>}
      {d && (
        <fieldset disabled={busy}>
          {admin && (
            <nav>
              {["Events", "Venues", "Finance & audit"].map((t) => (
                <button
                  key={t}
                  aria-pressed={tab === t}
                  onClick={() => choose(t)}
                >
                  {t}
                </button>
              ))}
            </nav>
          )}
          {admin && tab === "Venues" ? (
            <article>
              <h2>Venues</h2>
              <Venue run={run} />
              {d.venues.map((v) => (
                <Venue key={v.id + v.key + v.seats + v.name} v={v} run={run} />
              ))}
            </article>
          ) : admin && tab !== "Events" ? (
            <Reports d={d} run={run} filter={filter} />
          ) : (
            <>
              {participant && <Agenda events={events} />}
              <article className="line">
                <label>
                  Festival day
                  <select
                    value={day}
                    onChange={(ev) => setDay(ev.target.value)}
                  >
                    <option value="">All three days</option>
                    {d.days.map((v) => (
                      <option key={v}>{v}</option>
                    ))}
                  </select>
                </label>
                {!judge && (
                  <label>
                    Venue
                    <select
                      value={venue}
                      onChange={(ev) => setVenue(ev.target.value)}
                    >
                      <option value="">All venues</option>
                      {d.venues.map((v) => (
                        <option key={v.id} value={v.id}>
                          {v.name}
                        </option>
                      ))}
                    </select>
                  </label>
                )}
                <label>
                  Event or results
                  <select
                    value={code}
                    onChange={(ev) => setCode(ev.target.value)}
                  >
                    <option value="">All events</option>
                    {events.map((e) => (
                      <option key={e.code} value={e.code}>
                        {e.title} · {e.code}
                      </option>
                    ))}
                  </select>
                </label>
              </article>
              {!visible.length && <article>No matching events.</article>}
              {visible.map((e) => (
                <article key={e.code}>
                  <small>
                    {e.code} · {e.format}
                  </small>
                  <h2>{e.title}</h2>
                  <strong>{session(e)}</strong>
                  {!judge && (
                    <p>
                      {e.description} · {money(e.fee)} · {e.remaining}{" "}
                      {e.format === "Competition" ? "team places" : "places"}{" "}
                      remaining ·{" "}
                      <a href={"/events/" + e.code}>Event details</a>
                    </p>
                  )}
                  {admin && !e.canceled && !e.attendance && (
                    <Command
                      run={run}
                      action="cancel"
                      label="Cancel event"
                      data={{ code: e.code }}
                      confirm={
                        "Permanently cancel " +
                        e.title +
                        " and release all entries?"
                      }
                    >
                      <Field name="reason" required={false} />
                    </Command>
                  )}
                  {role === "organizer" && !e.canceled && (
                    <Organizer key={e.version} e={e} d={d} run={run} />
                  )}
                  {participant &&
                    e.entries.map(
                      (x) =>
                        x.invoice && (
                          <Statement
                            key={x.id}
                            invoice={x.invoice}
                            canPay={x.captain}
                            run={run}
                          />
                        ),
                    )}
                  {judge && (
                    <>
                      <p>
                        {e.entries.filter((x) => x.vote?.history.length).length}{" "}
                        / {e.entries.length} eligible teams scored
                      </p>
                      {e.entries.map((x) => (
                        <Evaluation
                          key={x.id}
                          x={x}
                          code={e.code}
                          run={run}
                          locked={!!e.results.length}
                        />
                      ))}
                    </>
                  )}
                  <Results e={e} admin={admin} run={run} />
                </article>
              ))}
            </>
          )}
        </fieldset>
      )}
    </main>
  );
}
