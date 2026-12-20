import { useEffect, useState } from "react";
import PageFrame from "../components/PageFrame.jsx";
import { apiRequest, getApiErrorMessage } from "../api.js";
import { formatPkrFee } from "../dateTime.js";

const emptyForm = {
  code: "",
  title: "",
  description: "",
  format: "Workshop",
  capacity: "1",
  fee: "0",
  openingAt: "",
  closingAt: ""
};

const eventStates = ["Draft", "Upcoming", "Open", "Closed", "Canceled"];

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

const toPakistanIsoDateTime = (value) => {
  if (!value) return null;
  const date = new Date(`${value}:00+05:00`);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};

const getInitialForm = (event) => ({
  code: event.code,
  title: event.title,
  description: event.description,
  format: event.format,
  capacity: String(event.capacity),
  fee: String(event.fee),
  openingAt: toPakistanDateTimeInput(event.openingAt),
  closingAt: toPakistanDateTimeInput(event.closingAt)
});

function ManageEventsPage({ navigate }) {
  const [events, setEvents] = useState([]);
  const [search, setSearch] = useState("");
  const [stateFilter, setStateFilter] = useState("");
  const [listStatus, setListStatus] = useState("loading");
  const [listError, setListError] = useState("");
  const [refreshKey, setRefreshKey] = useState(0);
  const [notice, setNotice] = useState(null);
  const [pendingAction, setPendingAction] = useState("");
  const [formMode, setFormMode] = useState("");
  const [editingEvent, setEditingEvent] = useState(null);
  const [formData, setFormData] = useState(emptyForm);
  const [formError, setFormError] = useState("");
  const [isSaving, setIsSaving] = useState(false);

  useEffect(() => {
    const controller = new AbortController();
    const params = new URLSearchParams();
    if (search.trim()) params.set("search", search.trim());
    const query = params.toString();
    const path = `/api/organizer/events${query ? `?${query}` : ""}`;

    apiRequest(path, { signal: controller.signal })
      .then((response) => {
        if (!Array.isArray(response.events)) {
          throw new Error("The owned events response is invalid.");
        }
        setEvents(response.events);
        setListStatus("success");
        setListError("");
      })
      .catch((error) => {
        if (error.name === "AbortError") return;
        setListStatus("error");
        setListError(getApiErrorMessage(error));
      });

    return () => controller.abort();
  }, [search, refreshKey]);

  const visibleEvents = events.filter(
    (event) => !stateFilter || event.state === stateFilter
  );
  const openedPublishedEvent =
    formMode === "edit" &&
    editingEvent?.isPublished &&
    ["Open", "Closed"].includes(editingEvent.state);

  const openCreateForm = () => {
    setNotice(null);
    setFormError("");
    setEditingEvent(null);
    setFormData(emptyForm);
    setFormMode("create");
  };

  const openEditForm = (event) => {
    setNotice(null);
    setFormError("");
    setEditingEvent(event);
    setFormData(getInitialForm(event));
    setFormMode("edit");
  };

  const closeForm = () => {
    setFormMode("");
    setEditingEvent(null);
    setFormError("");
  };

  const updateFormField = (event) => {
    const { name, value } = event.target;
    setFormData((current) => ({
      ...current,
      [name]: name === "code" ? value.toUpperCase() : value
    }));
    setFormError("");
  };

  const refreshEvents = () => {
    setListStatus("loading");
    setListError("");
    setRefreshKey((current) => current + 1);
  };

  const handleSubmit = async (event) => {
    event.preventDefault();
    setFormError("");
    setNotice(null);

    const title = formData.title.trim();
    const description = formData.description.trim();
    const capacity = Number(formData.capacity);
    const fee = Number(formData.fee);
    const openingAt = toPakistanIsoDateTime(formData.openingAt);
    const closingAt = toPakistanIsoDateTime(formData.closingAt);

    if (!title || !description) {
      setFormError("Title and description cannot be empty.");
      return;
    }
    if (formMode === "create" && !/^[A-Z0-9]+$/.test(formData.code.trim())) {
      setFormError("Event code must contain only letters and numbers.");
      return;
    }
    if (!Number.isInteger(capacity) || capacity < 1 || capacity > 26) {
      setFormError("Capacity must be a whole number between 1 and 26.");
      return;
    }
    if (!Number.isInteger(fee) || fee < 0 || fee > 6000) {
      setFormError("Fee must be a whole number between PKR 0 and PKR 6000.");
      return;
    }
    if (!openingAt || !closingAt) {
      setFormError("Enter valid opening and closing times.");
      return;
    }
    if (new Date(openingAt) >= new Date(closingAt)) {
      setFormError("Closing time must be after opening time.");
      return;
    }

    const editableFields = {
      title,
      description,
      format: formData.format,
      capacity,
      fee,
      openingAt,
      closingAt
    };
    const requestBody =
      formMode === "create"
        ? {
            code: formData.code.trim().toUpperCase(),
            ...editableFields
          }
        : openedPublishedEvent
          ? { title, description }
          : editableFields;

    setIsSaving(true);
    try {
      if (formMode === "create") {
        await apiRequest("/api/events", {
          method: "POST",
          body: requestBody
        });
        setNotice({ type: "success", message: "Event draft created." });
      } else {
        await apiRequest(
          `/api/events/${encodeURIComponent(editingEvent.code)}`,
          { method: "PATCH", body: requestBody }
        );
        setNotice({ type: "success", message: "Event saved." });
      }

      closeForm();
      refreshEvents();
    } catch (error) {
      setFormError(getApiErrorMessage(error));
    } finally {
      setIsSaving(false);
    }
  };

  const runEventAction = async (event, action) => {
    setNotice(null);
    setPendingAction(`${event.code}-${action}`);
    const actionPath = action === "publish" ? "publish" : "unpublish";

    try {
      await apiRequest(
        `/api/events/${encodeURIComponent(event.code)}/${actionPath}`,
        { method: "POST" }
      );
      setNotice({
        type: "success",
        message:
          action === "publish"
            ? "Event published."
            : "Event unpublished."
      });
      refreshEvents();
    } catch (error) {
      setNotice({ type: "error", message: getApiErrorMessage(error) });
    } finally {
      setPendingAction("");
    }
  };

  return (
    <PageFrame
      eyebrow="Organizer workspace"
      title="Manage your events"
      description="Only events owned by your organizer account appear here."
    >
      {notice && (
        <div
          className={`notice-banner${notice.type === "error" ? " notice-banner-error" : ""}`}
          role={notice.type === "error" ? "alert" : "status"}
        >
          {notice.message}
        </div>
      )}

      <div className="section-heading">
        <div>
          <h2>My events</h2>
          <p>
            {listStatus === "success"
              ? `${visibleEvents.length} event${visibleEvents.length === 1 ? "" : "s"}`
              : "Manage your event drafts and publications."}
          </p>
        </div>
        <button
          className="button button-primary"
          type="button"
          onClick={openCreateForm}
        >
          Create Event
        </button>
      </div>

      {formMode && (
        <form
          className="form-card form-stack event-editor"
          onSubmit={handleSubmit}
        >
          <h2>{formMode === "create" ? "Create Event" : "Edit Event"}</h2>
          {openedPublishedEvent && (
            <p className="notice-banner">
              This event has opened. Only title and description can be edited.
            </p>
          )}
          <div className="event-form-grid">
            <div className="field">
              <label htmlFor="managed-event-code">Event code</label>
              <input
                id="managed-event-code"
                name="code"
                value={formData.code}
                onChange={updateFormField}
                pattern="[A-Z0-9]+"
                required
                disabled={formMode === "edit" || isSaving}
                autoComplete="off"
              />
            </div>
            <div className="field">
              <label htmlFor="managed-event-title">Title</label>
              <input
                id="managed-event-title"
                name="title"
                value={formData.title}
                onChange={updateFormField}
                required
                disabled={isSaving}
              />
            </div>
            <div className="field event-form-full">
              <label htmlFor="managed-event-description">Description</label>
              <textarea
                id="managed-event-description"
                name="description"
                value={formData.description}
                onChange={updateFormField}
                required
                disabled={isSaving}
              />
            </div>
            <div className="field">
              <label htmlFor="managed-event-format">Format</label>
              <select
                id="managed-event-format"
                name="format"
                value={formData.format}
                onChange={updateFormField}
                disabled={openedPublishedEvent || isSaving}
              >
                <option value="Workshop">Workshop</option>
                <option value="Competition">Competition</option>
              </select>
            </div>
            <div className="field">
              <label htmlFor="managed-event-capacity">Capacity (1–26)</label>
              <input
                id="managed-event-capacity"
                name="capacity"
                type="number"
                min="1"
                max="26"
                step="1"
                value={formData.capacity}
                onChange={updateFormField}
                required
                disabled={openedPublishedEvent || isSaving}
              />
            </div>
            <div className="field">
              <label htmlFor="managed-event-fee">Fee (PKR 0–6000)</label>
              <input
                id="managed-event-fee"
                name="fee"
                type="number"
                min="0"
                max="6000"
                step="1"
                value={formData.fee}
                onChange={updateFormField}
                required
                disabled={openedPublishedEvent || isSaving}
              />
            </div>
            <div className="field">
              <label htmlFor="managed-event-opening">
                Opening time (Pakistan time)
              </label>
              <input
                id="managed-event-opening"
                name="openingAt"
                type="datetime-local"
                value={formData.openingAt}
                onChange={updateFormField}
                required
                disabled={openedPublishedEvent || isSaving}
              />
            </div>
            <div className="field">
              <label htmlFor="managed-event-closing">
                Closing time (Pakistan time)
              </label>
              <input
                id="managed-event-closing"
                name="closingAt"
                type="datetime-local"
                value={formData.closingAt}
                onChange={updateFormField}
                required
                disabled={openedPublishedEvent || isSaving}
              />
            </div>
          </div>

          <p className="form-footnote">
            Times are interpreted in Asia/Karachi. New events are saved as
            drafts.
          </p>
          {formError && (
            <p className="form-note form-note-error" role="alert">
              {formError}
            </p>
          )}
          <div className="event-form-actions">
            <button
              className="button button-primary"
              type="submit"
              disabled={isSaving}
            >
              {isSaving
                ? "Saving..."
                : formMode === "create"
                  ? "Create Event"
                  : "Save"}
            </button>
            <button
              className="button button-outline"
              type="button"
              onClick={closeForm}
              disabled={isSaving}
            >
              Cancel
            </button>
          </div>
        </form>
      )}

      <div className="filter-panel toolbar">
        <div className="field">
          <label htmlFor="owned-event-search">Search my events</label>
          <input
            id="owned-event-search"
            type="search"
            placeholder="Search title or event code"
            value={search}
            onChange={(event) => {
              setSearch(event.target.value);
              setListStatus("loading");
              setListError("");
            }}
          />
        </div>
        <div className="field">
          <label htmlFor="owned-event-state">State</label>
          <select
            id="owned-event-state"
            value={stateFilter}
            onChange={(event) => setStateFilter(event.target.value)}
          >
            <option value="">All states</option>
            {eventStates.map((state) => (
              <option key={state} value={state}>
                {state}
              </option>
            ))}
          </select>
        </div>
      </div>

      {listStatus === "loading" && (
        <div className="empty-state" role="status">
          Loading your events...
        </div>
      )}

      {listStatus === "error" && (
        <div className="empty-state catalog-error" role="alert">
          <strong>Could not load your events</strong>
          <span>{listError}</span>
          <button
            className="button button-outline"
            type="button"
            onClick={refreshEvents}
          >
            Retry
          </button>
        </div>
      )}

      {listStatus === "success" && visibleEvents.length === 0 && (
        <div className="empty-state">
          <strong>
            {events.length === 0 && !search.trim()
              ? "You don't have any events yet."
              : "No owned events match those filters."}
          </strong>
          <span>
            {events.length === 0 && !search.trim()
              ? "Create an event draft to get started."
              : "Try another search or state filter."}
          </span>
        </div>
      )}

      {listStatus === "success" && visibleEvents.length > 0 && (
        <div className="table-card">
          <table className="data-table">
            <thead>
              <tr>
                <th>Title</th>
                <th>Code</th>
                <th>Format</th>
                <th>Fee</th>
                <th>State</th>
                <th>Actions</th>
              </tr>
            </thead>
            <tbody>
              {visibleEvents.map((event) => (
                <tr key={event.code}>
                  <td>{event.title}</td>
                  <td>{event.code}</td>
                  <td>{event.format}</td>
                  <td>{formatPkrFee(event.fee)}</td>
                  <td>
                    <span className={`state-pill ${event.state.toLowerCase()}`}>
                      {event.state}
                    </span>
                  </td>
                  <td>
                    <div className="event-actions">
                      <button
                        className="button button-outline"
                        type="button"
                        disabled={event.state === "Canceled"} onClick={() => openEditForm(event)}
                      >
                        Edit
                      </button>
                      {!event.isPublished && (
                        <button
                          className="button button-primary"
                          type="button"
                          disabled={pendingAction !== ""}
                          onClick={() => runEventAction(event, "publish")}
                        >
                          {pendingAction === `${event.code}-publish`
                            ? "Publishing..."
                            : "Publish"}
                        </button>
                      )}
                      {event.isPublished && event.state === "Upcoming" && (
                        <button
                          className="button button-outline"
                          type="button"
                          disabled={pendingAction !== ""}
                          onClick={() => runEventAction(event, "unpublish")}
                        >
                          {pendingAction === `${event.code}-unpublish`
                            ? "Unpublishing..."
                            : "Unpublish"}
                        </button>
                      )}
                      {event.isPublished && (
                        <button
                          className="text-button"
                          type="button"
                          onClick={() =>
                            navigate(
                              `/events/${encodeURIComponent(event.code)}`
                            )
                          }
                        >
                          View
                        </button>
                      )}
                    </div>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </PageFrame>
  );
}

export default ManageEventsPage;
