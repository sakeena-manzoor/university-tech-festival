import {Desk} from "./ParticipantDashboardPage.jsx"
import { useEffect, useState } from "react";
import PageFrame from "../components/PageFrame.jsx";
import { apiRequest, getApiErrorMessage } from "../api.js";
import { formatPakistanDateTime, formatPkrFee } from "../dateTime.js";

const getCatalogState = async (event, signal) => {
  let page = 1;
  let totalPages = 1;

  while (page <= totalPages) {
    const params = new URLSearchParams({
      search: event.title,
      page: String(page)
    });
    const response = await apiRequest(`/api/events?${params.toString()}`, {
      token: null,
      signal
    });

    if (!Array.isArray(response.events)) {
      throw new Error("The event catalog response is invalid.");
    }

    const match = response.events.find((listedEvent) => listedEvent.code === event.code);
    if (match) return match.state;

    totalPages = response.totalPages;
    page += 1;
  }

  throw new Error("The event state was not found in the published catalog.");
};

function EventDetailsPage({ code, navigate, user }) {
  const [result, setResult] = useState(() => ({
    code,
    status: "loading",
    event: null,
    state: null,
    error: "",
    stateError: ""
  }));
  const currentResult = result.code === code ? result : null;

  useEffect(() => {
    const controller = new AbortController();
    let isActive = true;

    const loadEvent = async () => {
      try {
        const response = await apiRequest(
          `/api/events/${encodeURIComponent(code)}`,
          { token: null, signal: controller.signal }
        );

        if (!response.event) {
          throw new Error("The API did not return this event.");
        }

        let eventState = null;
        let stateError = "";
        try {
          eventState = await getCatalogState(response.event, controller.signal);
        } catch (error) {
          if (error.name === "AbortError") return;
          stateError = getApiErrorMessage(error);
        }

        if (!isActive) return;
        setResult({
          code,
          status: "success",
          event: response.event,
          state: eventState,
          error: "",
          stateError
        });
      } catch (error) {
        if (!isActive || error.name === "AbortError") return;
        setResult({
          code,
          status: "error",
          event: null,
          state: null,
          error: getApiErrorMessage(error),
          stateError: ""
        });
      }
    };

    loadEvent();
    return () => {
      isActive = false;
      controller.abort();
    };
  }, [code]);

  if (!currentResult || currentResult.status === "loading") {
    return (
      <PageFrame
        eyebrow={`Event code · ${code}`}
        title="Loading event"
        description="Loading public event details..."
      >
        <div className="empty-state" role="status">
          Loading event details...
        </div>
      </PageFrame>
    );
  }

  if (currentResult.status === "error") {
    return (
      <PageFrame
        eyebrow={`Event code · ${code}`}
        title="Event unavailable"
        description="This event could not be found or loaded."
      >
        <div className="empty-state catalog-error" role="alert">
          <strong>Could not load this event</strong>
          <span>{currentResult.error}</span>
        </div>
        <button
          className="button button-outline event-back-button"
          type="button"
          onClick={() => navigate("/events")}
        >
          Back to events
        </button>
      </PageFrame>
    );
  }

  const event = currentResult.event;
  const organizerName =
    event.organizer && typeof event.organizer === "object"
      ? event.organizer.name
      : "";

  return (
    <PageFrame
      eyebrow={`Event code · ${event.code}`}
      title={event.title}
      description={event.description}
    >
      <div className="detail-layout">
        <article className="content-card">
          <div className="card-meta">
            <span className="pill">{event.format}</span>
            <span
              className={`state-pill ${currentResult.state?.toLowerCase() || ""}`}
            >
              {currentResult.state || "State unavailable"}
            </span>
          </div>
          <h2>Registration window</h2>
          <p>
            Opens{" "}
            <strong>{formatPakistanDateTime(event.openingAt)}</strong>
          </p>
          <p>
            Closes{" "}
            <strong>{formatPakistanDateTime(event.closingAt)}</strong>
          </p>
          {currentResult.stateError && (
            <div className="notice-banner catalog-error" role="alert">
              Could not load the current registration state:{" "}
              {currentResult.stateError}
            </div>
          )}
          <button
            className="button button-outline event-back-button"
            type="button"
            onClick={() => navigate("/events")}
          >
            Back to events
          </button>
        </article>

        <aside className="content-card">
          <h2>Event details</h2>
          <dl className="detail-list">
            <div>
              <dt>Format</dt>
              <dd>{event.format}</dd>
            </div>
            <div>
              <dt>Fee</dt>
              <dd>{formatPkrFee(event.fee)}</dd>
            </div>
            <div>
              <dt>Capacity</dt>
              <dd>{event.capacity} entries</dd>
            </div>
            <div>
              <dt>Organizer</dt>
              <dd>{organizerName || "Organizer unavailable"}</dd>
            </div>
          </dl>
        </aside>
      </div>
      <Desk code={event.code} user={user} navigate={navigate} />
    </PageFrame>
  );
}

export default EventDetailsPage;
