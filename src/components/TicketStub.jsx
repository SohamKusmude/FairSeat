import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import QRCode from "qrcode";
import { shouldShowTicketQr } from "../utils/ticketViews";
import { dateLabel } from "../utils/appHelpers";

export function QR({ value, compact = false }) {
  const [src, setSrc] = useState("");
  useEffect(() => {
    QRCode.toDataURL(value, {
      width: compact ? 180 : 240,
      margin: 4,
      color: { dark: "#000000", light: "#FFFFFF" },
    })
      .then(setSrc)
      .catch(() => setSrc(""));
  }, [value, compact]);
  return src ? <img src={src} alt={`QR code ${value}`} /> : null;
}

export function TicketStub({ ticket, event, compact = false }) {
  const showQr = shouldShowTicketQr(ticket);
  return (
    <article
      className={`ticket-stub ${compact ? "compact" : ""} ${showQr ? "" : "ticket-stub-qr-hidden"}`}
    >
      <div>
        <span className="status-pill">{ticket.status}</span>
        <h2>{event.title}</h2>
        <p>{dateLabel(event.startsAt)}</p>
        <p>
          {event.venue}, {event.city}
        </p>
        <div className="ticket-seat">
          <strong>Seat {ticket.seat}</strong>
        </div>
      </div>
      {showQr && (
        <>
          <div className="tear-line vertical" />
          <div className="ticket-qr">
            <QR value={ticket.code} compact={compact} />
            <span>{ticket.code}</span>
            {!compact && <Link to={`/tickets/${ticket.id}`}>View ticket</Link>}
          </div>
        </>
      )}
    </article>
  );
}
