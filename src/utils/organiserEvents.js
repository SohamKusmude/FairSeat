import { checkInOnce } from './rules'

const INACTIVE_HOLD_STATUSES = new Set(['expired', 'released', 'paid'])
const ACTIVE_WAITLIST_STATUSES = new Set(['waiting', 'offered', 'accepted'])

export function checkInTicket(data, { code, eventId, now = Date.now() }) {
  const normalizedCode = String(code ?? '').trim().toUpperCase()
  const ticket = data.tickets.find((item) => item.code?.trim().toUpperCase() === normalizedCode)
  if (!ticket) return { data, result: 'Not found' }
  if (ticket.status === 'cancelled') return { data, result: 'Cancelled' }
  if (ticket.status === 'used') return { data, result: 'Already used' }

  const event = data.events.find((item) => item.id === eventId && item.status === 'published')
  if (!event || ticket.eventId !== event.id) return { data, result: 'Wrong event' }
  if (ticket.status !== 'valid') return { data, result: 'Not found' }

  const next = structuredClone(data)
  const nextTicket = next.tickets.find((item) => item.id === ticket.id)
  if (!checkInOnce(nextTicket, new Date(now))) return { data, result: 'Already used' }
  return { data: next, result: 'Valid' }
}

export function countActiveWaitlistEntries(waitlists, eventId) {
  return Object.values(waitlists ?? {}).filter((entry) =>
    entry.eventId === eventId
    && ['waiting', 'offered', 'accepted'].includes(entry.status),
  ).length
}

export function cancelOrganiserEvent(data, { eventId, organiserId, refundIds, now = Date.now() }) {
  const event = data.events.find((item) => item.id === eventId)
  if (!event || event.organiserId !== organiserId) throw new Error('This event is not available')
  if (event.status !== 'published') throw new Error('Only published events can be cancelled')
  const startsAt = new Date(event.startsAt).getTime()
  if (!Number.isFinite(startsAt) || startsAt <= now) {
    throw new Error('Started events cannot be cancelled.')
  }

  const validTickets = data.tickets.filter((ticket) => ticket.eventId === eventId && ticket.status === 'valid')
  for (const ticket of validTickets) {
    if (!refundIds?.[ticket.id]) throw new Error(`Refund ID is missing for ticket ${ticket.id}`)
  }

  const next = structuredClone(data)
  const cancelledAt = new Date(now).toISOString()
  const nextEvent = next.events.find((item) => item.id === eventId)
  nextEvent.status = 'cancelled'
  nextEvent.cancelledAt = cancelledAt

  for (const [holdId, hold] of Object.entries(next.holds)) {
    if (hold.eventId !== eventId || INACTIVE_HOLD_STATUSES.has(hold.status)) continue
    delete next.holds[holdId]
  }

  for (const entry of Object.values(next.waitlists)) {
    if (entry.eventId !== eventId || !ACTIVE_WAITLIST_STATUSES.has(entry.status)) continue
    entry.status = 'closed'
    entry.closedAt = cancelledAt
    entry.offerUntil = null
    entry.holdId = null
  }

  for (const ticket of next.tickets) {
    if (ticket.eventId !== eventId || ticket.status !== 'valid') continue
    ticket.status = 'cancelled'
    ticket.cancelledAt = cancelledAt
    next.refunds[refundIds[ticket.id]] = {
      id: refundIds[ticket.id],
      ticketId: ticket.id,
      reason: 'event-cancelled',
      label: 'Event cancelled',
      amountPaise: ticket.pricePaise + ticket.feePaise,
      status: 'queued',
      promisedBy: new Date(now + 7 * 24 * 60 * 60 * 1000).toISOString(),
      requestedAt: cancelledAt,
    }
  }

  for (const row of Object.values(nextEvent.seats ?? {})) {
    for (const seat of Object.keys(row)) row[seat] = 'available'
  }
  return next
}
