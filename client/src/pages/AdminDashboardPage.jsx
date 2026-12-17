import { useEffect, useState } from "react";
import PageFrame from "../components/PageFrame.jsx";
import { apiRequest, getApiErrorMessage } from "../api.js";
import { formatPakistanDate, formatPakistanDateTime } from "../dateTime.js";

const roleCards = [
  { role: "participant", label: "Participants" },
  { role: "organizer", label: "Organizers" },
  { role: "judge", label: "Judges" },
  { role: "admin", label: "Admins" }
];

const eventStates = ["Draft", "Upcoming", "Open", "Closed"];

const getRoleCounts = (users) => {
  const counts = {
    participant: 0,
    organizer: 0,
    judge: 0,
    admin: 0
  };
  for (const user of users) {
    if (Object.hasOwn(counts, user.role)) counts[user.role] += 1;
  }
  return counts;
};

const toPakistanDateTimeInput = (value) => {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const parts = new Intl.DateTimeFormat("en", {
    timeZone: "Asia/Karachi",
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23"
  }).formatToParts(date);
  const values = Object.fromEntries(
    parts
      .filter((part) => part.type !== "literal")
      .map((part) => [part.type, part.value])
  );
  return `${values.year}-${values.month}-${values.day}T${values.hour}:${values.minute}`;
};

function AdminDashboardPage({ navigate }) {
  const [accounts, setAccounts] = useState({ status: "loading", counts: null, error: "" });
  const [events, setEvents] = useState({ status: "loading", counts: null, error: "" });
  const [festival, setFestival] = useState({ status: "loading", data: null, error: "" });
  const [refreshKey, setRefreshKey] = useState(0);
  const [action, setAction] = useState("");
  const [notice, setNotice] = useState(null);
  const [initialForm, setInitialForm] = useState({
    title: "",
    firstDate: "",
    festivalClock: ""
  });
  const [firstDateInput, setFirstDateInput] = useState("");
  const [clockInput, setClockInput] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const { signal } = controller;

    apiRequest("/api/admin/users", { signal })
      .then((response) => {
        if (!Array.isArray(response.users)) {
          throw new Error("The admin users response is invalid.");
        }
        setAccounts({
          status: "success",
          counts: getRoleCounts(response.users),
          error: ""
        });
      })
      .catch((error) => {
        if (error.name === "AbortError") return;
        setAccounts({
          status: "error",
          counts: null,
          error: getApiErrorMessage(error)
        });
      });

    apiRequest("/api/admin/dashboard", { signal })
      .then((response) => {
        if (
          !response.counts ||
          !eventStates.every((state) => Number.isInteger(response.counts[state]))
        ) {
          throw new Error("The admin dashboard response is invalid.");
        }
        setEvents({
          status: "success",
          counts: response.counts,
          error: ""
        });
      })
      .catch((error) => {
        if (error.name === "AbortError") return;
        setEvents({
          status: "error",
          counts: null,
          error: getApiErrorMessage(error)
        });
      });

    apiRequest("/api/festival", { signal })
      .then((response) => {
        if (
          !response.festival ||
          typeof response.festival.title !== "string" ||
          typeof response.festival.firstDate !== "string" ||
          typeof response.festival.lastDate !== "string" ||
          typeof response.festival.festivalClock !== "string"
        ) {
          throw new Error("The festival configuration response is invalid.");
        }
        setFestival({ status: "success", data: response.festival, error: "" });
        setFirstDateInput(response.festival.firstDate);
        setClockInput(toPakistanDateTimeInput(response.festival.festivalClock));
      })
      .catch((error) => {
        if (error.name === "AbortError") return;
        if (error.status === 404) {
          setFestival({ status: "uninitialized", data: null, error: "" });
          return;
        }
        setFestival({
          status: "error",
          data: null,
          error: getApiErrorMessage(error)
        });
      });

    return () => controller.abort();
  }, [refreshKey]);

  const updateInitialForm = (event) => {
    const { name, value } = event.target;
    setInitialForm((current) => ({ ...current, [name]: value }));
  };

  const finishFestivalAction = (festivalData, message) => {
    setFestival({ status: "success", data: festivalData, error: "" });
    setEvents((current) => ({ ...current, status: "loading", error: "" }));
    setFirstDateInput(festivalData.firstDate);
    setClockInput(toPakistanDateTimeInput(festivalData.festivalClock));
    setNotice({ type: "success", message });
    setRefreshKey((key) => key + 1);
  };

  const handleInitializeFestival = async (event) => {
    event.preventDefault();
    setAction("initialize");
    setNotice(null);
    try {
      const response = await apiRequest("/api/festival", {
        method: "POST",
        body: {
          title: initialForm.title.trim(),
          firstDate: initialForm.firstDate,
          festivalClock: initialForm.festivalClock
        }
      });
      finishFestivalAction(response.festival, "Festival settings initialized.");
    } catch (error) {
      setNotice({ type: "error", message: getApiErrorMessage(error) });
    } finally {
      setAction("");
    }
  };

  const handleSaveDates = async (event) => {
    event.preventDefault();
    setAction("dates");
    setNotice(null);
    try {
      const response = await apiRequest("/api/festival/dates", {
        method: "PATCH",
        body: { firstDate: firstDateInput }
      });
      finishFestivalAction(response.festival, "Festival dates saved.");
    } catch (error) {
      setNotice({ type: "error", message: getApiErrorMessage(error) });
    } finally {
      setAction("");
    }
  };

  const handleAdvanceClock = async (event) => {
    event.preventDefault();
    setAction("clock");
    setNotice(null);
    try {
      const response = await apiRequest("/api/festival/clock", {
        method: "PATCH",
        body: { festivalClock: clockInput }
      });
      finishFestivalAction(response.festival, "Festival clock advanced.");
    } catch (error) {
      setNotice({ type: "error", message: getApiErrorMessage(error) });
    } finally {
      setAction("");
    }
  };

  return (
    <PageFrame
      eyebrow="Festival administration"
      title="Admin dashboard"
      description="Review account and event totals, and configure the festival clock."
    >
      <section className="section-block admin-dashboard-section">
        <div className="section-heading">
          <div>
            <h2>Accounts by role</h2>
            <p>Totals are calculated from the protected user list.</p>
          </div>
          <button
            className="button button-secondary"
            onClick={() => navigate("/admin/users")}
            type="button"
          >
            View users
          </button>
        </div>
        {accounts.status === "loading" && (
          <p className="empty-state" role="status">Loading account totals...</p>
        )}
        {accounts.status === "error" && (
          <p className="form-message error" role="alert">{accounts.error}</p>
        )}
        {accounts.status === "success" && (
          <div className="dashboard-grid">
            {roleCards.map(({ role, label }) => (
              <article className="stat-card" key={role}>
                <span className="stat-value">{accounts.counts[role]}</span>
                <span className="stat-label">{label}</span>
              </article>
            ))}
          </div>
        )}
      </section>

      <section className="section-block admin-dashboard-section">
        <div className="section-heading">
          <div>
            <h2>Festival events</h2>
            <p>State totals use the stored festival clock.</p>
          </div>
        </div>
        {events.status === "loading" && (
          <p className="empty-state" role="status">Loading event totals...</p>
        )}
        {events.status === "error" && (
          <p className="form-message error" role="alert">
            {festival.status === "uninitialized"
              ? "Initialize the festival to calculate event states."
              : events.error}
          </p>
        )}
        {events.status === "success" && (
          <>
            <div className="dashboard-grid">
              {eventStates.map((state) => (
                <article className="stat-card" key={state}>
                  <span className="stat-value">{events.counts[state]}</span>
                  <span className="stat-label">{state}</span>
                </article>
              ))}
            </div>
            {Object.values(events.counts).every((count) => count === 0) && (
              <p className="empty-state">No events have been created yet.</p>
            )}
          </>
        )}
      </section>

      <section className="section-block admin-dashboard-section">
        <div className="section-heading">
          <div>
            <h2>Festival configuration</h2>
            <p>Festival dates and clock use Pakistan time (Asia/Karachi).</p>
          </div>
        </div>

        {notice && (
          <p className={`form-message ${notice.type}`} role="status">
            {notice.message}
          </p>
        )}

        {festival.status === "loading" && (
          <p className="empty-state" role="status">Loading festival settings...</p>
        )}
        {festival.status === "error" && (
          <p className="form-message error" role="alert">{festival.error}</p>
        )}
        {festival.status === "uninitialized" && (
          <form
            className="form-card admin-festival-form"
            onSubmit={handleInitializeFestival}
          >
            <h3>Initialize festival</h3>
            <label className="form-field">
              <span>Festival title</span>
              <input
                name="title"
                onChange={updateInitialForm}
                required
                value={initialForm.title}
              />
            </label>
            <label className="form-field">
              <span>First festival date</span>
              <input
                name="firstDate"
                onChange={updateInitialForm}
                required
                type="date"
                value={initialForm.firstDate}
              />
            </label>
            <label className="form-field">
              <span>Initial festival clock (PKT, minute precision)</span>
              <input
                name="festivalClock"
                onChange={updateInitialForm}
                required
                type="datetime-local"
                value={initialForm.festivalClock}
              />
            </label>
            <button
              className="button button-primary"
              disabled={Boolean(action)}
              type="submit"
            >
              {action === "initialize" ? "Initializing..." : "Initialize Festival"}
            </button>
          </form>
        )}
        {festival.status === "success" && festival.data && (
          <div className="admin-festival-grid">
            <article className="content-card">
              <p className="eyebrow">Current festival</p>
              <h3>{festival.data.title}</h3>
              <dl className="detail-list">
                <div>
                  <dt>First date</dt>
                  <dd>{formatPakistanDate(festival.data.firstDate)}</dd>
                </div>
                <div>
                  <dt>Last date</dt>
                  <dd>{formatPakistanDate(festival.data.lastDate)}</dd>
                </div>
                <div>
                  <dt>Duration</dt>
                  <dd>{festival.data.durationDays} consecutive days</dd>
                </div>
                <div>
                  <dt>Stored clock</dt>
                  <dd>{formatPakistanDateTime(festival.data.festivalClock)}</dd>
                </div>
                <div>
                  <dt>Timezone</dt>
                  <dd>{festival.data.timeZone}</dd>
                </div>
              </dl>
            </article>

            <form className="content-card admin-settings-form" onSubmit={handleSaveDates}>
              <h3>Festival dates</h3>
              <label className="form-field">
                <span>First festival date</span>
                <input
                  onChange={(event) => setFirstDateInput(event.target.value)}
                  required
                  type="date"
                  value={firstDateInput}
                />
              </label>
              <button
                className="button button-primary"
                disabled={Boolean(action)}
                type="submit"
              >
                {action === "dates" ? "Saving..." : "Save"}
              </button>
            </form>

            <form className="content-card admin-settings-form" onSubmit={handleAdvanceClock}>
              <h3>Advance clock</h3>
              <label className="form-field">
                <span>New festival clock (PKT)</span>
                <input
                  onChange={(event) => setClockInput(event.target.value)}
                  required
                  type="datetime-local"
                  value={clockInput}
                />
              </label>
              <button
                className="button button-primary"
                disabled={Boolean(action)}
                type="submit"
              >
                {action === "clock" ? "Advancing..." : "Advance Clock"}
              </button>
            </form>
          </div>
        )}
      </section>
    </PageFrame>
  );
}

export default AdminDashboardPage;
