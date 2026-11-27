import { describe, expect, it } from 'vitest'
import { getTicketGroups, isBookingOwner, restoreAvailableSeats, shouldShowTicketQr } from './ticketViews'

const NOW = Date.parse('2026-11-27T12:00:00.000Z')

describe('ticket display rules', () => {
  it('restores only still-available saved seats in numeric order', () => {
    const event = {
      id: 'show',
      seats: {
        A: { 2: 'available', 10: 'available', 11: 'held' },
        B: { 1: 'booked' },
      },
    }

    expect(restoreAvailableSeats(event, {
      eventId: 'show',
      seats: ['A10', 'A11', 'A2', 'B1'],
    })).toEqual(['A2', 'A10'])
    expect(restoreAvailableSeats(event, { eventId: 'other', seats: ['A2'] })).toEqual([])
  })

  it('places every ticket in exactly one tab and includes shows started less than three hours ago', () => {
    const tickets = [
      { id: 'future', eventId: 'future', status: 'valid' },
      { id: 'recent', eventId: 'recent', status: 'valid' },
      { id: 'boundary', eventId: 'boundary', status: 'valid' },
      { id: 'old', eventId: 'old', status: 'valid' },
      { id: 'used', eventId: 'future', status: 'used' },
      { id: 'cancelled', eventId: 'future', status: 'cancelled' },
      { id: 'unknown', eventId: 'missing', status: 'valid' },
    ]
    const events = [
      { id: 'future', startsAt: new Date(NOW + 1000).toISOString() },
      { id: 'recent', startsAt: new Date(NOW - (3 * 60 * 60 * 1000) + 1).toISOString() },
      { id: 'boundary', startsAt: new Date(NOW - 3 * 60 * 60 * 1000).toISOString() },
      { id: 'old', startsAt: new Date(NOW - 4 * 60 * 60 * 1000).toISOString() },
    ]

    const groups = getTicketGroups(tickets, events, null, NOW)
    const groupedIds = [...groups.upcoming, ...groups.past].map((ticket) => ticket.id)

    expect(groups.upcoming.map((ticket) => ticket.id)).toEqual(['future', 'recent'])
    expect(groups.past.map((ticket) => ticket.id)).toEqual(['boundary', 'old', 'used', 'cancelled', 'unknown'])
    expect(groupedIds).toHaveLength(tickets.length)
    expect(new Set(groupedIds).size).toBe(tickets.length)
  })

  it('hides QR codes only for used and cancelled tickets', () => {
    expect(shouldShowTicketQr({ status: 'valid' })).toBe(true)
    expect(shouldShowTicketQr({ status: 'past' })).toBe(true)
    expect(shouldShowTicketQr({ status: 'used' })).toBe(false)
    expect(shouldShowTicketQr({ status: 'cancelled' })).toBe(false)
  })

  it('allows only the booking owner to view a booking', () => {
    const booking = { accountId: 'owner' }
    expect(isBookingOwner(booking, { id: 'owner' })).toBe(true)
    expect(isBookingOwner(booking, { id: 'other' })).toBe(false)
    expect(isBookingOwner(booking, null)).toBe(false)
  })
})
