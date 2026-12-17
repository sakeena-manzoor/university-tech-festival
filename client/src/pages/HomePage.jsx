import { useEffect, useState } from "react";
import PageFrame from "../components/PageFrame.jsx";
import { apiRequest, getApiErrorMessage } from "../api.js";
import {
  formatPakistanDate,
  formatPakistanDateTime
} from "../dateTime.js";

const initialLoadState = { status: "loading", data: null, error: "" };

function HomePage({ navigate }) {
  const [festivalState, setFestivalState] = useState(initialLoadState);
  const [eventState, setEventState] = useState(initialLoadState);

  useEffect(() => {
    const controller = new AbortController();

    apiRequest("/api/festival", { signal: controller.signal })
      .then((response) => {
        if (!response.festival) {
          throw new Error("The API did not return festival information.");
        }
        setFestivalState({
          status: "success",
          data: response.festival,
          error: ""
        });
      })
      .catch((error) => {
        if (error.name === "AbortError") return;
        setFestivalState({
          status: "error",
          data: null,
          error: getApiErrorMessage(error)
        });
      });

    apiRequest("/api/events/home", {
      token: null,
      signal: controller.signal
    })
      .then((response) => {
        if (!Array.isArray(response.nextDeadlines)) {
          throw new Error("The API returned invalid home event data.");
        }
        setEventState({
          status: "success",
          data: response,
          error: ""
        });
      })
      .catch((error) => {
        if (error.name === "AbortError") return;
        setEventState({
          status: "error",
          data: null,
          error: getApiErrorMessage(error)
        });
      });

    return () => controller.abort();
  }, []);

  const festival = festivalState.data;
  const homeData = eventState.data;

  return (
    <PageFrame className="home-page">
      <section className="hero">
        <div className="hero-copy">
          <div className="hero-date">
            <span className="orbit-dot" />
            {festival
              ? `${formatPakistanDate(festival.firstDate)} – ${formatPakistanDate(festival.lastDate)} · ${festival.timeZone}`
              : festivalState.status === "loading"
                ? "Loading festival dates..."
                : "Festival dates unavailable"}
          </div>
          <p className="eyebrow">Ideas meet innovation</p>
          <h1>
            {festival
              ? festival.title
              : festivalState.status === "loading"
                ? "Loading festival..."
                : "Festival information unavailable"}
          </h1>
          <p>
            Join students, mentors and makers for a university-wide celebration
            of technology, creativity and competition.
          </p>
          <div className="hero-actions">
            <button
              className="button button-primary"
              type="button"
              onClick={() => navigate("/events")}
            >
              Browse events <span aria-hidden="true">→</span>
            </button>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => navigate("/register")}
            >
              Register
            </button>
            <button
              className="button button-secondary"
              type="button"
              onClick={() => navigate("/signin")}
            >
              Sign in
            </button>
          </div>
        </div>

        <div className="hero-art" aria-label="Festival program preview">
          <div className="orbit-card">
            <span className="orbit-card-label">Festival program</span>
            <h2>Make room for ideas.</h2>
            <div className="orbit-row">
              <span className="orbit-dot" />
              Hands-on workshops
            </div>
            <div className="orbit-row">
              <span className="orbit-dot" />
              Friendly competitions
            </div>
            <div className="orbit-row">
              <span className="orbit-dot" />
              One campus community
            </div>
          </div>
        </div>
      </section>

      {festivalState.status === "error" && (
        <div className="notice-banner home-api-error" role="alert">
          Festival information could not be loaded: {festivalState.error}
        </div>
      )}

      <section className="section-block" aria-labelledby="festival-highlights">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Festival at a glance</p>
            <h2 id="festival-highlights">A place to learn, build and compete</h2>
          </div>
          <span className="pill">
            {festival?.timeZone || "Pakistan time"}
          </span>
        </div>
        <div className="stats-grid">
          <article className="stat-card">
            <span className="stat-value">
              {festival?.durationDays ?? "—"}
            </span>
            <span className="stat-label">Festival days</span>
          </article>
          <article className="stat-card">
            <span className="stat-value">
              {eventState.status === "success"
                ? homeData.totalPublishedEvents
                : "—"}
            </span>
            <span className="stat-label">Published events</span>
          </article>
          <article className="stat-card">
            <span className="stat-value stat-clock">
              {festival
                ? formatPakistanDateTime(festival.festivalClock)
                : "—"}
            </span>
            <span className="stat-label">Stored festival clock</span>
          </article>
        </div>
      </section>

      <section className="section-block">
        <div className="section-heading">
          <div>
            <p className="eyebrow">Find your next experience</p>
            <h2>Upcoming registration deadlines</h2>
            <p>
              {eventState.status === "success"
                ? `${homeData.totalPublishedEvents} published events`
                : eventState.status === "loading"
                  ? "Loading published event information..."
                  : "Published event information is unavailable."}
            </p>
          </div>
          <button
            className="button button-outline"
            type="button"
            onClick={() => navigate("/events")}
          >
            Browse all events
          </button>
        </div>

        {eventState.status === "loading" && (
          <div className="empty-state" role="status">
            Loading registration deadlines...
          </div>
        )}
        {eventState.status === "error" && (
          <div className="empty-state catalog-error" role="alert">
            <strong>Could not load registration deadlines</strong>
            <span>{eventState.error}</span>
          </div>
        )}
        {eventState.status === "success" &&
          homeData.nextDeadlines.length === 0 && (
            <div className="empty-state">
              <strong>No upcoming registration deadlines.</strong>
              <span>Check the event catalog for published events.</span>
            </div>
          )}
        {eventState.status === "success" &&
          homeData.nextDeadlines.length > 0 && (
            <div className="card-grid">
              {homeData.nextDeadlines.map((event) => (
                <article className="content-card deadline-card" key={event.code}>
                  <p className="eyebrow">{event.code}</p>
                  <h3>{event.title}</h3>
                  <p>
                    Registration closes{" "}
                    <strong>
                      {formatPakistanDateTime(event.closingAt)}
                    </strong>
                  </p>
                  <button
                    className="button button-outline"
                    type="button"
                    onClick={() =>
                      navigate(`/events/${encodeURIComponent(event.code)}`)
                    }
                  >
                    View event details
                  </button>
                </article>
              ))}
            </div>
          )}
      </section>
    </PageFrame>
  );
}

export default HomePage;
