import { useEffect, useRef, useState } from "react";
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useParams,
  useSearchParams,
} from "react-router-dom";
import { ArrowLeft } from "lucide-react";
import QrScanner from "qr-scanner";
import {
  cancelOrganiserEvent,
  checkInTicket,
  countActiveWaitlistEntries,
} from "../utils/organiserEvents";
import { createSeatLayout } from "../utils/seatMap";
import {
  getEventStartsAt,
  getIndiaDateTimeInputs,
  hasMaterialShowChange,
  hasEventChanges,
  isCustomerVisibleEvent,
  publishEvent,
  saveEvent,
  validateEventForPublish,
} from "../utils/eventEditor";
import { code, dateLabel, eventMapUrl } from "../utils/appHelpers";

export function OrganiserGuard({ account, children }) {
  return account?.role === "organiser" ? children : <Navigate to="/" replace />;
}

export function Organiser({ data, account, update }) {
  const navigate = useNavigate();
  const [renderedAt] = useState(Date.now);
  const [filter, setFilter] = useState("all");
  const [pendingPublish, setPendingPublish] = useState(null);
  const [publishingId, setPublishingId] = useState("");
  const [publishError, setPublishError] = useState("");
  const [pendingCancel, setPendingCancel] = useState(null);
  const [cancellingId, setCancellingId] = useState("");
  const [cancelError, setCancelError] = useState("");
  const publishing = useRef(false);
  const cancelling = useRef(false);
  const events = data.events.filter(
    (event) => event.organiserId === account.id,
  );
  const counts = {
    all: events.length,
    published: events.filter((event) => event.status === "published").length,
    draft: events.filter((event) => event.status === "draft").length,
    cancelled: events.filter((event) => event.status === "cancelled").length,
  };
  const shown =
    filter === "all"
      ? events
      : events.filter((event) => event.status === filter);
  const filters = [
    ["all", "All"],
    ["published", "Published"],
    ["draft", "Drafts"],
    ["cancelled", "Cancelled"],
  ];
  const statusLabels = {
    published: "Published",
    draft: "Draft",
    cancelled: "Cancelled",
  };

  const publishDraft = async () => {
    if (!pendingPublish || publishing.current) return;
    const errors = validateEventForPublish(pendingPublish);
    if (Object.keys(errors).length) {
      const eventId = pendingPublish.id;
      setPendingPublish(null);
      navigate(`/organiser/events/${eventId}`, {
        state: { validationErrors: errors },
      });
      return;
    }

    publishing.current = true;
    setPublishingId(pendingPublish.id);
    setPublishError("");
    try {
      await update((draft) => {
        const currentEvent = draft.events.find(
          (event) =>
            event.id === pendingPublish.id && event.organiserId === account.id,
        );
        if (!currentEvent) throw new Error("This event is no longer available.");
        if (currentEvent.status !== "draft")
          throw new Error("This event is no longer a draft.");
        const currentErrors = validateEventForPublish(currentEvent);
        if (Object.keys(currentErrors).length) {
          throw new Error("This draft needs valid details before it can be published.");
        }
        return publishEvent(draft, { ...currentEvent, status: "published" });
      });
      navigate(`/events/${pendingPublish.id}`, {
        state: { eventNotice: "Event published" },
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Unknown error";
      setPublishError(`Event could not be published: ${detail}`);
      setPendingPublish(null);
    } finally {
      publishing.current = false;
      setPublishingId("");
    }
  };

  const confirmCancelEvent = async () => {
    if (!pendingCancel || cancelling.current) return;
    const eventToCancel = pendingCancel;
    const refundIds = Object.fromEntries(
      data.tickets
        .filter(
          (ticket) =>
            ticket.eventId === eventToCancel.id && ticket.status === "valid",
        )
        .map((ticket) => [ticket.id, code("REF")]),
    );
    cancelling.current = true;
    setCancellingId(eventToCancel.id);
    setCancelError("");
    try {
      await update((draft) =>
        cancelOrganiserEvent(draft, {
          eventId: eventToCancel.id,
          organiserId: account.id,
          refundIds,
        }),
      );
      setPendingCancel(null);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Unknown error";
      setCancelError(`Event could not be cancelled: ${detail}`);
      setPendingCancel(null);
    } finally {
      cancelling.current = false;
      setCancellingId("");
    }
  };

  return (
    <div className="page organiser-page">
      <div className="page-heading">
        <div>
          <span className="eyebrow">Organiser</span>
          <h1>Dashboard</h1>
        </div>
        <button
          className="primary-button"
          onClick={() => navigate("/organiser/events/new")}
        >
          Create event
        </button>
      </div>
      {publishError && (
        <div className="error-banner organiser-publish-error" role="alert">
          {publishError}
        </div>
      )}
      {cancelError && (
        <div className="error-banner organiser-publish-error" role="alert">
          {cancelError}
        </div>
      )}
      <div
        className="organiser-filters"
        role="group"
        aria-label="Filter events"
      >
        {filters.map(([value, label]) => (
          <button
            key={value}
            type="button"
            className={`filter${filter === value ? " active" : ""}`}
            aria-pressed={filter === value}
            onClick={() => setFilter(value)}
          >
            {label} ({counts[value]})
          </button>
        ))}
      </div>
      {shown.length === 0 ? (
        <div className="empty-state organiser-empty">
          <h2>
            {filter === "all"
              ? "No events yet"
              : `No ${filter === "draft" ? "draft" : filter} events`}
          </h2>
          <p>
            {filter === "all"
              ? "Create an event to get started."
              : "There are no events in this filter."}
          </p>
        </div>
      ) : (
        <div className="organiser-events">
          {shown.map((event) => {
            const isDraft = event.status === "draft";
            const seats = Object.values(event.seats).flatMap((row) =>
              Object.values(row),
            );
            const sold = seats.filter((seat) => seat === "booked").length;
            const waitlist = countActiveWaitlistEntries(data.waitlists, event.id);
            return (
              <article
                className={`card organiser-event organiser-event-${event.status}`}
                key={event.id}
              >
                <div className="organiser-event-summary">
                  <div className="organiser-event-title">
                    <h2>{event.title}</h2>
                    <span
                      className={`event-status-label event-status-${event.status}`}
                    >
                      {statusLabels[event.status] || event.status}
                    </span>
                  </div>
                  <p>
                    {dateLabel(event.startsAt)} · {event.venue}
                  </p>
                  {isDraft && (
                    <p className="draft-visibility-note">
                      Not published yet. Customers cannot see this event.
                    </p>
                  )}
                </div>
                {!isDraft && (
                  <div className="organiser-metrics">
                    <div>
                      <span>Seats sold</span>
                      <strong>{sold}</strong>
                    </div>
                    <div>
                      <span>Waitlist</span>
                      <strong>{waitlist}</strong>
                    </div>
                  </div>
                )}
                <div className="organiser-actions">
                  {event.status !== "cancelled" && (
                    <button
                      className="secondary-button"
                      onClick={() => navigate(`/organiser/events/${event.id}`)}
                    >
                      {isDraft ? "Edit draft" : "Edit event"}
                    </button>
                  )}
                  {isDraft ? (
                    <button
                      className="primary-button"
                      disabled={publishingId === event.id}
                      onClick={() => setPendingPublish(event)}
                    >
                      {publishingId === event.id ? "Publishing..." : "Publish"}
                    </button>
                  ) : event.status === "published" ? (
                    <Link
                      className="secondary-button"
                      to={`/organiser/checkin?event=${encodeURIComponent(event.id)}`}
                    >
                      Check in
                    </Link>
                  ) : null}
                  {event.status === "published"
                    && Number.isFinite(new Date(event.startsAt).getTime())
                    && new Date(event.startsAt).getTime() > renderedAt && (
                    <button
                      className="danger-button"
                      disabled={cancellingId === event.id}
                      onClick={() => setPendingCancel(event)}
                    >
                      {cancellingId === event.id
                        ? "Cancelling..."
                        : "Cancel event"}
                    </button>
                  )}
                </div>
              </article>
            );
          })}
        </div>
      )}
      <button
        className="secondary-button organiser-checkin-link"
        onClick={() => navigate("/organiser/checkin")}
      >
        Open entry scan
      </button>
      {pendingPublish && (
        <div className="dialog-backdrop">
          <section
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="publish-draft-title"
          >
            <h2 id="publish-draft-title">
              Publish {pendingPublish.title?.trim() || "this draft"}?
            </h2>
            <p>
              Customers will be able to find and book this event once it is
              published.
            </p>
            <button
              className="primary-button"
              disabled={publishingId === pendingPublish.id}
              onClick={() => void publishDraft()}
            >
              {publishingId === pendingPublish.id
                ? "Publishing..."
                : "Confirm publish"}
            </button>
            <button
              className="secondary-button"
              disabled={publishingId === pendingPublish.id}
              onClick={() => setPendingPublish(null)}
            >
              Cancel
            </button>
          </section>
        </div>
      )}
      {pendingCancel && (
        <div className="dialog-backdrop">
          <section
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="cancel-event-title"
          >
            <h2 id="cancel-event-title">Cancel {pendingCancel.title}?</h2>
            <p>
              Customers will no longer be able to book this event. Valid tickets
              will be cancelled and refunded in full, including fees. Active
              holds and the waitlist will be closed.
            </p>
            <button
              className="danger-button"
              disabled={cancellingId === pendingCancel.id}
              onClick={() => void confirmCancelEvent()}
            >
              {cancellingId === pendingCancel.id
                ? "Cancelling..."
                : "Confirm cancellation"}
            </button>
            <button
              className="secondary-button"
              disabled={cancellingId === pendingCancel.id}
              onClick={() => setPendingCancel(null)}
            >
              Keep event
            </button>
          </section>
        </div>
      )}
    </div>
  );
}

export function EventEditor({ data, update, account }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const [draftId, setDraftId] = useState(null);
  const eventId = id || draftId;
  const existing = eventId
    ? data.events.find((event) => event.id === eventId)
    : null;
  const [form, setForm] = useState(() => {
    const inputs = existing
      ? getIndiaDateTimeInputs(existing.startsAt)
      : { date: "", time: "" };
    return {
      title: existing?.title || "",
      description: existing?.description || "",
      type: existing?.type || "Theatre",
      city: existing?.city || "Pune",
      venue: existing?.venue || "",
      date: inputs.date,
      time: inputs.time,
      language: existing?.language || "Hindi",
      age: String(existing?.ageLimit || 10),
      rules: existing?.rules || "",
      rows: String(existing?.rows || 5),
      perRow: String(existing?.seatsPerRow || 8),
      price: String(existing ? existing.pricePaise / 100 : 200),
    };
  });
  const [errors, setErrors] = useState(
    () => location.state?.validationErrors || {},
  );
  const [message, setMessage] = useState(
    () => location.state?.draftNotice || "",
  );
  const [saveError, setSaveError] = useState("");
  const [busyAction, setBusyAction] = useState(null);
  const [pendingPublish, setPendingPublish] = useState(null);
  const saving = useRef(false);
  const formRef = useRef(null);
  const saveErrorRef = useRef(null);
  const sold =
    existing &&
    Object.values(existing.seats)
      .flatMap((row) => Object.values(row))
      .some((seat) => seat === "booked");
  const isDraft = existing?.status === "draft";

  useEffect(() => {
    if (saveError) {
      saveErrorRef.current?.scrollIntoView?.({
        behavior: "smooth",
        block: "center",
      });
      saveErrorRef.current?.focus();
    }
  }, [saveError]);

  useEffect(() => {
    const firstInvalid = Object.keys(errors).find((field) => errors[field]);
    if (!firstInvalid) return;
    const field = formRef.current?.querySelector(`[name="${firstInvalid}"]`);
    field?.scrollIntoView?.({ behavior: "smooth", block: "center" });
    field?.focus();
  }, [errors]);

  if (eventId && (!existing || existing.organiserId !== account.id))
    return <Navigate to="/organiser" replace />;
  if (existing?.status === "cancelled")
    return <Navigate to="/organiser" replace />;

  const changeField = (field, value) => {
    setForm((current) => ({ ...current, [field]: value }));
    setErrors((current) => ({ ...current, [field]: "" }));
    setMessage("");
    setSaveError("");
  };

  const persist = async (event, status, isNewEvent) => {
    if (saving.current) return;
    saving.current = true;
    setBusyAction(status);
    setMessage("");
    setSaveError("");
    try {
      await update((draft) => {
        if (status === "published") return publishEvent(draft, event);
        return saveEvent(draft, event);
      });
      if (status === "draft") {
        setMessage("Draft saved. Publish it when you are ready.");
        setPendingPublish(null);
        if (!eventId) {
          setDraftId(event.id);
          navigate(`/organiser/events/${event.id}`, {
            replace: true,
            state: {
              createdNewEvent: true,
              draftNotice: "Draft saved. Publish it when you are ready.",
            },
          });
        }
        return;
      }
      navigate(`/events/${event.id}`, {
        state: {
          eventNotice: isNewEvent ? "Event published" : "Changes published",
        },
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Unknown error";
      setSaveError(`Event could not be saved: ${detail}`);
    } finally {
      saving.current = false;
      setBusyAction(null);
    }
  };

  const submit = async (status) => {
    if (saving.current) return;
    const next = validateEventForPublish({
      title: form.title,
      venue: form.venue,
      startsAt: `${form.date}T${form.time}:00+05:30`,
      rows: form.rows,
      seatsPerRow: form.perRow,
      pricePaise: Number(form.price) * 100,
    });
    setErrors(next);
    if (Object.keys(next).length) {
      return;
    }

    const rows = Number(form.rows);
    const perRow = Number(form.perRow);
    const startsAt = getEventStartsAt(form.date, form.time, existing?.startsAt);
    const mapUrl = eventMapUrl(existing, form.venue, form.city);
    const seats = createSeatLayout(rows, perRow, existing?.seats);
    const event = {
      id: existing?.id || code("EVT"),
      title: form.title.trim(),
      description: form.description,
      type: form.type,
      city: form.city,
      venue: form.venue.trim(),
      startsAt,
      language: form.language.trim(),
      ageLimit: Number(form.age),
      rules: form.rules,
      rows,
      seatsPerRow: perRow,
      pricePaise: Math.round(Number(form.price) * 100),
      status,
      organiserId: account.id,
      mapUrl,
      seats,
    };
    if (
      status === "published" &&
      existing &&
      !hasEventChanges(existing, event)
    ) {
      setMessage("No changes to publish");
      return;
    }
    const isNewEvent = !eventId || location.state?.createdNewEvent === true;
    if (
      status === "published" &&
      sold &&
      existing &&
      hasMaterialShowChange(existing, event)
    ) {
      setPendingPublish({ event, isNewEvent });
      return;
    }
    await persist(event, status, isNewEvent);
  };

  const confirmPublish = () => {
    if (!pendingPublish) return;
    void persist(pendingPublish.event, "published", pendingPublish.isNewEvent);
  };

  return (
    <div className="page event-form-page">
      <Link className="back-link" to="/organiser">
        <ArrowLeft size={18} />
        Dashboard
      </Link>
      <div className="event-editor-heading">
        <h1>
          {existing ? (isDraft ? "Edit draft" : "Edit event") : "Create event"}
        </h1>
        {isDraft && (
          <span className="event-status-label event-status-draft">Draft</span>
        )}
      </div>
      {message && (
        <div className="success-note" role="status" aria-live="polite">
          {message}
        </div>
      )}
      {saveError && (
        <div
          ref={saveErrorRef}
          className="error-banner"
          role="alert"
          tabIndex="-1"
        >
          {saveError}
        </div>
      )}
      <form
        ref={formRef}
        className="event-form"
        onSubmit={(event) => {
          event.preventDefault();
          void submit("draft");
        }}
      >
        <div className="form-grid">
          <label>
            Title
            <input
              name="title"
              value={form.title}
              onChange={(event) => changeField("title", event.target.value)}
            />
            <small className="field-error">{errors.title}</small>
          </label>
          <label>
            Type
            <select
              name="type"
              value={form.type}
              onChange={(event) => changeField("type", event.target.value)}
            >
              <option>Theatre</option>
              <option>Music</option>
            </select>
          </label>
          <label>
            Description
            <textarea
              name="description"
              value={form.description}
              onChange={(event) =>
                changeField("description", event.target.value)
              }
            />
          </label>
          <label>
            City
            <select
              name="city"
              value={form.city}
              onChange={(event) => changeField("city", event.target.value)}
            >
              <option>Pune</option>
              <option>Mumbai</option>
            </select>
          </label>
          <label>
            Venue
            <input
              name="venue"
              value={form.venue}
              onChange={(event) => changeField("venue", event.target.value)}
            />
            <small className="field-error">{errors.venue}</small>
          </label>
          <label>
            Map link
            <input
              value={eventMapUrl(existing, form.venue, form.city)}
              readOnly
            />
          </label>
          <label>
            Date
            <input
              name="date"
              type="date"
              value={form.date}
              onChange={(event) => changeField("date", event.target.value)}
            />
            <small className="field-error">{errors.date}</small>
          </label>
          <label>
            Time
            <input
              name="time"
              type="time"
              value={form.time}
              onChange={(event) => changeField("time", event.target.value)}
            />
          </label>
          <label>
            Language
            <input
              name="language"
              value={form.language}
              onChange={(event) => changeField("language", event.target.value)}
            />
          </label>
          <label>
            Age limit
            <input
              name="age"
              type="number"
              value={form.age}
              onChange={(event) => changeField("age", event.target.value)}
            />
          </label>
          <label>
            Rules
            <textarea
              name="rules"
              value={form.rules}
              onChange={(event) => changeField("rules", event.target.value)}
            />
          </label>
          <label>
            Rows
            <input
              name="rows"
              type="number"
              min="1"
              max="10"
              value={form.rows}
              disabled={sold}
              onChange={(event) => changeField("rows", event.target.value)}
            />
            <small className="field-error">{errors.rows}</small>
          </label>
          <label>
            Seats per row
            <input
              name="perRow"
              type="number"
              min="1"
              max="12"
              value={form.perRow}
              disabled={sold}
              onChange={(event) => changeField("perRow", event.target.value)}
            />
            <small className="field-error">{errors.perRow}</small>
          </label>
          <label>
            Ticket price (₹)
            <input
              name="price"
              type="number"
              min="1"
              step="0.01"
              value={form.price}
              onChange={(event) => changeField("price", event.target.value)}
            />
            <small className="field-error">{errors.price}</small>
          </label>
        </div>
        <div className="form-actions">
          {existing?.status !== "published" && (
            <button
              type="submit"
              className="secondary-button"
              disabled={busyAction !== null}
            >
              {busyAction === "draft" ? "Saving..." : "Save draft"}
            </button>
          )}
          <button
            type="button"
            className="primary-button"
            disabled={busyAction !== null}
            onClick={() => void submit("published")}
          >
            {busyAction === "published"
              ? "Publishing..."
              : existing?.status === "published"
                ? "Publish changes"
                : "Publish"}
          </button>
        </div>
      </form>
      {pendingPublish && (
        <div className="dialog-backdrop">
          <section
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="sold-change-title"
          >
            <h2 id="sold-change-title">Publish changes to sold tickets?</h2>
            <p>
              Date, time, venue, city or language has changed while tickets are
              sold. Ticket holders can claim a full refund.
            </p>
            <button
              className="primary-button"
              disabled={busyAction !== null}
              onClick={confirmPublish}
            >
              {busyAction === "published" ? "Publishing..." : "Confirm publish"}
            </button>
            <button
              className="secondary-button"
              disabled={busyAction !== null}
              onClick={() => setPendingPublish(null)}
            >
              Cancel
            </button>
          </section>
        </div>
      )}
    </div>
  );
}

export function CheckIn({ data, update, account }) {
  const [codeValue, setCodeValue] = useState("");
  const [result, setResult] = useState("");
  const [checking, setChecking] = useState(false);
  const [cameraActive, setCameraActive] = useState(false);
  const video = useRef(null);
  const scanner = useRef(null);
  const checkingRef = useRef(false);
  const dataRef = useRef(data);
  const selectedEventRef = useRef("");
  const checkRef = useRef(null);
  const location = useLocation();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const publishedEvents = data.events.filter(
    (event) =>
      event.organiserId === account.id && isCustomerVisibleEvent(event),
  );
  const requestedEventId = searchParams.get("event");
  const selectedEvent =
    publishedEvents.find((event) => event.id === requestedEventId) ||
    publishedEvents[0];

  const check = async (value) => {
    if (checkingRef.current) return;
    const currentCode = String(value ?? "")
      .trim()
      .toUpperCase();
    const eventId = selectedEventRef.current;
    const currentOutcome = checkInTicket(dataRef.current, {
      code: currentCode,
      eventId,
    });
    if (currentOutcome.result !== "Valid") {
      setResult(currentOutcome.result);
      return;
    }

    checkingRef.current = true;
    setChecking(true);
    try {
      let outcome = "Valid";
      await update((draft) => {
        const transition = checkInTicket(draft, { code: currentCode, eventId });
        outcome = transition.result;
        return transition.data;
      });
      setResult(outcome);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Unknown error";
      setResult(`Ticket could not be checked in: ${detail}`);
    } finally {
      checkingRef.current = false;
      setChecking(false);
    }
  };
  useEffect(() => {
    dataRef.current = data;
    selectedEventRef.current = selectedEvent?.id || "";
    checkRef.current = check;
  });
  useEffect(
    () => () => {
      if (!scanner.current) return;
      scanner.current.stop();
      scanner.current.destroy();
      scanner.current = null;
    },
    [],
  );

  const start = async () => {
    if (!window.isSecureContext) {
      setResult("Camera needs localhost or HTTPS. Use manual entry.");
      return;
    }
    try {
      if (!scanner.current) {
        scanner.current = new QrScanner(
          video.current,
          (scan) => {
            const value = typeof scan === "string" ? scan : scan.data;
            scanner.current?.stop();
            setCameraActive(false);
            void checkRef.current(value);
          },
          { returnDetailedScanResult: true },
        );
      }
      await scanner.current.start();
      setCameraActive(true);
      setResult("");
    } catch (error) {
      if (scanner.current) {
        scanner.current.stop();
        scanner.current.destroy();
        scanner.current = null;
      }
      setCameraActive(false);
      const detail =
        error instanceof Error
          ? error.message
          : "Camera access was refused or unavailable";
      setResult(`Camera unavailable: ${detail}. Use manual entry.`);
    }
  };

  const selectEvent = (eventId) => {
    setResult("");
    const next = new URLSearchParams(location.search);
    next.set("event", eventId);
    navigate(
      { pathname: location.pathname, search: `?${next.toString()}` },
      { replace: true },
    );
  };

  if (!selectedEvent)
    return (
      <div className="page checkin-page">
        <Link className="back-link" to="/organiser">
          <ArrowLeft size={18} />
          Dashboard
        </Link>
        <h1>Entry scan</h1>
        <div className="empty-state">
          <h2>No published events to scan</h2>
        </div>
      </div>
    );

  return (
    <div className="page checkin-page">
      <Link className="back-link" to="/organiser">
        <ArrowLeft size={18} />
        Dashboard
      </Link>
      <h1>Entry scan</h1>
      <label className="checkin-event-select">
        Event
        <select
          value={selectedEvent.id}
          onChange={(event) => selectEvent(event.target.value)}
        >
          {publishedEvents.map((event) => (
            <option key={event.id} value={event.id}>
              {event.title}
            </option>
          ))}
        </select>
      </label>
      <div className="checkin-layout">
        <section className="card camera-card">
          <video ref={video} muted />
          <button
            className="primary-button"
            disabled={cameraActive || checking}
            onClick={start}
          >
            {cameraActive ? "Camera active" : "Start camera"}
          </button>
        </section>
        <section className="card">
          <h2>Manual entry</h2>
          <label>
            Ticket code
            <input
              value={codeValue}
              onChange={(event) =>
                setCodeValue(event.target.value.toUpperCase())
              }
            />
          </label>
          <button
            className="primary-button"
            disabled={checking || !codeValue.trim()}
            onClick={() => void check(codeValue)}
          >
            {checking ? "Checking..." : "Check ticket"}
          </button>
          {result && (
            <div className="scan-result" role="status">
              {result}
            </div>
          )}
        </section>
      </div>
    </div>
  );
}
