import { describe, expect, it } from 'vitest'
import { getEventStartsAt, getIndiaDateTimeInputs, hasEventChanges, upsertEvent } from './eventEditor'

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
})
