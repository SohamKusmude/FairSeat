import { useEffect, useRef, useState } from "react";
import {
  Link,
  Navigate,
  useLocation,
  useNavigate,
  useParams,
} from "react-router-dom";
import {
  ArrowLeft,
  CalendarDays,
  Check,
  Clock3,
  MapPin,
  Search,
  Share2,
  Ticket,
  X,
} from "lucide-react";
import { feePaise, finalPricePaise, formatPaise } from "../utils/money";
import {
  canCancel,
  cancelRefundPaise,
  canChooseSeatCount,
  holdExpiry,
} from "../utils/rules";
import { getSeatRows, isEventSoldOut, sortSeatLabels } from "../utils/seatMap";
import {
  acceptWaitlistOffer,
  cancelTicket,
  claimShowChangeRefund,
  completeHold,
  createSeatHold,
  getActiveHold,
  getActiveWaitlistEntry,
  getTicketRefunds,
  getTicketRefundTotalPaise,
  joinWaitlist,
  leaveWaitlist,
  releaseHold,
} from "../utils/reservations";
import {
  getTicketGroups,
  isBookingOwner,
  restoreAvailableSeats,
} from "../utils/ticketViews";
import { isCustomerVisibleEvent, isEventBookable } from "../utils/eventEditor";
import { code, dateLabel } from "../utils/appHelpers";
import { TicketStub } from "../components/TicketStub";
import { NotFound } from "./NotFound";

export function Home({ data }) {
  const [query, setQuery] = useState("");
  const [chip, setChip] = useState("All events");
  const [city, setCity] = useState(() => {
    try {
      return localStorage.getItem("fairseat.city") || "All cities";
    } catch {
      return "All cities";
    }
  });
  const [venue, setVenue] = useState(() => {
    try {
      return localStorage.getItem("fairseat.venue") || "All venues";
    } catch {
      return "All venues";
    }
  });
  const now = new Date();
  const venues = [
    ...new Set(
      data.events
        .filter(
          (e) =>
            e.status === "published" &&
            (city === "All cities" || e.city === city),
        )
        .map((e) => e.venue),
    ),
  ];
  const shown = data.events.filter((e) => {
    if (e.status !== "published" || new Date(e.startsAt) <= now) return false;
    if (
      !`${e.title} ${e.venue} ${e.city}`
        .toLowerCase()
        .includes(query.toLowerCase())
    )
      return false;
    if (city !== "All cities" && e.city !== city) return false;
    if (venue !== "All venues" && e.venue !== venue) return false;
    if (chip === "Theatre" && e.type !== "Theatre") return false;
    if (chip === "Music" && e.type !== "Music") return false;
    if (
      chip === "This week" &&
      new Date(e.startsAt) > new Date(now.getTime() + 7 * 86400000)
    )
      return false;
    return true;
  });
  const clear = () => {
    setQuery("");
    setChip("All events");
    setCity("All cities");
    setVenue("All venues");
    try {
      localStorage.removeItem("fairseat.city");
      localStorage.removeItem("fairseat.venue");
    } catch {}
  };
  return (
    <div className="page home-page">
      <div className="location-row">
        <div>
          <span className="eyebrow">Discover local shows</span>
          <h1>Find your next show</h1>
        </div>
        <label className="city-picker">
          City
          <select
            value={city}
            onChange={(e) => {
              setCity(e.target.value);
              setVenue("All venues");
              try {
                localStorage.setItem("fairseat.city", e.target.value);
                localStorage.setItem("fairseat.venue", "All venues");
              } catch {}
            }}
          >
            <option>All cities</option>
            <option>Pune</option>
            <option>Mumbai</option>
          </select>
        </label>
      </div>
      <label className="search-box">
        <Search size={18} />
        <span className="sr-only">Search events</span>
        <input
          value={query}
          onChange={(e) => setQuery(e.target.value)}
          placeholder="Search events, venues or cities"
        />
      </label>
      <div className="filter-row">
        {["All events", "This week", "Theatre", "Music"].map((label) => (
          <button
            key={label}
            className={chip === label ? "filter active" : "filter"}
            aria-pressed={chip === label}
            onClick={() => setChip(label)}
          >
            {label}
          </button>
        ))}
        <label className="venue-filter">
          Venue
          <select
            value={venue}
            onChange={(e) => {
              setVenue(e.target.value);
              try {
                localStorage.setItem("fairseat.venue", e.target.value);
              } catch {}
            }}
          >
            <option>All venues</option>
            {venues.map((item) => (
              <option key={item}>{item}</option>
            ))}
          </select>
        </label>
      </div>
      {shown.length ? (
        <div className="event-grid">
          {shown.map((e) => {
            const sold = isEventSoldOut(e);
            return (
              <Link
                key={e.id}
                className={`event-card ${e.type.toLowerCase()}`}
                to={`/events/${e.id}`}
              >
                <div className="event-art">
                  <span className="category">{e.type}</span>
                  <div className={`artwork ${e.type.toLowerCase()}`}>
                    <i />
                    <i />
                    <i />
                  </div>
                </div>
                <div className="event-content">
                  <div>
                    <h2>{e.title}</h2>
                    <p>
                      <CalendarDays size={15} />
                      {dateLabel(e.startsAt)}
                    </p>
                    <p>
                      <MapPin size={15} />
                      {e.venue}, {e.city}
                    </p>
                  </div>
                  <div className="event-price">
                    <span>{sold ? "Sold out" : "from"}</span>
                    <strong>
                      {formatPaise(finalPricePaise(e.pricePaise))}
                    </strong>
                  </div>
                </div>
              </Link>
            );
          })}
        </div>
      ) : (
        <div className="empty-state">
          <CalendarDays size={32} />
          <h2>No shows found</h2>
          <p>Try another city, venue or filter.</p>
          <button className="primary-button" onClick={clear}>
            Clear filters
          </button>
        </div>
      )}
    </div>
  );
}

export function SeatMap({ data, update, account }) {
  const { id } = useParams();
  const navigate = useNavigate();
  const location = useLocation();
  const event = [...data.events, data.pastEvent].find((e) => e.id === id);
  const pendingSelection =
    data.pendingSelection?.eventId === id ? data.pendingSelection : null;
  const restoredSeats = restoreAvailableSeats(event, pendingSelection);
  const [selected, setSelected] = useState(() => restoredSeats);
  const [error, setError] = useState(() =>
    pendingSelection && restoredSeats.length < pendingSelection.seats.length
      ? "Some selected seats are no longer available. Please choose again."
      : "",
  );
  const [share, setShare] = useState("");
  const seatScrollRef = useRef(null);
  const seatMapRef = useRef(null);
  const [seatMapOverflow, setSeatMapOverflow] = useState(false);
  useEffect(() => {
    if (!pendingSelection || !account) return;
    void update((draft) => {
      if (draft.pendingSelection?.eventId === id)
        draft.pendingSelection = undefined;
      return draft;
    }).catch((clearError) => {
      const detail =
        clearError instanceof Error ? clearError.message : "Unknown error";
      setError(`Saved seat selection could not be cleared: ${detail}`);
    });
  }, [pendingSelection, id, account, update]);
  useEffect(() => {
    const viewport = seatScrollRef.current;
    if (!viewport) return undefined;
    const measure = () =>
      setSeatMapOverflow(viewport.scrollWidth > viewport.clientWidth);
    measure();
    const observer =
      typeof ResizeObserver === "undefined"
        ? null
        : new ResizeObserver(measure);
    observer?.observe(viewport);
    if (seatMapRef.current) observer?.observe(seatMapRef.current);
    window.addEventListener("resize", measure);
    return () => {
      observer?.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, [event?.id, event?.seats]);
  if (!isCustomerVisibleEvent(event)) return <NotFound />;
  if (!isEventBookable(event))
    return (
      <div className="page empty-state">
        <h1>Booking is closed</h1>
        <p>This event is no longer available for booking.</p>
        <Link className="primary-button" to="/">
          Browse events
        </Link>
      </div>
    );
  const soldOut = isEventSoldOut(event);
  const toggle = (row, number) => {
    const label = `${row}${number}`;
    const state = event.seats[row][number];
    if (state === "held" || state === "booked" || state === "offered") return;
    setSelected((current) => {
      if (current.includes(label))
        return current.filter((item) => item !== label);
      if (!canChooseSeatCount(current.length + 1)) {
        setError("You can choose up to 6 seats");
        return current;
      }
      return sortSeatLabels([...current, label]);
    });
  };
  const hold = async () => {
    if (!account) {
      await update((draft) => {
        draft.pendingSelection = {
          eventId: event.id,
          seats: [...selected],
          from: location.pathname,
        };
        return draft;
      });
      navigate("/signin", {
        state: { from: location.pathname, selection: selected },
      });
      return;
    }
    if (getActiveHold(data, account.id)) {
      setError(
        "You already have seats held. Resume checkout or release them first.",
      );
      return;
    }
    const unavailable = selected.filter(
      (label) => event.seats[label[0]][Number(label.slice(1))] !== "available",
    );
    if (unavailable.length) {
      setError(
        `Seat ${sortSeatLabels(unavailable).join(", ")} is no longer free`,
      );
      setSelected((current) =>
        current.filter((item) => !unavailable.includes(item)),
      );
      return;
    }
    const holdId = code("HOLD");
    try {
      await update((draft) =>
        createSeatHold(draft, {
          id: holdId,
          eventId: event.id,
          accountId: account.id,
          seats: selected,
        }),
      );
      navigate(`/checkout/${holdId}`);
    } catch (holdError) {
      const detail =
        holdError instanceof Error ? holdError.message : "Unknown error";
      setError(`Seats could not be held: ${detail}`);
    }
  };
  const shareEvent = async () => {
    const url = `${window.location.origin}/events/${event.id}`;
    if (navigator.share) {
      try {
        await navigator.share({
          title: event.title,
          text: `${event.title} at ${event.venue}`,
          url,
        });
        return;
      } catch (error) {
        if (error?.name === "AbortError") return;
      }
    }
    try {
      await navigator.clipboard.writeText(url);
      setShare("Link copied");
    } catch {
      setShare(url);
    }
  };
  const total = selected.reduce(
    (sum) => sum + finalPricePaise(event.pricePaise),
    0,
  );
  return (
    <div className="page seat-page">
      <Link className="back-link" to="/">
        <ArrowLeft size={18} />
        Events
      </Link>
      {location.state?.eventNotice && (
        <div className="success-note" role="status" aria-live="polite">
          {location.state.eventNotice}
        </div>
      )}
      <div className="seat-header">
        <h1>{event.title}</h1>
        <p>
          {dateLabel(event.startsAt)} · {event.venue}, {event.city}
        </p>
      </div>
      <div className="event-details">
        <p>{event.description}</p>
        <p>
          {event.language} · Age {event.ageLimit}+ ·{" "}
          <a href={event.mapUrl} target="_blank" rel="noreferrer">
            Open map
          </a>
        </p>
        <p>
          <strong>
            {formatPaise(finalPricePaise(event.pricePaise))} a seat, fee
            included
          </strong>
        </p>
        <Link to="/refund-rules">Read refund rules</Link>
        <button className="text-button" onClick={shareEvent}>
          <Share2 size={16} />
          Share event
        </button>
        {share && (
          <p className="share-fallback" role="status">
            {share}
          </p>
        )}
      </div>
      {soldOut ? (
        <div className="sold-out-panel">
          <strong>Sold out</strong>
          {account && getActiveWaitlistEntry(data, event.id, account.id) ? (
            <p>You already have an active waitlist entry.</p>
          ) : (
            <button
              className="primary-button"
              onClick={async () => {
                if (!account) {
                  navigate("/signin", {
                    state: { from: `/events/${event.id}` },
                  });
                  return;
                }
                try {
                  await update((draft) =>
                    joinWaitlist(draft, {
                      id: code("WAIT"),
                      eventId: event.id,
                      accountId: account.id,
                    }),
                  );
                  navigate("/tickets");
                } catch (joinError) {
                  const detail =
                    joinError instanceof Error
                      ? joinError.message
                      : "Unknown error";
                  setError(`Could not join the waitlist: ${detail}`);
                }
              }}
            >
              Join waitlist
            </button>
          )}
        </div>
      ) : (
        <div className="seat-map-card">
          <div className="seat-map-scroll" ref={seatScrollRef}>
            <div className="stage">Stage</div>
            <div className="seat-map" role="grid" ref={seatMapRef}>
              {getSeatRows(event.seats).map(({ row, seats }) => (
                <div className="seat-row" key={row}>
                  <span>{row}</span>
                  {seats.map(({ number, status }) => {
                    const label = `${row}${number}`;
                    const state = selected.includes(label)
                      ? "selected"
                      : status;
                    return (
                      <button
                        key={label}
                        className={`seat ${state}`}
                        aria-label={`Seat ${label}, ${state}`}
                        disabled={
                          state === "held" ||
                          state === "booked" ||
                          state === "offered"
                        }
                        onClick={() => toggle(row, number)}
                      >
                        {state === "selected" ? (
                          <Check size={15} />
                        ) : state === "held" ? (
                          <Clock3 size={13} />
                        ) : state === "booked" || state === "offered" ? (
                          <X size={13} />
                        ) : (
                          number
                        )}
                      </button>
                    );
                  })}
                </div>
              ))}
            </div>
          </div>
          {seatMapOverflow && (
            <p className="seat-map-hint">Swipe to see more seats</p>
          )}
          <div className="seat-legend">
            <span>
              <i className="available" />
              Available
            </span>
            <span>
              <i className="selected">
                <Check size={9} />
              </i>
              Selected
            </span>
            <span>
              <i className="held">
                <Clock3 size={9} />
              </i>
              Held
            </span>
            <span>
              <i className="booked">
                <X size={9} />
              </i>
              Booked
            </span>
          </div>
        </div>
      )}
      {error && (
        <div className="error-banner" role="alert">
          {error}
        </div>
      )}
      {selected.length > 0 && (
        <div className="booking-bar">
          <div>
            <strong>{sortSeatLabels(selected).join(", ")}</strong>
            <span>
              {selected.length} {selected.length === 1 ? "seat" : "seats"} ·{" "}
              {formatPaise(total)}
            </span>
          </div>
          <button className="primary-button" onClick={hold}>
            Hold seats
          </button>
        </div>
      )}
    </div>
  );
}

export function Checkout({ data, update, account }) {
  const { holdId } = useParams();
  const navigate = useNavigate();
  const hold = data.holds[holdId];
  const [now, setNow] = useState(Date.now);
  const [busy, setBusy] = useState(false);
  const [paymentError, setPaymentError] = useState("");
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  if (!hold) return <Navigate to="/" replace />;
  if (!account) return <Navigate to="/signin" replace />;
  if (hold.accountId !== account.id) return <Navigate to="/" replace />;
  if (hold.status === "paid")
    return <Navigate to={`/booking/${hold.bookingId}`} replace />;
  if (hold.status === "released")
    return (
      <Navigate
        to={`/events/${hold.eventId}`}
        state={{ eventNotice: "Your seats were released" }}
        replace
      />
    );
  const expiresAt = holdExpiry(new Date(hold.heldAt)).getTime();
  if (
    hold.status === "expired" ||
    !Number.isFinite(expiresAt) ||
    expiresAt <= now
  ) {
    return (
      <Navigate
        to={`/events/${hold.eventId}`}
        state={{ eventNotice: "Your hold expired" }}
        replace
      />
    );
  }
  const event = data.events.find((item) => item.id === hold.eventId);
  if (!event) return <Navigate to="/" replace />;

  const seconds = Math.max(0, Math.ceil((expiresAt - now) / 1000));
  const remaining = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
  const ticketPrice = hold.seats.length * event.pricePaise;
  const fee = hold.seats.length * feePaise(event.pricePaise);
  const total = ticketPrice + fee;
  const release = async () => {
    try {
      await update((draft) => releaseHold(draft, holdId));
      navigate(`/events/${event.id}`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Unknown error";
      setPaymentError(`Seats could not be released: ${detail}`);
    }
  };
  const pay = async (success) => {
    if (busy) return;
    if (!success) {
      setPaymentError("Payment failed. Your seats are still held. Try again.");
      return;
    }
    if (Date.now() >= expiresAt) {
      navigate(`/events/${event.id}`, {
        replace: true,
        state: { eventNotice: "Your hold expired" },
      });
      return;
    }
    setBusy(true);
    setPaymentError("");
    const bookingId = code("BOOK");
    const orderedSeats = sortSeatLabels(hold.seats);
    const tickets = orderedSeats.map(() => ({
      id: code("TKT"),
      code: code("TKT"),
    }));
    try {
      await update((draft) =>
        completeHold(draft, {
          holdId,
          accountId: account.id,
          bookingId,
          tickets,
          resaleRefundId: code("REF"),
        }),
      );
      navigate(`/booking/${bookingId}`);
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Unknown error";
      setPaymentError(`Payment could not be completed: ${detail}`);
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="page checkout-page">
      <Link className="back-link" to={`/events/${event.id}`}>
        <ArrowLeft size={18} />
        Back to seats
      </Link>
      <h1>Checkout</h1>
      <div className="checkout-layout">
        <section className="card">
          <h2>Order summary</h2>
          <p>{sortSeatLabels(hold.seats).join(", ")}</p>
          <div className="summary-row">
            <span>Tickets</span>
            <strong>{formatPaise(ticketPrice)}</strong>
          </div>
          <div className="summary-row muted">
            <span>5% fee</span>
            <strong>{formatPaise(fee)}</strong>
          </div>
          <div className="tear-line" />
          <div className="summary-row total">
            <span>Total</span>
            <strong>{formatPaise(total)}</strong>
          </div>
        </section>
        <section className="card">
          <h2>Demo payment</h2>
          <p className="hold-timer">
            <Clock3 size={16} />
            Hold expires in {remaining}
          </p>
          <div className="cancel-rule">
            <strong>Cancellation refund</strong>
            <p>
              Cancel until 6 hours before the show. 50% of the ticket price; the
              fee is not returned.
            </p>
          </div>
          {paymentError && (
            <div className="error-banner" role="alert">
              {paymentError}
            </div>
          )}
          <button
            className="primary-button"
            disabled={busy}
            onClick={() => pay(true)}
          >
            {busy ? "Processing…" : "Simulate successful payment"}
          </button>
          <button
            className="secondary-button full"
            disabled={busy}
            onClick={() => pay(false)}
          >
            Simulate failed payment
          </button>
          <button className="text-button" disabled={busy} onClick={release}>
            Release seats
          </button>
        </section>
      </div>
    </div>
  );
}

export function Booking({ data, account }) {
  const { id } = useParams();
  const booking = data.bookings[id];
  if (!isBookingOwner(booking, account))
    return <Navigate to="/tickets" replace />;
  const event =
    data.events.find((item) => item.id === booking.eventId) || data.pastEvent;
  const tickets = data.tickets.filter((ticket) => ticket.bookingId === id);
  return (
    <div className="page success-page">
      <div className="success-icon">
        <Check size={34} />
      </div>
      <p className="eyebrow">Booking confirmed</p>
      <h1>You’re going to {event.title}</h1>
      {tickets.map((ticket) => (
        <TicketStub key={ticket.id} ticket={ticket} event={event} compact />
      ))}
      <Link className="primary-button" to="/tickets">
        View tickets
      </Link>
    </div>
  );
}

export function Tickets({ data, update, account }) {
  const [tab, setTab] = useState("upcoming");
  const navigate = useNavigate();
  const [now, setNow] = useState(Date.now);
  const [waitlistError, setWaitlistError] = useState("");
  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);
  if (!account)
    return (
      <div className="page empty-state">
        <Ticket size={32} />
        <h1>Sign in to see tickets</h1>
        <button className="primary-button" onClick={() => navigate("/signin")}>
          Sign in
        </button>
      </div>
    );
  const owned = data.tickets.filter(
    (ticket) => ticket.accountId === account.id,
  );
  const { upcoming, past } = getTicketGroups(
    owned,
    data.events,
    data.pastEvent,
    now,
  );
  const activeHold = getActiveHold(data, account.id);
  const waitlist = Object.values(data.waitlists).filter(
    (entry) => entry.accountId === account.id,
  );
  return (
    <div className="page tickets-page">
      <h1>My tickets</h1>
      {waitlistError && (
        <div className="error-banner" role="alert">
          {waitlistError}
        </div>
      )}
      <div className="tabs" role="tablist">
        {[
          ["upcoming", "Upcoming"],
          ["past", "Past"],
          ["waitlist", "Waitlist"],
        ].map(([value, label]) => (
          <button
            key={value}
            role="tab"
            aria-selected={tab === value}
            className={tab === value ? "active" : ""}
            onClick={() => setTab(value)}
          >
            {label}
          </button>
        ))}
      </div>
      {tab === "waitlist" ? (
        waitlist.length ? (
          waitlist.map((entry) => {
            const event = data.events.find((e) => e.id === entry.eventId);
            const left = entry.offerUntil
              ? new Date(entry.offerUntil).getTime() - now
              : 0;
            const seconds = Math.max(0, Math.ceil(left / 1000));
            const countdown = `${String(Math.floor(seconds / 60)).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
            return (
              <article className="card waitlist-card" key={entry.id}>
                <span className="status-pill">{entry.status}</span>
                <h2>{event?.title || "Event unavailable"}</h2>
                {event && <p>{dateLabel(event.startsAt)}</p>}
                {entry.status === "offered" ? (
                  <>
                    <p>Offer ends in {countdown}</p>
                    {activeHold ? (
                      <p>
                        Resume or release your current hold before accepting
                        this offer.
                      </p>
                    ) : (
                      <button
                        className="primary-button"
                        onClick={async () => {
                          const holdId = code("OFFER");
                          try {
                            await update((draft) =>
                              acceptWaitlistOffer(draft, {
                                entryId: entry.id,
                                holdId,
                                accountId: account.id,
                              }),
                            );
                            navigate(`/checkout/${holdId}`);
                          } catch (error) {
                            const detail =
                              error instanceof Error
                                ? error.message
                                : "Unknown error";
                            setWaitlistError(
                              `Offer could not be accepted: ${detail}`,
                            );
                          }
                        }}
                      >
                        Accept offer
                      </button>
                    )}
                  </>
                ) : null}
                {["waiting", "offered"].includes(entry.status) && (
                  <button
                    className="secondary-button"
                    onClick={async () => {
                      try {
                        await update((draft) => leaveWaitlist(draft, entry.id));
                        setWaitlistError("");
                      } catch (error) {
                        const detail =
                          error instanceof Error
                            ? error.message
                            : "Unknown error";
                        setWaitlistError(
                          `Waitlist entry could not be left: ${detail}`,
                        );
                      }
                    }}
                  >
                    Leave waitlist
                  </button>
                )}
              </article>
            );
          })
        ) : (
          <div className="empty-state">
            <Clock3 size={32} />
            <h2>No waitlist entries</h2>
          </div>
        )
      ) : (tab === "upcoming" ? upcoming : past).length ? (
        (tab === "upcoming" ? upcoming : past).map((ticket) => {
          const event =
            ticket.eventId === "past-monsoon"
              ? data.pastEvent
              : data.events.find((e) => e.id === ticket.eventId);
          return <TicketStub key={ticket.id} ticket={ticket} event={event} />;
        })
      ) : (
        <div className="empty-state">
          <Ticket size={32} />
          <h2>
            {tab === "upcoming" ? "No upcoming tickets" : "No past tickets"}
          </h2>
        </div>
      )}
    </div>
  );
}

export function TicketDetail({ data, update, account }) {
  const { id } = useParams();
  const ticket = data.tickets.find((item) => item.id === id);
  const [confirm, setConfirm] = useState(false);
  const [refundConfirm, setRefundConfirm] = useState(false);
  const [actionError, setActionError] = useState("");
  if (!ticket) return <Navigate to="/tickets" replace />;
  if (!account || ticket.accountId !== account.id)
    return <Navigate to="/tickets" replace />;
  const event =
    ticket.eventId === "past-monsoon"
      ? data.pastEvent
      : data.events.find((item) => item.id === ticket.eventId);
  const refunds = getTicketRefunds(data, ticket.id);
  const refundTotal = getTicketRefundTotalPaise(data, ticket.id);
  const cancel = async () => {
    try {
      await update((draft) =>
        cancelTicket(draft, { ticketId: ticket.id, refundId: code("REF") }),
      );
      setConfirm(false);
      setActionError("");
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Unknown error";
      setActionError(`Ticket could not be cancelled: ${detail}`);
    }
  };
  const claimFullRefund = async () => {
    try {
      await update((draft) =>
        claimShowChangeRefund(draft, {
          ticketId: ticket.id,
          refundId: code("REF"),
        }),
      );
      setRefundConfirm(false);
      setActionError("");
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Unknown error";
      setActionError(`Full refund could not be requested: ${detail}`);
    }
  };
  const advance = async (refundId) => {
    try {
      await update((draft) => {
        const current = draft.refunds[refundId];
        if (!current) throw new Error("Refund could not be found");
        current.status =
          current.status === "queued"
            ? "sent"
            : current.status === "sent"
              ? "done"
              : "done";
        return draft;
      });
    } catch (error) {
      const detail = error instanceof Error ? error.message : "Unknown error";
      setActionError(`Refund status could not be updated: ${detail}`);
    }
  };
  const calendar = () => {
    const start = new Date(event.startsAt)
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(".000Z", "Z");
    const end = new Date(new Date(event.startsAt).getTime() + 7200000)
      .toISOString()
      .replace(/[-:]/g, "")
      .replace(".000Z", "Z");
    const text = `BEGIN:VCALENDAR\nVERSION:2.0\nBEGIN:VEVENT\nSUMMARY:${event.title}\nLOCATION:${event.venue}, ${event.city}\nDTSTART:${start}\nDTEND:${end}\nEND:VEVENT\nEND:VCALENDAR`;
    const url = URL.createObjectURL(
      new Blob([text], { type: "text/calendar" }),
    );
    const anchor = document.createElement("a");
    anchor.href = url;
    anchor.download = `${event.title}.ics`;
    anchor.click();
    URL.revokeObjectURL(url);
  };
  return (
    <div className="page ticket-detail-page">
      <Link className="back-link" to="/tickets">
        <ArrowLeft size={18} />
        My tickets
      </Link>
      {actionError && (
        <div className="error-banner" role="alert">
          {actionError}
        </div>
      )}
      {ticket.status === "valid" && ticket.showChanged && (
        <section className="success-note show-changed-notice" role="status">
          <p>This show has changed.</p>
          <button
            className="primary-button"
            onClick={() => setRefundConfirm(true)}
          >
            Get full refund
          </button>
        </section>
      )}
      <div className="detail-layout">
        <TicketStub ticket={ticket} event={event} />
        <aside className="card">
          <h2>Receipt</h2>
          <div className="summary-row">
            <span>Ticket</span>
            <strong>{formatPaise(ticket.pricePaise)}</strong>
          </div>
          <div className="summary-row muted">
            <span>Fee</span>
            <strong>{formatPaise(ticket.feePaise)}</strong>
          </div>
          <div className="tear-line" />
          <div className="summary-row total">
            <span>Paid</span>
            <strong>{formatPaise(ticket.pricePaise + ticket.feePaise)}</strong>
          </div>
          {refunds.length > 0 && (
            <div className="refund-status">
              <strong>Total refunded {formatPaise(refundTotal)}</strong>
              {refunds.map((refund) => (
                <div className="refund-item" key={refund.id}>
                  <strong>
                    {refund.label || refund.reason} ·{" "}
                    {formatPaise(refund.amountPaise)} · {refund.status}
                  </strong>
                  <span>
                    Promised {dateLabel(refund.promisedBy).split(" · ")[0]}
                  </span>
                  <button
                    className="secondary-button"
                    onClick={() => advance(refund.id)}
                  >
                    Advance refund status
                  </button>
                </div>
              ))}
            </div>
          )}
          {ticket.status === "valid" &&
            (canCancel(new Date(event.startsAt), new Date()) ? (
              <button
                className="danger-button"
                onClick={() => setConfirm(true)}
              >
                Cancel ticket
              </button>
            ) : (
              <p className="field-error">
                Cancellation closes 6 hours before the show.
              </p>
            ))}
        </aside>
      </div>
      {confirm && (
        <div className="dialog-backdrop">
          <div className="dialog" role="dialog" aria-modal="true">
            <h2>Cancel seat {ticket.seat}?</h2>
            <p>
              You receive {formatPaise(cancelRefundPaise(ticket.pricePaise))}.
              The fee is not returned.
            </p>
            <button className="danger-button" onClick={cancel}>
              Confirm cancellation
            </button>
            <button
              className="secondary-button"
              onClick={() => setConfirm(false)}
            >
              Keep ticket
            </button>
          </div>
        </div>
      )}
      {refundConfirm && (
        <div className="dialog-backdrop">
          <div
            className="dialog"
            role="dialog"
            aria-modal="true"
            aria-labelledby="changed-refund-title"
          >
            <h2 id="changed-refund-title">Get a full refund?</h2>
            <p>
              You will receive{" "}
              {formatPaise(ticket.pricePaise + ticket.feePaise)} for your ticket
              and fee. Your seat will be released.
            </p>
            <button className="primary-button" onClick={claimFullRefund}>
              Confirm full refund
            </button>
            <button
              className="secondary-button"
              onClick={() => setRefundConfirm(false)}
            >
              Keep ticket
            </button>
          </div>
        </div>
      )}
      <div className="ticket-actions">
        <button className="secondary-button" onClick={calendar}>
          Add to calendar
        </button>
        <button className="secondary-button" onClick={() => window.print()}>
          Download or print
        </button>
      </div>
    </div>
  );
}
