import { useEffect, useState } from "react";
import PageFrame from "../components/PageFrame.jsx";
import { apiRequest, getApiErrorMessage } from "../api.js";
import { formatPakistanDateTime, formatPkrFee } from "../dateTime.js";

const initialFilters = {
  search: "",
  format: "",
  state: "",
  sort: ""
};

const initialResults = {
  events: [],
  totalCount: 0,
  page: 1,
  pageSize: 6,
  totalPages: 0
};

function EventsPage({ navigate }) {
  const [filters, setFilters] = useState(initialFilters);
  const [page, setPage] = useState(1);
  const [results, setResults] = useState(initialResults);
  const [status, setStatus] = useState("loading");
  const [errorMessage, setErrorMessage] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams({ page: String(page) });

    if (filters.search.trim()) params.set("search", filters.search.trim());
    if (filters.format) params.set("format", filters.format);
    if (filters.state) params.set("state", filters.state);
    if (filters.sort) params.set("sort", filters.sort);

    apiRequest(`/api/events?${params.toString()}`, {
      token: null,
      signal: controller.signal
    })
      .then((response) => {
        if (!Array.isArray(response.events)) {
          throw new Error("The event catalog response is invalid.");
        }
        setResults(response);
        setStatus("success");
        setErrorMessage("");
      })
      .catch((error) => {
        if (error.name === "AbortError") return;
        setStatus("error");
        setErrorMessage(getApiErrorMessage(error));
      });

    return () => controller.abort();
  }, [filters, page]);

  const updateFilter = (field, value) => {
    setFilters((current) => ({ ...current, [field]: value }));
    setPage(1);
    setStatus("loading");
    setErrorMessage("");
  };

  const clearFilters = () => {
    const isDefault =
      Object.values(filters).every((value) => value === "") && page === 1;
    if (isDefault) return;

    setFilters(initialFilters);
    setPage(1);
    setStatus("loading");
    setErrorMessage("");
  };

  const changePage = (nextPage) => {
    setPage(nextPage);
    setStatus("loading");
    setErrorMessage("");
  };

  const hasActiveFilters = Object.values(filters).some(Boolean);

  return (
    <PageFrame
      eyebrow="Festival program"
      title="Explore events"
      description="Find a workshop or competition that sparks your curiosity."
    >
      <div className="filter-panel toolbar catalog-toolbar">
        <div className="field">
          <label htmlFor="event-search">Search titles</label>
          <input
            id="event-search"
            type="search"
            placeholder="Try a title or topic"
            value={filters.search}
            onChange={(event) => updateFilter("search", event.target.value)}
          />
        </div>
        <div className="field">
          <label htmlFor="event-format">Format</label>
          <select
            id="event-format"
            value={filters.format}
            onChange={(event) => updateFilter("format", event.target.value)}
          >
            <option value="">All formats</option>
            <option value="Workshop">Workshop</option>
            <option value="Competition">Competition</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="event-state">Registration state</label>
          <select
            id="event-state"
            value={filters.state}
            onChange={(event) => updateFilter("state", event.target.value)}
          >
            <option value="">All states</option>
            <option value="Upcoming">Upcoming</option>
            <option value="Open">Open</option>
            <option value="Closed">Closed</option><option value="Canceled">Canceled</option>
          </select>
        </div>
        <div className="field">
          <label htmlFor="event-sort">Sort by</label>
          <select
            id="event-sort"
            value={filters.sort}
            onChange={(event) => updateFilter("sort", event.target.value)}
          >
            <option value="">Default order</option>
            <option value="fee-asc">Fee: low to high</option>
            <option value="fee-desc">Fee: high to low</option>
            <option value="closing-asc">Closing: earliest first</option>
            <option value="closing-desc">Closing: latest first</option>
          </select>
        </div>
      </div>

      <div className="section-heading">
        <div>
          <h2>Published events</h2>
          <p>
            {status === "success"
              ? `${results.totalCount} result${results.totalCount === 1 ? "" : "s"} · ${results.pageSize} per page`
              : status === "loading"
                ? "Loading the event catalog..."
                : "Event results are unavailable."}
          </p>
        </div>
        <button
          className="button button-outline"
          type="button"
          onClick={clearFilters}
          disabled={!hasActiveFilters && page === 1}
        >
          Clear filters
        </button>
      </div>

      {status === "loading" && (
        <div className="empty-state" role="status">
          Loading published events...
        </div>
      )}

      {status === "error" && (
        <div className="empty-state catalog-error" role="alert">
          <strong>Could not load events</strong>
          <span>{errorMessage}</span>
        </div>
      )}

      {status === "success" && results.events.length === 0 && (
        <div className="empty-state">
          <strong>No events match those filters.</strong>
          <span>Try changing your search or clearing the filters.</span>
        </div>
      )}

      {status === "success" && results.events.length > 0 && (
        <>
          <div className="card-grid">
            {results.events.map((event) => (
              <article className="event-card" key={event.code}>
                <div className="card-meta">
                  <span className="pill">{event.format}</span>
                  <span className={`state-pill ${event.state.toLowerCase()}`}>
                    {event.state}
                  </span>
                </div>
                <div>
                  <p className="eyebrow">{event.code}</p>
                  <h3>{event.title}</h3>
                  <p className="event-closing">
                    Registration closes{" "}
                    <strong>{formatPakistanDateTime(event.closingAt)}</strong>
                  </p>
                </div>
                <div className="event-card-footer">
                  <strong>{formatPkrFee(event.fee)}</strong>
                  <button
                    className="button button-outline"
                    type="button"
                    onClick={() =>
                      navigate(`/events/${encodeURIComponent(event.code)}`)
                    }
                  >
                    View details
                  </button>
                </div>
              </article>
            ))}
          </div>

          {results.totalPages > 1 && (
            <nav className="catalog-pagination" aria-label="Event pages">
              <button
                className="button button-outline"
                type="button"
                disabled={results.page <= 1}
                onClick={() => changePage(results.page - 1)}
              >
                Previous
              </button>
              <span>
                Page {results.page} of {results.totalPages} · 6 per page
              </span>
              <button
                className="button button-outline"
                type="button"
                disabled={results.page >= results.totalPages}
                onClick={() => changePage(results.page + 1)}
              >
                Next
              </button>
            </nav>
          )}
        </>
      )}
    </PageFrame>
  );
}

export default EventsPage;
