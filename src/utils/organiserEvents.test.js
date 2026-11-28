import { describe, expect, it } from 'vitest'
import {
  cancelOrganiserEvent,
  checkInTicket,
  countActiveWaitlistEntries,
} from './organiserEvents'

const NOW = Date.parse('2026-11-27T12:00:00.000Z')

function event(id, overrides = {}) {
  return {
    id,
    organiserId: 'organiser',
    status: 'published',
    startsAt: '2026-12-20T13:00:00.000Z',
    seats: { A: { 1: 'booked', 2: 'held', 3: 'offered' } },
    ...overrides,
  }
}

describe('organiser event transitions', () => {
  it('checks a ticket against the selected event and normalizes typed codes', () => {
    const data = {
      events: [event('first'), event('second')],
      tickets: [{
        id: 'ticket',
        code: 'TKT-SECOND',
        eventId: 'second',
        status: 'valid',
      }, {
        id: 'cancelled-ticket',
        code: 'TKT-CANCELLED',
        eventId: 'first',
        status: 'cancelled',
      }],
    }

    expect(checkInTicket(data, { code: '  tkt-second  ', eventId: 'first', now: NOW }).result).toBe('Wrong event')
    const checkedIn = checkInTicket(data, { code: ' tkt-second ', eventId: 'second', now: NOW })
    expect(checkedIn.result).toBe('Valid')
    expect(checkedIn.data.tickets[0].status).toBe('used')
    expect(checkedIn.data.tickets[0].checkedInAt).toBe('2026-11-27T12:00:00.000Z')
    expect(checkInTicket(checkedIn.data, { code: 'TKT-SECOND', eventId: 'second', now: NOW }).result).toBe('Already used')
    expect(checkInTicket(data, { code: 'tkt-cancelled', eventId: 'second', now: NOW }).result).toBe('Cancelled')
    expect(checkInTicket(data, { code: 'missing', eventId: 'second', now: NOW }).result).toBe('Not found')
  })

  it('cancels a published event, fully refunds valid tickets, and closes its holds and waitlist', () => {
    const data = {
      events: [event('show')],
      tickets: [
        { id: 'valid-ticket', eventId: 'show', pricePaise: 20000, feePaise: 1000, status: 'valid' },
        { id: 'used-ticket', eventId: 'show', pricePaise: 20000, feePaise: 1000, status: 'used' },
      ],
      holds: {
        active: { id: 'active', eventId: 'show', status: 'active', seats: ['A2'] },
        paid: { id: 'paid', eventId: 'show', status: 'paid', seats: ['A1'] },
      },
      waitlists: {
        waiting: { id: 'waiting', eventId: 'show', status: 'waiting' },
        offered: { id: 'offered', eventId: 'show', status: 'offered', seat: 'A3' },
        bought: { id: 'bought', eventId: 'show', status: 'bought' },
      },
      refunds: {},
    }

    const result = cancelOrganiserEvent(data, {
      eventId: 'show',
      organiserId: 'organiser',
      refundIds: { 'valid-ticket': 'refund' },
      now: NOW,
    })

    expect(result.events[0].status).toBe('cancelled')
    expect(result.tickets.map((ticket) => ticket.status)).toEqual(['cancelled', 'used'])
    expect(result.refunds.refund.amountPaise).toBe(21000)
    expect(result.refunds.refund.reason).toBe('event-cancelled')
    expect(result.holds.active).toBeUndefined()
    expect(result.holds.paid).toBeDefined()
    expect(result.waitlists.waiting.status).toBe('closed')
    expect(result.waitlists.offered.status).toBe('closed')
    expect(result.waitlists.bought.status).toBe('bought')
    expect(Object.values(result.events[0].seats.A)).toEqual(['available', 'available', 'available'])
    expect(data.events[0].status).toBe('published')
  })

  it('refuses to cancel an event after it has started', () => {
    const data = {
      events: [event('started', { startsAt: new Date(NOW - 1).toISOString() })],
      tickets: [],
      holds: {},
      waitlists: {},
      refunds: {},
    }

    expect(() => cancelOrganiserEvent(data, {
      eventId: 'started',
      organiserId: 'organiser',
      refundIds: {},
      now: NOW,
    })).toThrow('Started events cannot be cancelled.')
    expect(data.events[0].status).toBe('published')
  })

  it('continues to check in valid tickets after their show has started', () => {
    const data = {
      events: [event('started', { startsAt: new Date(NOW - 1).toISOString() })],
      tickets: [{
        id: 'ticket',
        code: 'TKT-STARTED',
        eventId: 'started',
        status: 'valid',
      }],
    }

    expect(checkInTicket(data, {
      code: 'TKT-STARTED',
      eventId: 'started',
      now: NOW,
    }).result).toBe('Valid')
  })

  it('counts only active waitlist entries for the dashboard', () => {
    const waitlists = {
      waiting: { eventId: 'show', status: 'waiting' },
      offered: { eventId: 'show', status: 'offered' },
      accepted: { eventId: 'show', status: 'accepted' },
      left: { eventId: 'show', status: 'left' },
      closed: { eventId: 'show', status: 'closed' },
      other: { eventId: 'other-show', status: 'waiting' },
    }

    expect(countActiveWaitlistEntries(waitlists, 'show')).toBe(3)
  })
})
