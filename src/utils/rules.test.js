import { describe, expect, it } from 'vitest'
import { feePaise, finalPricePaise, formatPaise } from './money'
import { canCancel, cancelRefundPaise, resaleRefundPaise, holdExpiry, offerExpiry, canOffer, canChooseSeatCount, checkInOnce, canHoldSeat } from './rules'
import { makeSeed, DEMO_DATA_VERSION, DEMO_STORAGE_KEY } from '../services/demoStore'

describe('demo seed', () => {
  it('uses the current data version and the fixed Santoor date in IST', () => {
    const seed = makeSeed(new Date('2026-11-27T10:00:00.000Z'))
    const santoor = seed.events.find((event) => event.id === 'santoor-evening')
    expect(DEMO_STORAGE_KEY).toBe('fairseat.demo.v4')
    expect(seed.version).toBe(DEMO_DATA_VERSION)
    expect(santoor.startsAt).toBe('2026-12-20T13:00:00.000Z')
  })
})

describe('money helpers', () => {
  it('calculates exact ₹367.50 and ₹1,102.50', () => {
    expect(feePaise(35000)).toBe(1750)
    expect(finalPricePaise(35000)).toBe(36750)
    expect(formatPaise(36750)).toBe('₹367.50')
    expect(formatPaise(110250)).toBe('₹1,102.50')
  })
  it('calculates ₹1,470 for four seats', () => {
    expect(formatPaise(finalPricePaise(35000) * 4)).toBe('₹1,470')
  })
})

describe('refund and time rules', () => {
  it('refunds ₹100 then ₹180 resale total', () => {
    expect(cancelRefundPaise(20000)).toBe(10000)
    expect(resaleRefundPaise(20000)).toBe(18000)
  })
  it('allows cancellation exactly at six hours and rejects one minute later', () => {
    const now = new Date('2026-12-12T10:00:00.000Z')
    expect(canCancel(new Date('2026-12-12T16:00:00.000Z'), now)).toBe(true)
    expect(canCancel(new Date('2026-12-12T15:59:00.000Z'), now)).toBe(false)
  })
  it('returns 5-minute holds and 15-minute offers', () => {
    const held = new Date('2026-12-12T10:00:00.000Z')
    expect(holdExpiry(held).toISOString()).toBe('2026-12-12T10:05:00.000Z')
    expect(offerExpiry(held).toISOString()).toBe('2026-12-12T10:15:00.000Z')
  })
  it('offers only more than one hour before show', () => {
    const now = new Date('2026-12-12T10:00:00.000Z')
    expect(canOffer(new Date('2026-12-12T11:01:00.000Z'), now)).toBe(true)
    expect(canOffer(new Date('2026-12-12T11:00:00.000Z'), now)).toBe(false)
  })
})

describe('seat and entry rules', () => {
  it('refuses a seventh seat', () => {
    expect(canChooseSeatCount(6)).toBe(true)
    expect(canChooseSeatCount(7)).toBe(false)
  })
  it('refuses held and booked seats', () => {
    expect(canHoldSeat('available')).toBe(true)
    expect(canHoldSeat('held')).toBe(false)
    expect(canHoldSeat('booked')).toBe(false)
  })
  it('checks in a ticket only once', () => {
    const ticket = { status: 'valid' }
    expect(checkInOnce(ticket)).toBe(true)
    expect(checkInOnce(ticket)).toBe(false)
  })
})
