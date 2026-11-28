import { feePaise } from './money'
import {
  canCancel,
  canOffer,
  cancelRefundPaise,
  holdExpiry,
  offerExpiry,
  resaleBonusRefundPaise,
} from './rules'
import { sortSeatLabels } from './seatMap'
import { isEventBookable } from './eventEditor'

const INACTIVE_HOLD_STATUSES = new Set(['expired', 'released', 'paid'])
const ACTIVE_WAITLIST_STATUSES = new Set(['waiting', 'offered', 'accepted'])

function seatParts(label) {
  const match = /^([A-Z]+)(\d+)$/.exec(label)
  return match ? { row: match[1], number: Number(match[2]) } : null
}

function setSeatState(data, eventId, label, status) {
  const parts = seatParts(label)
  const event = data.events.find((item) => item.id === eventId)
  if (!parts || !event?.seats?.[parts.row] || !(parts.number in event.seats[parts.row])) {
    throw new Error(`Seat ${label} is not part of event ${eventId}`)
  }
  event.seats[parts.row][parts.number] = status
}

function trySetSeatState(data, eventId, label, status) {
  const parts = seatParts(label)
  const event = data.events.find((item) => item.id === eventId)
  if (!parts || !event?.seats?.[parts.row] || !(parts.number in event.seats[parts.row])) {
    return false
  }
  event.seats[parts.row][parts.number] = status
  return true
}

function offerSeatToNextWaiting(data, eventId, seat, rescueTicketId, now) {
  const event = data.events.find((item) => item.id === eventId)
  if (!event || !trySetSeatState(data, eventId, seat, 'available')) return false

  const next = Object.values(data.waitlists)
    .filter((entry) => entry.eventId === eventId && entry.status === 'waiting')
    .sort((left, right) => left.joinedAt.localeCompare(right.joinedAt))[0]

  if (next && event.status === 'published' && canOffer(new Date(event.startsAt), new Date(now))) {
    next.status = 'offered'
    next.offeredAt = new Date(now).toISOString()
    next.offerUntil = offerExpiry(new Date(now)).toISOString()
    next.seat = seat
    next.rescueTicketId = rescueTicketId || null
    trySetSeatState(data, eventId, seat, 'offered')
    return true
  }

  return true
}

function exitHold(data, hold, status, now) {
  if (!hold || INACTIVE_HOLD_STATUSES.has(hold.status)) return false

  hold.status = status
  hold.closedAt = new Date(now).toISOString()
  const waitlistEntry = hold.waitlistEntryId ? data.waitlists[hold.waitlistEntryId] : null
  if (waitlistEntry?.status === 'accepted') {
    waitlistEntry.status = status === 'expired' ? 'expired' : 'left'
    waitlistEntry.holdId = null
    waitlistEntry.updatedAt = hold.closedAt
  }

  for (const seat of hold.seats) {
    if ((hold.waitlistEntryId || hold.rescueTicketId) && hold.seats.length === 1) {
      offerSeatToNextWaiting(data, hold.eventId, seat, hold.rescueTicketId, now)
    } else {
      trySetSeatState(data, hold.eventId, seat, 'available')
    }
  }
  return true
}

function isExpiredHold(hold, now) {
  if (!hold || INACTIVE_HOLD_STATUSES.has(hold.status)) return false
  const heldAt = new Date(hold.heldAt)
  const expiresAt = holdExpiry(heldAt).getTime()
  return !Number.isFinite(expiresAt) || expiresAt <= now
}

export function getActiveHold(data, accountId, now = Date.now()) {
  return Object.values(data.holds ?? {}).find((hold) => {
    if (hold.accountId !== accountId || INACTIVE_HOLD_STATUSES.has(hold.status)) return false
    const heldAt = new Date(hold.heldAt)
    return Number.isFinite(heldAt.getTime()) && holdExpiry(heldAt).getTime() > now
  }) ?? null
}

export function getActiveWaitlistEntry(data, eventId, accountId) {
  return Object.values(data.waitlists ?? {}).find((entry) =>
    entry.eventId === eventId
    && entry.accountId === accountId
    && ACTIVE_WAITLIST_STATUSES.has(entry.status),
  ) ?? null
}

export function createSeatHold(data, { id, eventId, accountId, seats, now = Date.now() }) {
  if (!Array.isArray(seats) || seats.length === 0 || seats.length > 6) {
    throw new Error('Choose between 1 and 6 seats')
  }
  if (getActiveHold(data, accountId, now)) {
    throw new Error('You already have seats held. Resume checkout or release them first.')
  }

  const event = data.events.find((item) => item.id === eventId)
  if (!isEventBookable(event, now)) throw new Error('This event is not available for booking')
  const orderedSeats = sortSeatLabels(seats)
  if (new Set(orderedSeats).size !== orderedSeats.length) throw new Error('A seat was selected more than once')

  for (const seat of orderedSeats) {
    const parts = seatParts(seat)
    if (!parts || event.seats?.[parts.row]?.[parts.number] !== 'available') {
      throw new Error(`Seat ${seat} is no longer available`)
    }
  }

  const next = structuredClone(data)
  for (const seat of orderedSeats) setSeatState(next, eventId, seat, 'held')
  next.holds[id] = {
    id,
    eventId,
    accountId,
    seats: orderedSeats,
    heldAt: new Date(now).toISOString(),
    status: 'active',
  }
  return next
}

export function acceptWaitlistOffer(data, { entryId, holdId, accountId, now = Date.now() }) {
  if (getActiveHold(data, accountId, now)) {
    throw new Error('You already have seats held. Resume checkout or release them first.')
  }
  const entry = data.waitlists[entryId]
  if (!entry || entry.accountId !== accountId || entry.status !== 'offered') {
    throw new Error('This waitlist offer is no longer available')
  }
  const offerDeadline = new Date(entry.offerUntil).getTime()
  if (!Number.isFinite(offerDeadline) || offerDeadline <= now) {
    throw new Error('This waitlist offer has expired')
  }
  const event = data.events.find((item) => item.id === entry.eventId)
  if (!isEventBookable(event, now)) throw new Error('This event is not available for booking')
  if (!event || !entry.seat || event.seats?.[entry.seat[0]]?.[Number(entry.seat.slice(1))] !== 'offered') {
    throw new Error('This waitlist seat is no longer available')
  }

  const next = structuredClone(data)
  const acceptedEntry = next.waitlists[entryId]
  acceptedEntry.status = 'accepted'
  acceptedEntry.acceptedAt = new Date(now).toISOString()
  acceptedEntry.holdId = holdId
  acceptedEntry.offerUntil = null
  setSeatState(next, entry.eventId, entry.seat, 'held')
  next.holds[holdId] = {
    id: holdId,
    eventId: entry.eventId,
    accountId,
    seats: [entry.seat],
    heldAt: new Date(now).toISOString(),
    status: 'active',
    waitlistEntryId: entryId,
    rescueTicketId: entry.rescueTicketId || null,
  }
  return next
}

export function joinWaitlist(data, { id, eventId, accountId, now = Date.now() }) {
  if (getActiveWaitlistEntry(data, eventId, accountId)) return data
  const event = data.events.find((item) => item.id === eventId)
  if (!event || event.status !== 'published') throw new Error('This event is not available')
  const next = structuredClone(data)
  next.waitlists[id] = {
    id,
    eventId,
    accountId,
    status: 'waiting',
    joinedAt: new Date(now).toISOString(),
  }
  return next
}

export function leaveWaitlist(data, entryId, now = Date.now()) {
  const entry = data.waitlists[entryId]
  if (!entry || !['waiting', 'offered'].includes(entry.status)) return data

  const next = structuredClone(data)
  const leaving = next.waitlists[entryId]
  const { eventId, seat, rescueTicketId } = leaving
  leaving.status = 'left'
  leaving.leftAt = new Date(now).toISOString()
  leaving.offerUntil = null
  if (seat) offerSeatToNextWaiting(next, eventId, seat, rescueTicketId, now)
  return next
}

export function releaseHold(data, holdId, now = Date.now()) {
  const hold = data.holds[holdId]
  if (!hold || INACTIVE_HOLD_STATUSES.has(hold.status)) return data
  const next = structuredClone(data)
  exitHold(next, next.holds[holdId], 'released', now)
  return next
}

export function processExpiredReservations(data, now = Date.now()) {
  const expiredHolds = Object.values(data.holds ?? {}).filter((hold) => isExpiredHold(hold, now))
  const expiredOffers = Object.values(data.waitlists ?? {}).filter((entry) => {
    if (entry.status !== 'offered') return false
    const offerDeadline = new Date(entry.offerUntil).getTime()
    return !Number.isFinite(offerDeadline) || offerDeadline <= now
  })

  if (expiredHolds.length === 0 && expiredOffers.length === 0) {
    return { data, changed: false }
  }

  const next = structuredClone(data)
  for (const hold of expiredHolds) {
    exitHold(next, next.holds[hold.id], 'expired', now)
  }
  for (const expiredEntry of expiredOffers) {
    const entry = next.waitlists[expiredEntry.id]
    if (entry?.status !== 'offered') continue
    entry.status = 'expired'
    entry.expiredAt = new Date(now).toISOString()
    entry.offerUntil = null
    if (entry.seat) {
      offerSeatToNextWaiting(next, entry.eventId, entry.seat, entry.rescueTicketId, now)
    }
  }
  return { data: next, changed: true }
}

export function cancelTicket(data, { ticketId, refundId, now = Date.now() }) {
  const ticket = data.tickets.find((item) => item.id === ticketId)
  if (!ticket || ticket.status !== 'valid') throw new Error('This ticket cannot be cancelled')
  const event = data.events.find((item) => item.id === ticket.eventId)
  if (!event || !canCancel(new Date(event.startsAt), new Date(now))) {
    throw new Error('Cancellation is no longer available')
  }

  const next = structuredClone(data)
  const cancelledTicket = next.tickets.find((item) => item.id === ticketId)
  cancelledTicket.status = 'cancelled'
  const requestedAt = new Date(now).toISOString()
  next.refunds[refundId] = {
    id: refundId,
    ticketId,
    reason: 'cancel',
    label: 'Ticket cancelled',
    amountPaise: cancelRefundPaise(ticket.pricePaise),
    status: 'queued',
    promisedBy: new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString(),
    requestedAt,
  }
  offerSeatToNextWaiting(next, ticket.eventId, ticket.seat, ticketId, now)
  return next
}

export function claimShowChangeRefund(data, { ticketId, refundId, now = Date.now() }) {
  const ticket = data.tickets.find((item) => item.id === ticketId)
  if (!ticket || ticket.status !== 'valid' || ticket.showChanged !== true) {
    throw new Error('A full refund is not available for this ticket')
  }
  if (!refundId) throw new Error('Refund ID is required')
  const event = data.events.find((item) => item.id === ticket.eventId)
  if (!event || event.status !== 'published') {
    throw new Error('This changed show is no longer available')
  }

  const next = structuredClone(data)
  const changedTicket = next.tickets.find((item) => item.id === ticketId)
  changedTicket.status = 'cancelled'
  changedTicket.showChanged = false
  changedTicket.showChangedRefundedAt = new Date(now).toISOString()
  next.refunds[refundId] = {
    id: refundId,
    ticketId,
    reason: 'show-changed',
    label: 'Show changed',
    amountPaise: ticket.pricePaise + ticket.feePaise,
    status: 'queued',
    promisedBy: new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString(),
    requestedAt: changedTicket.showChangedRefundedAt,
  }
  offerSeatToNextWaiting(next, ticket.eventId, ticket.seat, null, now)
  return next
}

export function completeHold(data, {
  holdId,
  accountId,
  bookingId,
  tickets,
  resaleRefundId,
  now = Date.now(),
}) {
  const hold = data.holds[holdId]
  if (!hold || INACTIVE_HOLD_STATUSES.has(hold.status)) throw new Error('This hold is no longer available')
  if (hold.accountId !== accountId) throw new Error('This hold belongs to another account')
  if (isExpiredHold(hold, now)) throw new Error('This hold has expired')
  if (!Array.isArray(tickets) || tickets.length !== hold.seats.length) {
    throw new Error('Ticket details do not match the held seats')
  }
  const event = data.events.find((item) => item.id === hold.eventId)
  if (!isEventBookable(event, now)) throw new Error('This event is no longer available for booking')
  for (const seat of hold.seats) {
    const parts = seatParts(seat)
    if (!parts || event.seats?.[parts.row]?.[parts.number] !== 'held') {
      throw new Error(`Seat ${seat} is no longer held`)
    }
  }
  if (hold.waitlistEntryId) {
    const acceptedEntry = data.waitlists[hold.waitlistEntryId]
    if (acceptedEntry?.status !== 'accepted' || acceptedEntry.accountId !== accountId) {
      throw new Error('This waitlist offer is no longer accepted')
    }
  }

  const next = structuredClone(data)
  const paidEvent = next.events.find((item) => item.id === hold.eventId)
  const orderedSeats = sortSeatLabels(hold.seats)
  for (const seat of orderedSeats) setSeatState(next, hold.eventId, seat, 'booked')
  const fee = feePaise(paidEvent.pricePaise)
  const bookingAmountPaise = orderedSeats.length * (paidEvent.pricePaise + fee)
  next.bookings[bookingId] = {
    id: bookingId,
    eventId: paidEvent.id,
    accountId,
    seats: orderedSeats,
    amountPaise: bookingAmountPaise,
    createdAt: new Date(now).toISOString(),
  }
  next.tickets.push(...orderedSeats.map((seat, index) => ({
    id: tickets[index].id,
    code: tickets[index].code,
    accountId,
    eventId: paidEvent.id,
    seat,
    pricePaise: paidEvent.pricePaise,
    feePaise: fee,
    status: 'valid',
    bookingId,
  })))

  if (hold.waitlistEntryId) {
    const acceptedEntry = next.waitlists[hold.waitlistEntryId]
    acceptedEntry.status = 'bought'
    acceptedEntry.boughtAt = new Date(now).toISOString()
    acceptedEntry.holdId = null
  }
  next.holds[holdId].status = 'paid'
  next.holds[holdId].paidAt = new Date(now).toISOString()
  next.holds[holdId].bookingId = bookingId

  if (hold.rescueTicketId) {
    const originalTicket = next.tickets.find((item) => item.id === hold.rescueTicketId)
    if (!originalTicket || originalTicket.status !== 'cancelled') {
      throw new Error('The original cancelled ticket could not be found')
    }
    const alreadyRefunded = Object.values(next.refunds).some((refund) =>
      refund.ticketId === originalTicket.id && refund.reason === 'resale',
    )
    if (!alreadyRefunded) {
      next.refunds[resaleRefundId] = {
        id: resaleRefundId,
        ticketId: originalTicket.id,
        reason: 'resale',
        label: 'Seat resold',
        amountPaise: resaleBonusRefundPaise(originalTicket.pricePaise),
        status: 'queued',
        promisedBy: new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString(),
        requestedAt: new Date(now).toISOString(),
      }
    }
  }

  return next
}

export function getTicketRefunds(data, ticketId) {
  return Object.values(data.refunds ?? {})
    .filter((refund) => refund.ticketId === ticketId)
    .sort((left, right) => left.requestedAt.localeCompare(right.requestedAt))
}

export function getTicketRefundTotalPaise(data, ticketId) {
  return getTicketRefunds(data, ticketId).reduce((total, refund) => total + refund.amountPaise, 0)
}
