import { sortSeatLabels } from './seatMap'

const THREE_HOURS = 3 * 60 * 60 * 1000

export function restoreAvailableSeats(event, pendingSelection) {
  if (!event || pendingSelection?.eventId !== event.id) return []
  const seats = (pendingSelection.seats || []).filter((label) => {
    const match = /^([A-Z]+)(\d+)$/.exec(label)
    return match && event.seats?.[match[1]]?.[Number(match[2])] === 'available'
  })
  return sortSeatLabels(seats)
}

export function getTicketGroups(tickets, events, pastEvent, now = Date.now()) {
  const upcoming = []
  const past = []

  for (const ticket of tickets) {
    const event = ticket.eventId === pastEvent?.id
      ? pastEvent
      : events.find((item) => item.id === ticket.eventId)
    const startsAt = event ? new Date(event.startsAt).getTime() : Number.NaN
    const belongsUpcoming = ticket.status === 'valid'
      && Number.isFinite(startsAt)
      && startsAt > now - THREE_HOURS

    if (belongsUpcoming) upcoming.push(ticket)
    else past.push(ticket)
  }

  return { upcoming, past }
}

export function shouldShowTicketQr(ticket) {
  return ticket.status !== 'cancelled' && ticket.status !== 'used'
}

export function isBookingOwner(booking, account) {
  return Boolean(booking && account && booking.accountId === account.id)
}
