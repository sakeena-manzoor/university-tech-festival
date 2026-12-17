import { useEffect, useState } from "react";
import PageFrame from "../components/PageFrame.jsx";
import { apiRequest, getApiErrorMessage } from "../api.js";
import {
  formatPakistanDateTime,
  formatPkrFee
} from "../dateTime.js";

function ParticipantDashboardPage({ navigate, user }) {
  const [registrations, setRegistrations] = useState([]);
  const [status, setStatus] = useState("loading");
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();

    apiRequest("/api/registrations/me", { signal: controller.signal })
      .then((response) => {
        if (!Array.isArray(response.registrations)) {
          throw new Error("The registrations response is invalid.");
        }
        setRegistrations(response.registrations);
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

  return (
    <PageFrame
      eyebrow="Participant space"
      title="Your festival dashboard"
      description="Keep track of your registrations and find your next event."
    >
      <div className="dashboard-grid">
        <article className="stat-card">
          <span className="stat-value">
            {status === "success" ? registrations.length : "—"}
          </span>
          <span className="stat-label">My registrations</span>
        </article>
        <article className="stat-card">
          <span className="stat-value stat-profile-value">
            {user.university || "—"}
          </span>
          <span className="stat-label">My university</span>
        </article>
        <article className="stat-card">
          <span className="stat-value">{user.division || "—"}</span>
          <span className="stat-label">My division</span>
        </article>
        <article className="stat-card">
          <span className="stat-value">PKT</span>
          <span className="stat-label">Event times</span>
        </article>
      </div>

      <div className="section-heading">
        <div>
          <h2>My registrations</h2>
          <p>These registrations belong to your signed-in participant account.</p>
        </div>
        <button
          className="button button-outline"
          type="button"
          onClick={() => navigate("/events")}
        >
          Browse events
        </button>
      </div>

      {status === "loading" && (
        <div className="empty-state" role="status">
          Loading your registrations...
        </div>
      )}

      {status === "error" && (
        <div className="empty-state catalog-error" role="alert">
          <strong>Could not load your registrations</strong>
          <span>{errorMessage}</span>
        </div>
      )}

      {status === "success" && registrations.length === 0 && (
        <div className="empty-state">
          <strong>You have no event registrations yet.</strong>
          <span>Browse the event catalog to find an event to join.</span>
        </div>
      )}

      {status === "success" && registrations.length > 0 && (
        <div className="card-grid">
          {registrations.map((registration) => {
            const event = registration.event;

            return (
              <article className="content-card registration-card" key={registration.id}>
                {event ? (
                  <>
                    <p className="eyebrow">{event.code}</p>
                    <h3>{event.title}</h3>
                    <div className="card-meta">
                      <span className="pill">{event.format}</span>
                    </div>
                    <dl className="detail-list">
                      <div>
                        <dt>Fee</dt>
                        <dd>{formatPkrFee(event.fee)}</dd>
                      </div>
                      <div>
                        <dt>Opens</dt>
                        <dd>{formatPakistanDateTime(event.openingAt)}</dd>
                      </div>
                      <div>
                        <dt>Closes</dt>
                        <dd>{formatPakistanDateTime(event.closingAt)}</dd>
                      </div>
                      <div>
                        <dt>Registered</dt>
                        <dd>{formatPakistanDateTime(registration.createdAt)}</dd>
                      </div>
                    </dl>
                    <button
                      className="button button-outline"
                      type="button"
                      onClick={() =>
                        navigate(`/events/${encodeURIComponent(event.code)}`)
                      }
                    >
                      View event details
                    </button>
                  </>
                ) : (
                  <>
                    <h3>Event unavailable</h3>
                    <p>This event is no longer available in the catalog.</p>
                  </>
                )}
              </article>
            );
          })}
        </div>
      )}
    </PageFrame>
  );
}

export default ParticipantDashboardPage;
