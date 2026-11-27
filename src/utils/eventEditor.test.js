import { describe, expect, it } from 'vitest'
import {
  getEventStartsAt,
  getIndiaDateTimeInputs,
  hasEventChanges,
  hasMaterialShowChange,
  isEventBookable,
  isCustomerVisibleEvent,
  publishEvent,
  upsertEvent,
  validateEventForPublish,
} from './eventEditor'

describe('organiser event editor helpers', () => {
  it('updates a first-saved draft instead of appending a duplicate', () => {
    const firstDraft = { id: 'event-1', title: 'First draft', status: 'draft' }
    const updatedDraft = { ...firstDraft, title: 'Updated draft' }
    const events = upsertEvent([], firstDraft)

    const updatedEvents = upsertEvent(events, updatedDraft)

    expect(updatedEvents).toHaveLength(1)
    expect(updatedEvents[0]).toEqual(updatedDraft)
  })

  it('detects an unchanged publish without changing the existing event', () => {
    const event = {
      id: 'event-1',
      title: 'A show',
      startsAt: '2026-12-20T13:00:00.000Z',
      status: 'published',
      seats: { A: { 1: 'booked' } },
    }

    expect(hasEventChanges(event, { ...event, seats: { A: { 1: 'booked' } } })).toBe(false)
    expect(hasEventChanges(event, { ...event, title: 'Changed title' })).toBe(true)
    expect(event).toEqual({
      id: 'event-1',
      title: 'A show',
      startsAt: '2026-12-20T13:00:00.000Z',
      status: 'published',
      seats: { A: { 1: 'booked' } },
    })
  })

  it('loads and saves event date/time in India time without shifting an unchanged instant', () => {
    const startsAt = '2026-12-20T13:00:00.123Z'
    const inputs = getIndiaDateTimeInputs(startsAt)

    expect(inputs).toEqual({ date: '2026-12-20', time: '18:30' })
    expect(getEventStartsAt(inputs.date, inputs.time, startsAt)).toBe(startsAt)
    expect(getEventStartsAt('2026-12-21', '19:15')).toBe('2026-12-21T13:45:00.000Z')
  })

  it('requires valid event details and a future date before publishing a draft', () => {
    const now = Date.parse('2026-11-27T12:00:00.000Z')
    const incompleteDraft = {
      title: ' ',
      venue: '',
      startsAt: '2026-11-26T13:00:00.000Z',
      rows: 0,
      seatsPerRow: 0,
      pricePaise: 0,
    }

    expect(validateEventForPublish(incompleteDraft, now)).toEqual({
      title: 'Enter a title',
      venue: 'Enter a venue',
      date: 'Use a future date and time',
      rows: 'Use 1 to 10 rows',
      perRow: 'Use 1 to 12 seats',
      price: 'Enter a valid price',
    })
    expect(validateEventForPublish({
      ...incompleteDraft,
      title: 'A show',
      venue: 'A venue',
      startsAt: '2026-12-20T13:00:00.000Z',
      rows: 5,
      seatsPerRow: 8,
      pricePaise: 20000,
    }, now)).toEqual({})
  })

  it('exposes only published events to customer routes and entry scanning', () => {
    expect(isCustomerVisibleEvent({ status: 'published' })).toBe(true)
    expect(isCustomerVisibleEvent({ status: 'draft' })).toBe(false)
    expect(isCustomerVisibleEvent({ status: 'cancelled' })).toBe(false)
    expect(isCustomerVisibleEvent(undefined)).toBe(false)
  })

  it('does not allow booking an event after it has started', () => {
    const now = Date.parse('2026-11-27T12:00:00.000Z')
    expect(isEventBookable({ status: 'published', startsAt: '2026-11-27T12:00:01.000Z' }, now)).toBe(true)
    expect(isEventBookable({ status: 'published', startsAt: '2026-11-27T12:00:00.000Z' }, now)).toBe(false)
    expect(isEventBookable({ status: 'published', startsAt: 'invalid' }, now)).toBe(false)
    expect(isEventBookable({ status: 'draft', startsAt: '2026-12-20T13:00:00.000Z' }, now)).toBe(false)
  })

  it('flags only still-valid tickets when a material show detail changes', () => {
    const event = {
      id: 'event-1',
      status: 'published',
      startsAt: '2026-12-20T13:00:00.000Z',
      venue: 'Old venue',
      city: 'Pune',
      language: 'Hindi',
    }
    const data = {
      events: [event],
      tickets: [
        { id: 'valid', eventId: event.id, status: 'valid' },
        { id: 'used', eventId: event.id, status: 'used' },
        { id: 'cancelled', eventId: event.id, status: 'cancelled' },
      ],
    }
    const updated = { ...event, city: 'Mumbai' }

    expect(hasMaterialShowChange(event, updated)).toBe(true)
    publishEvent(data, updated, Date.parse('2026-11-27T12:00:00.000Z'))

    expect(data.tickets[0].showChanged).toBe(true)
    expect(data.tickets[0].showChangedAt).toBe('2026-11-27T12:00:00.000Z')
    expect(data.tickets[1].showChanged).toBeUndefined()
    expect(data.tickets[2].showChanged).toBeUndefined()
  })

  it('rejects fractional row and seat counts', () => {
    const now = Date.parse('2026-11-27T12:00:00.000Z')
    const event = {
      title: 'A show',
      venue: 'A venue',
      startsAt: '2026-12-20T13:00:00.000Z',
      rows: '3.5',
      seatsPerRow: '8.5',
      pricePaise: 20000,
    }

    expect(validateEventForPublish(event, now)).toEqual({
      rows: 'Use 1 to 10 rows',
      perRow: 'Use 1 to 12 seats',
    })
  })
})
