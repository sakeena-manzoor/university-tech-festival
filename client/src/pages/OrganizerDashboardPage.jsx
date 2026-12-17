import { useEffect, useState } from "react";
import PageFrame from "../components/PageFrame.jsx";
import { apiRequest, getApiErrorMessage } from "../api.js";

const eventStates = ["Draft", "Upcoming", "Open", "Closed"];

function OrganizerDashboardPage({ navigate }) {
  const [status, setStatus] = useState("loading");
  const [counts, setCounts] = useState(null);
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    apiRequest("/api/organizer/dashboard", { signal: controller.signal })
      .then((response) => {
        if (!response.counts) {
          throw new Error("The organizer dashboard response is invalid.");
        }
        setCounts(response.counts);
        setStatus("success");
        setErrorMessage("");
      })
      .catch((error) => {
        if (error.name === "AbortError") return;
        setStatus("error");
        setErrorMessage(getApiErrorMessage(error));
      });

    return () => controller.abort();
  }, []);

  const totalEvents = counts
    ? eventStates.reduce((total, state) => total + (counts[state] || 0), 0)
    : 0;

  return (
    <PageFrame
      eyebrow="Organizer workspace"
      title="Organizer dashboard"
      description="A quick overview of your events and their registration states."
    >
      {status === "loading" && (
        <div className="empty-state" role="status">
          Loading your event counts...
        </div>
      )}

      {status === "error" && (
        <div className="empty-state catalog-error" role="alert">
          <strong>Could not load your dashboard</strong>
          <span>{errorMessage}</span>
        </div>
      )}

      {status === "success" && (
        <>
          <div className="dashboard-grid">
            {eventStates.map((state) => (
              <article className="stat-card" key={state}>
                <span className="stat-value">{counts[state] ?? 0}</span>
                <span className="stat-label">{state} events</span>
              </article>
            ))}
          </div>

          {totalEvents === 0 && (
            <div className="empty-state organizer-empty-state">
              <strong>You don't have any events yet.</strong>
              <span>Create an event draft to start building your program.</span>
            </div>
          )}
        </>
      )}

      <div className="callout-card">
        <div className="inline-actions">
          <div>
            <h3>Your event workspace</h3>
            <p>Create drafts, review schedules and manage your own events.</p>
          </div>
          <button
            className="button button-primary"
            type="button"
            onClick={() => navigate("/organizer/events")}
          >
            Manage events
          </button>
        </div>
      </div>
    </PageFrame>
  );
}

export default OrganizerDashboardPage;
