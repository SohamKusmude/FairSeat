import { describe, expect, it } from 'vitest'
import { createSeatLayout, getSeatRows, isEventSoldOut, sortSeatLabels } from './seatMap'

describe('seat map helpers', () => {
  it('builds a 3x8 layout and preserves its display order', () => {
    const seats = createSeatLayout(3, 8)
    const rows = getSeatRows(seats)

    expect(rows).toHaveLength(3)
    expect(rows.map((row) => row.seats)).toHaveLength(3)
    expect(rows.every((row) => row.seats.length === 8)).toBe(true)
    expect(rows[0].seats.map((seat) => seat.number)).toEqual([1, 2, 3, 4, 5, 6, 7, 8])
  })

  it('builds an 8x12 layout with all 96 seats', () => {
    const rows = getSeatRows(createSeatLayout(8, 12))

    expect(rows).toHaveLength(8)
    expect(rows.reduce((total, row) => total + row.seats.length, 0)).toBe(96)
    expect(rows[7].row).toBe('H')
    expect(rows[7].seats[11].number).toBe(12)
  })

  it('orders seat labels by row and numeric seat number', () => {
    expect(sortSeatLabels(['B1', 'A10', 'A2'])).toEqual(['A2', 'A10', 'B1'])
    expect(getSeatRows({ A: { 10: 'available', 2: 'available' } })[0].seats.map((seat) => seat.number))
      .toEqual([2, 10])
  })

  it('requires whole-number seat layout dimensions', () => {
    expect(() => createSeatLayout(3.5, 8)).toThrow(RangeError)
    expect(() => createSeatLayout(3, 8.5)).toThrow(RangeError)
  })

  it('considers the event sold out when no seats are available', () => {
    expect(isEventSoldOut({ seats: { A: { 1: 'held', 2: 'offered' } } })).toBe(true)
    expect(isEventSoldOut({ seats: { A: { 1: 'available', 2: 'held' } } })).toBe(false)
  })
})
