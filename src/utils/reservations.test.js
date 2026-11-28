import { describe, expect, it } from 'vitest'
import {
  acceptWaitlistOffer,
  cancelTicket,
  claimShowChangeRefund,
  completeHold,
  createSeatHold,
  getActiveWaitlistEntry,
  getTicketRefundTotalPaise,
  joinWaitlist,
  processExpiredReservations,
  releaseHold,
} from './reservations'

const NOW = Date.parse('2026-11-27T12:00:00.000Z')

function event(seats = { A: { 1: 'available', 2: 'available', 3: 'available', 4: 'available', 5: 'available', 6: 'available', 7: 'available', 8: 'available' } }) {
  return {
    id: 'show',
    status: 'published',
    startsAt: '2026-12-20T13:00:00.000Z',
    pricePaise: 20000,
    seats,
  }
}

function data(overrides = {}) {
  return {
    accounts: [],
    events: [event()],
    holds: {},
    waitlists: {},
    tickets: [],
    bookings: {},
    refunds: {},
    ...overrides,
  }
}

describe('reservation state transitions', () => {
  it('expires a hold even when checkout is not open and does not mutate its input', () => {
    const source = data({
      events: [event({ A: { 1: 'held' } })],
      holds: {
        hold: {
          id: 'hold',
          eventId: 'show',
          accountId: 'customer',
          seats: ['A1'],
          heldAt: new Date(NOW - 5 * 60 * 1000).toISOString(),
          status: 'active',
        },
      },
    })

    const result = processExpiredReservations(source, NOW)

    expect(result.changed).toBe(true)
    expect(result.data.events[0].seats.A[1]).toBe('available')
    expect(result.data.holds.hold.status).toBe('expired')
    expect(source.events[0].seats.A[1]).toBe('held')
    const unchanged = processExpiredReservations(result.data, NOW)
    expect(unchanged.changed).toBe(false)
    expect(unchanged.data).toBe(result.data)
  })

  it('continues expiring reservations when some seats are missing from the event layout', () => {
    const source = data({
      events: [event({ A: { 1: 'held', 2: 'offered' } })],
      holds: {
        missing: {
          id: 'missing',
          eventId: 'show',
          accountId: 'customer-one',
          seats: ['C3'],
          heldAt: new Date(NOW - 5 * 60 * 1000).toISOString(),
          status: 'active',
        },
        valid: {
          id: 'valid',
          eventId: 'show',
          accountId: 'customer-two',
          seats: ['A1'],
          heldAt: new Date(NOW - 5 * 60 * 1000).toISOString(),
          status: 'active',
        },
      },
      waitlists: {
        missingOffer: {
          id: 'missingOffer',
          eventId: 'show',
          accountId: 'customer-three',
          status: 'offered',
          seat: 'C3',
          joinedAt: new Date(NOW - 4000).toISOString(),
          offerUntil: new Date(NOW - 1).toISOString(),
        },
        expiredOffer: {
          id: 'expiredOffer',
          eventId: 'show',
          accountId: 'customer-four',
          status: 'offered',
          seat: 'A2',
          joinedAt: new Date(NOW - 3000).toISOString(),
          offerUntil: new Date(NOW - 1).toISOString(),
        },
        next: {
          id: 'next',
          eventId: 'show',
          accountId: 'customer-five',
          status: 'waiting',
          joinedAt: new Date(NOW - 2000).toISOString(),
        },
      },
    })

    const result = processExpiredReservations(source, NOW)

    expect(result.data.holds.missing.status).toBe('expired')
    expect(result.data.holds.valid.status).toBe('expired')
    expect(result.data.waitlists.missingOffer.status).toBe('expired')
    expect(result.data.waitlists.expiredOffer.status).toBe('expired')
    expect(result.data.waitlists.next.status).toBe('offered')
    expect(result.data.events[0].seats.A[1]).toBe('available')
    expect(result.data.events[0].seats.A[2]).toBe('offered')
  })

  it('refuses a second active hold and limits a hold to six seats', () => {
    const source = data()
    const first = createSeatHold(source, {
      id: 'hold-one',
      eventId: 'show',
      accountId: 'customer',
      seats: ['A1'],
      now: NOW,
    })

    expect(() => createSeatHold(first, {
      id: 'hold-two',
      eventId: 'show',
      accountId: 'customer',
      seats: ['A2'],
      now: NOW + 1000,
    })).toThrow('You already have seats held')
    expect(() => createSeatHold(source, {
      id: 'hold-too-large',
      eventId: 'show',
      accountId: 'customer',
      seats: ['A1', 'A2', 'A3', 'A4', 'A5', 'A6', 'A7'],
      now: NOW,
    })).toThrow('Choose between 1 and 6 seats')
  })

  it('refuses a hold or payment once an event has started', () => {
    const alreadyStarted = { ...event(), startsAt: new Date(NOW).toISOString() }
    expect(() => createSeatHold(data({ events: [alreadyStarted] }), {
      id: 'late-hold',
      eventId: 'show',
      accountId: 'customer',
      seats: ['A1'],
      now: NOW,
    })).toThrow('not available for booking')

    const startsSoon = { ...event(), startsAt: new Date(NOW + 60_000).toISOString() }
    const active = createSeatHold(data({ events: [startsSoon] }), {
      id: 'soon-hold',
      eventId: 'show',
      accountId: 'customer',
      seats: ['A1'],
      now: NOW,
    })
    expect(() => completeHold(active, {
      holdId: 'soon-hold',
      accountId: 'customer',
      bookingId: 'late-booking',
      tickets: [{ id: 'late-ticket', code: 'LATE' }],
      resaleRefundId: 'late-refund',
      now: NOW + 60_000,
    })).toThrow('no longer available for booking')
  })

  it('refuses payment for another account and for an expired hold', () => {
    const active = createSeatHold(data(), {
      id: 'hold',
      eventId: 'show',
      accountId: 'owner',
      seats: ['A1'],
      now: NOW,
    })
    const payment = {
      holdId: 'hold',
      bookingId: 'booking',
      tickets: [{ id: 'ticket', code: 'ticket-code' }],
      resaleRefundId: 'refund',
      now: NOW + 1000,
    }

    expect(() => completeHold(active, { ...payment, accountId: 'other' })).toThrow('This hold belongs to another account')
    expect(() => completeHold(active, { ...payment, accountId: 'owner', now: NOW + 5 * 60 * 1000 })).toThrow('This hold has expired')
  })

  it('expires an offer and passes the same rescue seat to the next waiter', () => {
    const source = data({
      events: [event({ A: { 1: 'offered' } })],
      waitlists: {
        first: {
          id: 'first',
          eventId: 'show',
          accountId: 'one',
          status: 'offered',
          seat: 'A1',
          rescueTicketId: 'original',
          joinedAt: new Date(NOW - 3000).toISOString(),
          offerUntil: new Date(NOW - 1).toISOString(),
        },
        second: {
          id: 'second',
          eventId: 'show',
          accountId: 'two',
          status: 'waiting',
          joinedAt: new Date(NOW - 2000).toISOString(),
        },
      },
    })

    const result = processExpiredReservations(source, NOW)

    expect(result.data.waitlists.first.status).toBe('expired')
    expect(result.data.waitlists.second.status).toBe('offered')
    expect(result.data.waitlists.second.seat).toBe('A1')
    expect(result.data.waitlists.second.rescueTicketId).toBe('original')
    expect(result.data.events[0].seats.A[1]).toBe('offered')
  })

  it('refuses a waitlist offer while the user has another active hold', () => {
    const offered = data({
      events: [event({ A: { 1: 'offered', 2: 'available' } })],
      waitlists: {
        offer: {
          id: 'offer',
          eventId: 'show',
          accountId: 'customer',
          status: 'offered',
          seat: 'A1',
          offerUntil: new Date(NOW + 60_000).toISOString(),
          joinedAt: new Date(NOW - 1000).toISOString(),
        },
      },
    })
    const active = createSeatHold(offered, {
      id: 'existing-hold',
      eventId: 'show',
      accountId: 'customer',
      seats: ['A2'],
      now: NOW,
    })

    expect(() => acceptWaitlistOffer(active, {
      entryId: 'offer',
      holdId: 'second-hold',
      accountId: 'customer',
      now: NOW,
    })).toThrow('You already have seats held')
  })

  it('lets a user rejoin after an earlier entry is no longer active', () => {
    const source = data({
      waitlists: {
        old: {
          id: 'old',
          eventId: 'show',
          accountId: 'customer',
          status: 'left',
          joinedAt: new Date(NOW - 5000).toISOString(),
        },
      },
    })
    const joined = joinWaitlist(source, {
      id: 'new',
      eventId: 'show',
      accountId: 'customer',
      now: NOW,
    })

    expect(joined.waitlists.new.status).toBe('waiting')
    expect(getActiveWaitlistEntry(joined, 'show', 'customer').id).toBe('new')
    expect(joinWaitlist(joined, { id: 'duplicate', eventId: 'show', accountId: 'customer', now: NOW })).toBe(joined)
  })

  it('passes a released accepted rescue seat to the next waiting person', () => {
    const accepted = acceptWaitlistOffer(data({
      events: [event({ A: { 1: 'offered' } })],
      waitlists: {
        accepted: {
          id: 'accepted',
          eventId: 'show',
          accountId: 'buyer',
          status: 'offered',
          seat: 'A1',
          rescueTicketId: 'original',
          offerUntil: new Date(NOW + 60_000).toISOString(),
          joinedAt: new Date(NOW - 2000).toISOString(),
        },
        next: {
          id: 'next',
          eventId: 'show',
          accountId: 'next-buyer',
          status: 'waiting',
          joinedAt: new Date(NOW - 1000).toISOString(),
        },
      },
    }), { entryId: 'accepted', holdId: 'hold', accountId: 'buyer', now: NOW })
    const released = releaseHold(accepted, 'hold', NOW + 1000)

    expect(released.waitlists.accepted.status).toBe('left')
    expect(released.waitlists.next.status).toBe('offered')
    expect(released.waitlists.next.rescueTicketId).toBe('original')
    expect(released.events[0].seats.A[1]).toBe('offered')
  })

  it('keeps the original cancelled ticket linked when cancellation starts a waitlist offer', () => {
    const source = data({
      events: [event({ A: { 1: 'booked' } })],
      tickets: [{
        id: 'original',
        accountId: 'owner',
        eventId: 'show',
        seat: 'A1',
        pricePaise: 20000,
        feePaise: 1000,
        status: 'valid',
      }],
      waitlists: {
        waiting: {
          id: 'waiting',
          eventId: 'show',
          accountId: 'buyer',
          status: 'waiting',
          joinedAt: new Date(NOW - 1000).toISOString(),
        },
      },
    })
    const cancelled = cancelTicket(source, { ticketId: 'original', refundId: 'refund', now: NOW })

    expect(cancelled.tickets[0].status).toBe('cancelled')
    expect(cancelled.waitlists.waiting.status).toBe('offered')
    expect(cancelled.waitlists.waiting.rescueTicketId).toBe('original')
    expect(cancelled.events[0].seats.A[1]).toBe('offered')
  })

  it('gives a changed-show ticket a one-time full refund without a resale bonus', () => {
    const source = data({
      events: [event({ A: { 1: 'booked' } })],
      tickets: [{
        id: 'changed-ticket',
        accountId: 'owner',
        eventId: 'show',
        seat: 'A1',
        pricePaise: 20000,
        feePaise: 1000,
        status: 'valid',
        showChanged: true,
      }],
      waitlists: {
        waiting: {
          id: 'waiting',
          eventId: 'show',
          accountId: 'buyer',
          status: 'waiting',
          joinedAt: new Date(NOW - 1000).toISOString(),
        },
      },
    })

    const refunded = claimShowChangeRefund(source, {
      ticketId: 'changed-ticket',
      refundId: 'changed-refund',
      now: NOW,
    })

    expect(refunded.tickets[0].status).toBe('cancelled')
    expect(refunded.refunds['changed-refund'].amountPaise).toBe(21000)
    expect(refunded.refunds['changed-refund'].reason).toBe('show-changed')
    expect(refunded.waitlists.waiting.status).toBe('offered')
    expect(refunded.waitlists.waiting.rescueTicketId).toBeNull()
    expect(refunded.events[0].seats.A[1]).toBe('offered')
    expect(getTicketRefundTotalPaise(refunded, 'changed-ticket')).toBe(21000)
    expect(() => claimShowChangeRefund(refunded, {
      ticketId: 'changed-ticket',
      refundId: 'second-refund',
      now: NOW + 1000,
    })).toThrow('A full refund is not available')
  })

  it('passes a released show-change offer to the next waiting person', () => {
    const source = data({
      events: [event({ A: { 1: 'booked' } })],
      tickets: [{
        id: 'changed-ticket',
        accountId: 'original-owner',
        eventId: 'show',
        seat: 'A1',
        pricePaise: 20000,
        feePaise: 1000,
        status: 'valid',
        showChanged: true,
      }],
      waitlists: {
        first: {
          id: 'first',
          eventId: 'show',
          accountId: 'first-buyer',
          status: 'waiting',
          joinedAt: new Date(NOW - 3000).toISOString(),
        },
        next: {
          id: 'next',
          eventId: 'show',
          accountId: 'next-buyer',
          status: 'waiting',
          joinedAt: new Date(NOW - 2000).toISOString(),
        },
      },
    })
    const refunded = claimShowChangeRefund(source, {
      ticketId: 'changed-ticket',
      refundId: 'changed-refund',
      now: NOW,
    })
    const accepted = acceptWaitlistOffer(refunded, {
      entryId: 'first',
      holdId: 'first-hold',
      accountId: 'first-buyer',
      now: NOW + 1000,
    })

    expect(accepted.holds['first-hold'].rescueTicketId).toBeNull()
    const released = releaseHold(accepted, 'first-hold', NOW + 2000)

    expect(released.waitlists.first.status).toBe('left')
    expect(released.waitlists.next.status).toBe('offered')
    expect(released.waitlists.next.seat).toBe('A1')
    expect(released.events[0].seats.A[1]).toBe('offered')
  })

  it('keeps accepted offers active until payment and adds one 40% seat-resale refund', () => {
    const source = data({
      events: [event({ A: { 1: 'offered' } })],
      waitlists: {
        offer: {
          id: 'offer',
          eventId: 'show',
          accountId: 'buyer',
          status: 'offered',
          seat: 'A1',
          rescueTicketId: 'original',
          joinedAt: new Date(NOW - 5000).toISOString(),
          offeredAt: new Date(NOW - 1000).toISOString(),
          offerUntil: new Date(NOW + 14 * 60 * 1000).toISOString(),
        },
      },
      tickets: [{
        id: 'original',
        code: 'ORIGINAL',
        accountId: 'owner',
        eventId: 'show',
        seat: 'A1',
        pricePaise: 20000,
        feePaise: 1000,
        status: 'cancelled',
      }],
      refunds: {
        cancellation: {
          id: 'cancellation',
          ticketId: 'original',
          reason: 'cancel',
          amountPaise: 10000,
          status: 'queued',
          requestedAt: new Date(NOW - 4000).toISOString(),
        },
      },
    })
    const accepted = acceptWaitlistOffer(source, {
      entryId: 'offer',
      holdId: 'rescue-hold',
      accountId: 'buyer',
      now: NOW,
    })

    expect(accepted.waitlists.offer.status).toBe('accepted')
    expect(accepted.events[0].seats.A[1]).toBe('held')

    const paid = completeHold(accepted, {
      holdId: 'rescue-hold',
      accountId: 'buyer',
      bookingId: 'booking',
      tickets: [{ id: 'resold-ticket', code: 'RESOLD' }],
      resaleRefundId: 'resale-refund',
      now: NOW + 1000,
    })

    expect(paid.waitlists.offer.status).toBe('bought')
    expect(paid.refunds['resale-refund'].label).toBe('Seat resold')
    expect(paid.refunds['resale-refund'].amountPaise).toBe(8000)
    expect(getTicketRefundTotalPaise(paid, 'original')).toBe(18000)
    expect(Object.values(paid.refunds).filter((refund) => refund.reason === 'resale')).toHaveLength(1)
    expect(() => completeHold(paid, {
      holdId: 'rescue-hold',
      accountId: 'buyer',
      bookingId: 'retry',
      tickets: [{ id: 'duplicate-ticket', code: 'DUPLICATE' }],
      resaleRefundId: 'duplicate-refund',
      now: NOW + 2000,
    })).toThrow('This hold is no longer available')
  })
})
