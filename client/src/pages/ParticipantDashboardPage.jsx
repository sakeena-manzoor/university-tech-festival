import { useEffect, useState } from "react";
import PageFrame from "../components/PageFrame.jsx";
import { apiRequest } from "../api.js";
import { formatPakistanDateTime as date, formatPkrFee } from "../dateTime.js";
import "./desk.css";

const tabs = {
  "/participant/dashboard": "Overview",
  "/entries": "My entries",
  "/teams": "My teams",
  "/invitations": "Invitations",
  "/notifications": "Notifications",
};
const dashboardTitle = (page) =>
  page === "/participant/dashboard"
    ? "Participant dashboard"
    : tabs[page] || "Manage entries";
export default function ParticipantDashboardPage(props) {
  const page = window.location.pathname.replace(/\/$/, "");
  return (
    <PageFrame eyebrow="Festival registration" title={dashboardTitle(page)}>
      <Desk key={page} {...props} page={page} />
    </PageFrame>
  );
}
const active = (x) => ["Waiting", "Confirmed"].includes(x.status);
export function Desk({ user, navigate, code, page }) {
  const owner = user?.role === "organizer",
    personal = user?.role === "participant";
  const url = "/api/registrations/" + (owner || personal ? "desk" : "stats");
  const [data, set] = useState(null),
    [message, say] = useState(""),
    [busy, lock] = useState(false);
  useEffect(() => {
    let live = true;
    function load() {
      apiRequest(url)
        .then((d) => {
          if (live) set(d);
        })
        .catch((e) => {
          if (live) say(e.message);
        });
    }
    load();
    window.addEventListener("focus", load);
    return () => {
      live = false;
      window.removeEventListener("focus", load);
    };
  }, [url, user]);
  async function run(action, item, value) {
    if (busy) return;
    if (
      [
        "withdraw",
        "leave",
        "transfer",
        "submit",
        "revoke",
        "decline",
        "accept",
      ].includes(action) &&
      !window.confirm("Confirm " + action + " for " + item.code + "?")
    )
      return;
    lock(true);
    try {
      await apiRequest("/api/registrations/actions/apply", {
        method: "POST",
        body: {
          transactionId: crypto.randomUUID(),
          action,
          code: item.code,
          id: item.id,
          value,
        },
      });
      window.dispatchEvent(new Event("festival-change"));
      try {
        set(await apiRequest(url));
        say("Changes saved.");
      } catch {
        say("Saved. Refresh to load the latest records.");
      }
    } catch (e) {
      say(e.message);
    } finally {
      lock(false);
    }
  }
  if (!data)
    return <p role="status">{message || "Loading registrations..."}</p>;
  const {
    events,
    entries = [],
    me,
    names = {},
    teams = [],
    notices = [],
    invites = [],
    teamNames = {},
  } = data;
  const name = (id) => (names[id] ? names[id] + " (" + id.slice(-6) + ")" : id);
  const confirmed = entries.filter((x) => x.status === "Confirmed").length;
  const dashboard = page === "/participant/dashboard";
  const button = (label, click) => (
    <button disabled={busy} className="button button-outline" onClick={click}>
      {label}
    </button>
  );
  const form = (label, action, item, type = "text") => (
    <form
      onSubmit={(ev) => {
        ev.preventDefault();
        run(action, item, ev.currentTarget.elements.namedItem("value").value);
      }}
    >
      <label>
        {label}
        <input required type={type} name="value" maxLength={250} />
      </label>
      <button disabled={busy} className="button button-primary">
        {action}
      </button>
    </form>
  );
  function entry(x, e) {
    return (
      <section className="record" key={x.id}>
        <span className={"pill " + x.status}>{x.status}</span> #{x.id}{" "}
        {teamNames[x.team]}
        {x.position && (
          <p>
            Queue #{x.position} · Division {x.division} ·{" "}
            {x.blocked.length
              ? "Blocked by " + x.blocked.map(name).join(", ")
              : "Eligible"}
          </p>
        )}
        <p>
          {x.team ? "Captain" : "Entrant"} · {name(x.captain)}{" "}
          {x.team && " / Roster · " + x.members.map(name).join(", ")}
        </p>
        <p>
          Submitted {date(x.time)}{" "}
          {x.confirmed && " · Confirmed " + date(x.confirmed)}{" "}
          {x.resolved && " · " + x.status + " " + date(x.resolved)}
        </p>
        {x.reason && <p>Reason · {x.reason}</p>}
        {active(x) &&
          e.open &&
          (owner
            ? form("Withdrawal reason", "withdraw", x)
            : me === x.captain && button("Withdraw", () => run("withdraw", x)))}
      </section>
    );
  }
  function invitation(i, manage = false) {
    const pending = i.status === "Pending",
      mine = i.to === me;
    return (
      <section key={i.id} className="record">
        <span className="pill">{i.status}</span> {i.code} · {teamNames[i.team]}{" "}
        #{i.team}
        <p>
          {name(i.from)} → {name(i.to)} · {date(i.time)}{" "}
          {i.resolved && " / " + date(i.resolved)}
        </p>
        {button("View competition", () => navigate("/events/" + i.code))}
        {pending && mine && (
          <>
            {button("Accept", () => run("accept", i))}
            {button("Decline", () => run("decline", i))}
          </>
        )}
        {pending && manage && button("Revoke", () => run("revoke", i))}
      </section>
    );
  }
  function team(t, e, locked) {
    const captain = t.captain === me;
    return (
      <section className="record">
        <h3>
          {t.name} #{t.id} · {locked ? "Locked" : "Unlocked"}
        </h3>
        <p>
          Captain · {name(t.captain)} · {t.members.length}/5 accepted
        </p>
        {t.members.map((p) => (
          <div key={p}>
            {name(p)}{" "}
            {captain &&
              p !== me &&
              !locked &&
              e.open &&
              button("Make captain", () => run("transfer", t, p))}
          </div>
        ))}
        {invites
          .filter((i) => i.team === t.id && i.status === "Pending")
          .map((i) => invitation(i, captain))}
        {locked ? (
          <p>Withdraw the active entry to change this roster.</p>
        ) : !e.open ? (
          <p>Registration closed.</p>
        ) : captain ? (
          <>
            {t.members.length < 5 &&
              form("Participant email", "invite", t, "email")}
            <p>
              Transfer captaincy before leaving. Submission locks the roster and
              expires pending invitations.
            </p>
            {t.members.length >= 3 ? (
              button("Submit whole team", () => run("submit", t))
            ) : (
              <p>At least three accepted members required.</p>
            )}
          </>
        ) : (
          button("Leave team", () => run("leave", t))
        )}
      </section>
    );
  }
  const cards = events
    .map((e) => {
      const t = teams.find((t) => t.code === e.code);
      const list = entries
        .filter((x) => x.code === e.code)
        .sort((a, b) => (a.position || Infinity) - (b.position || Infinity));
      const current = list.find(active);
      if (
        code
          ? code !== e.code
          : owner
            ? false
            : dashboard
              ? !e.open && !current
              : page === "/teams"
                ? !t
                : page === "/entries"
                  ? !list.length
                  : true
      )
        return null;
      return (
        <article key={e.code} className="content-card">
          <h2>
            {e.code} · {e.title}
          </h2>
          <p>
            {e.format} · {e.occupied}/{e.capacity} confirmed ·{" "}
            {e.canceled ? 0 : e.capacity - e.occupied} vacant · {e.waiting}{" "}
            waiting
          </p>
          {!code && (
            <p>
              {formatPkrFee(e.fee)} &middot; Closes {date(e.closingAt)}
            </p>
          )}
          {!e.canceled && (
            <p>
              {e.session
                ? [
                    e.session.day,
                    e.session.start + "-" + e.session.end + " PKT",
                    e.session.venue,
                  ].join(" / ")
                : "Unscheduled"}
            </p>
          )}
          {!e.open && (
            <p>
              {e.canceled
                ? "Event canceled."
                : "Registration is outside its open window."}
            </p>
          )}
          {personal && (
            <p>Your status · {current?.status || "No active entry"}</p>
          )}
          {!code && button("View event", () => navigate("/events/" + e.code))}
          {(owner || page === "/entries" ? list : list.filter(active)).map(
            (x) => entry(x, e),
          )}
          {owner && !list.length && <p>No entries yet.</p>}
          {personal &&
            page !== "/entries" &&
            (t
              ? team(t, e, !!current)
              : e.open &&
                !current &&
                (e.format === "Competition"
                  ? form("Team name", "create", e)
                  : button(
                      e.occupied === e.capacity
                        ? "Join waiting list"
                        : "Register",
                      () => run("submit", e),
                    )))}
        </article>
      );
    })
    .filter(Boolean);
  return (
    <div className="desk">
      {data.time && <p>Festival clock · {date(data.time)}</p>}
      {personal && (
        <>
          <nav>
            {Object.entries(tabs).map(([path, label]) => (
              <button
                key={path}
                className={
                  "button button-" + (page === path ? "primary" : "outline")
                }
                onClick={() => navigate(path)}
              >
                {label}
              </button>
            ))}
          </nav>
          <div className="entry-summary">
            {[
              [confirmed, "Confirmed"],
              [3 - confirmed + " / 3", "Remaining"],
              [entries.filter((x) => x.status === "Waiting").length, "Waiting"],
              [teams.length, "Teams"],
              [events.filter((e) => e.open).length, "Open events"],
              [notices.filter((n) => !n.read).length, "Unread"],
            ].map(([v, k]) => (
              <div key={k}>
                <strong>{v}</strong>
                {k}
              </div>
            ))}
          </div>
          {dashboard && (
            <p>
              {user.university} · Division {user.division} ·{" "}
              {
                invites.filter((i) => i.to === me && i.status === "Pending")
                  .length
              }{" "}
              pending invitations
            </p>
          )}
        </>
      )}
      <div className="feedback" role="status">
        {busy ? "Saving..." : message}
      </div>
      {page === "/teams" && (
        <div>{button("Find a competition", () => navigate("/events"))}</div>
      )}
      {page === "/notifications" ? (
        notices.length ? (
          notices.map((n) => (
            <article key={n.id} className="content-card">
              <span className="pill">{n.read ? "Read" : "Unread"}</span>{" "}
              {n.code} · {teamNames[n.team]} #{n.reference}
              <h3>{n.action}</h3>
              <p>{date(n.time)}</p>
              {!n.read && button("Mark read", () => run("read", n))}
            </article>
          ))
        ) : (
          "No notifications yet."
        )
      ) : page === "/invitations" ? (
        ["Received", "Sent"].map((label, index) => {
          const rows = invites.filter((i) => (index ? i.from : i.to) === me);
          return (
            <article key={label} className="content-card">
              <h2>{label}</h2>
              {rows.length
                ? rows.reverse().map((i) =>
                    invitation(
                      i,
                      teams.some((t) => t.id === i.team && t.captain === me),
                    ),
                  )
                : "No invitations yet."}
            </article>
          );
        })
      ) : cards.length ? (
        <div className="desk-grid">{cards}</div>
      ) : owner && code ? (
        <Desk code={code} navigate={navigate} />
      ) : (
        <p>
          No records here yet.{" "}
          {button("Browse events", () => navigate("/events"))}
        </p>
      )}
    </div>
  );
}
