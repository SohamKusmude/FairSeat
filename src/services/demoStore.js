import bcrypt from 'bcryptjs'

export const DEMO_DATA_VERSION = 5
export const DEMO_STORAGE_KEY = `fairseat.demo.v${DEMO_DATA_VERSION}`
const TAB_SESSION_KEY = 'fairseat.tab-session'

function getTabSession() {
  try {
    const raw = sessionStorage.getItem(TAB_SESSION_KEY)
    if (!raw) return null
    const session = JSON.parse(raw)
    return typeof session?.accountId === 'string' && session.keep === false ? session : null
  } catch {
    return null
  }
}

function restoreSession(data) {
  const savedSession = data.session?.keep === true ? data.session : getTabSession()
  const accountExists = savedSession && data.accounts.some((account) => account.id === savedSession.accountId)
  return { ...data, session: accountExists ? savedSession : null }
}

function randomCode(prefix = 'FS') {
  const bytes = new Uint8Array(9)
  crypto.getRandomValues(bytes)
  return `${prefix}-${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('').slice(0, 10).toUpperCase()}`
}

function isoAt(date, hour, minute) {
  const copy = new Date(date)
  copy.setHours(hour, minute, 0, 0)
  return copy.toISOString()
}

function seatMap(overrides = {}) {
  const rows = {}
  for (const row of ['A', 'B', 'C', 'D', 'E']) {
    rows[row] = {}
    for (let number = 1; number <= 8; number += 1) {
      rows[row][number] = 'available'
    }
  }
  for (const [seat, status] of Object.entries(overrides)) {
    const match = /^([A-E])(\d)$/.exec(seat)
    if (match) rows[match[1]][match[2]] = status
  }
  return rows
}

export function makeSeed(now = new Date()) {
  const natak = new Date(now.getFullYear(), 11, 12, 19, 0)
  if (natak.getTime() <= now.getTime()) natak.setFullYear(natak.getFullYear() + 1)
  const music = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 3, 18, 30)
  const fullHouse = new Date(now.getFullYear(), now.getMonth(), now.getDate() + 20, 19, 0)
  const natakRows = seatMap({ B4: 'booked', C4: 'booked', C5: 'booked', A1: 'held', D2: 'held' })
  const santoorRows = seatMap({ B2: 'held', D5: 'held', E7: 'booked' })
  const audienceRows = seatMap({ A1: 'held', C6: 'held', C7: 'booked' })
  const musicRows = seatMap({ A1: 'booked', B1: 'booked', C1: 'held' })
  const fullRows = seatMap()
  for (const row of ['A', 'B', 'C', 'D', 'E']) {
    for (let number = 1; number <= 8; number += 1) fullRows[row][number] = 'booked'
  }

  const customerPassword = bcrypt.hashSync('Demo@1234', 10)
  const organiserPassword = bcrypt.hashSync('Org@12345', 10)
  return {
    version: DEMO_DATA_VERSION,
    accounts: [
      { id: 'customer-1', name: 'Soham Kusmude', email: 'demo@fairseat.test', phone: '9876543210', role: 'customer', passwordHash: customerPassword, reminders: true },
      { id: 'customer-2', name: 'Demo Two', email: 'demo2@fairseat.test', phone: '9876543211', role: 'customer', passwordHash: customerPassword, reminders: true },
      { id: 'organiser-1', name: 'Rang Mandir', email: 'organiser@fairseat.test', phone: '9876543212', role: 'organiser', passwordHash: organiserPassword, reminders: true },
    ],
    session: null,
    resetLinks: {},
    failedAttempts: {},
    cityChoice: 'All cities',
    venueChoice: 'All venues',
    events: [
      { id: 'natak-night', title: 'Natak Night', type: 'Theatre', city: 'Pune', venue: 'Rang Mandir', startsAt: natak.toISOString(), language: 'Marathi', ageLimit: 8, description: 'A moving evening of Marathi theatre.', rules: 'Late entry is allowed between scenes.', pricePaise: 20000, status: 'published', organiserId: 'organiser-1', rows: 5, seatsPerRow: 8, seats: natakRows, mapUrl: 'https://www.google.com/maps/search/?api=1&query=Rang+Mandir+Pune' },
      { id: 'santoor-evening', title: 'Santoor Evening', type: 'Music', city: 'Pune', venue: 'Balgandharva Hall', startsAt: '2026-12-20T13:00:00.000Z', language: 'Hindi', ageLimit: 10, description: 'An intimate evening of Indian classical music.', rules: 'Phones on silent.', pricePaise: 35000, status: 'published', organiserId: 'organiser-1', rows: 5, seatsPerRow: 8, seats: santoorRows, mapUrl: 'https://www.google.com/maps/search/?api=1&query=Balgandharva+Hall+Pune' },
      { id: 'the-last-audience', title: 'The Last Audience', type: 'Theatre', city: 'Pune', venue: 'Shaniwar Wada', startsAt: isoAt(new Date(now.getFullYear(), now.getMonth(), now.getDate() + 12, 20, 0), 20, 0), language: 'Marathi', ageLimit: 12, description: 'A night of drama at a historic landmark.', rules: 'No re-entry after the opening scene.', pricePaise: 18000, status: 'published', organiserId: 'organiser-1', rows: 5, seatsPerRow: 8, seats: audienceRows, mapUrl: 'https://www.google.com/maps/search/?api=1&query=Shaniwar+Wada+Pune' },
      { id: 'sample-music-night', title: 'Sample Music Night', type: 'Music', city: 'Mumbai', venue: 'Sample Hall', startsAt: isoAt(music, 18, 30), language: 'Hindi', ageLimit: 12, description: 'A sample music showcase in Mumbai.', rules: 'No photography during performances.', pricePaise: 25000, status: 'published', organiserId: 'organiser-1', rows: 5, seatsPerRow: 8, seats: musicRows, mapUrl: 'https://www.google.com/maps/search/?api=1&query=Sample+Hall+Mumbai' },
      { id: 'sample-full-house', title: 'Sample Full House', type: 'Theatre', city: 'Pune', venue: 'Sample Studio', startsAt: isoAt(fullHouse, 19, 0), language: 'Marathi', ageLimit: 10, description: 'A sold-out sample theatre performance.', rules: 'Please arrive 20 minutes early.', pricePaise: 20000, status: 'published', organiserId: 'organiser-1', rows: 5, seatsPerRow: 8, seats: fullRows, mapUrl: 'https://www.google.com/maps/search/?api=1&query=Sample+Studio+Pune' },
    ],
    tickets: [
      { id: 'ticket-natak-b4', code: randomCode('TKT'), accountId: 'customer-1', eventId: 'natak-night', seat: 'B4', pricePaise: 20000, feePaise: 1000, status: 'valid', bookingId: 'booking-natak' },
      { id: 'ticket-natak-c4', code: randomCode('TKT'), accountId: 'customer-1', eventId: 'natak-night', seat: 'C4', pricePaise: 20000, feePaise: 1000, status: 'valid', bookingId: 'booking-natak' },
      { id: 'ticket-natak-c5', code: randomCode('TKT'), accountId: 'customer-1', eventId: 'natak-night', seat: 'C5', pricePaise: 20000, feePaise: 1000, status: 'valid', bookingId: 'booking-natak' },
      { id: 'ticket-full-a1', code: randomCode('TKT'), accountId: 'customer-1', eventId: 'sample-full-house', seat: 'A1', pricePaise: 20000, feePaise: 1000, status: 'valid', bookingId: 'booking-full' },
      { id: 'ticket-past-1', code: randomCode('TKT'), accountId: 'customer-1', eventId: 'past-monsoon', seat: 'D3', pricePaise: 25000, feePaise: 1250, status: 'past', bookingId: 'booking-past' },
    ],
    pastEvent: { id: 'past-monsoon', title: 'Monsoon Stories', type: 'Theatre', city: 'Pune', venue: 'Kala Kendra', startsAt: '2026-10-18T13:00:00.000Z', language: 'Marathi', ageLimit: 10, description: 'A past community theatre evening.', pricePaise: 25000, status: 'published', organiserId: 'organiser-1', rows: 5, seatsPerRow: 8, seats: seatMap() },
    holds: {},
    bookings: {},
    waitlists: {},
    refunds: {},
    checkedIn: {},
  }
}

export function loadDemoData() {
  try {
    const raw = localStorage.getItem(DEMO_STORAGE_KEY)
    if (!raw) {
      const seed = makeSeed()
      localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(seed))
      return seed
    }
    const parsed = JSON.parse(raw)
    if (parsed.version !== DEMO_DATA_VERSION || !Array.isArray(parsed.accounts) || !Array.isArray(parsed.events)) throw new Error('Invalid demo data')
    return restoreSession(parsed)
  } catch {
    const seed = makeSeed()
    try { localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(seed)) } catch {}
    return seed
  }
}

export async function saveDemoData(data) {
  const session = data.session?.accountId
    ? { accountId: data.session.accountId, keep: Boolean(data.session.keep) }
    : null
  const previousTabSession = (() => {
    try { return sessionStorage.getItem(TAB_SESSION_KEY) } catch { return null }
  })()
  try {
    if (session?.keep) sessionStorage.removeItem(TAB_SESSION_KEY)
    else if (session) sessionStorage.setItem(TAB_SESSION_KEY, JSON.stringify(session))
    else sessionStorage.removeItem(TAB_SESSION_KEY)
  } catch {
    throw new Error('Sign-in session could not be saved')
  }
  try {
    const persistedData = { ...data, session: session?.keep ? session : null }
    localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(persistedData))
  } catch {
    try {
      if (previousTabSession === null) sessionStorage.removeItem(TAB_SESSION_KEY)
      else sessionStorage.setItem(TAB_SESSION_KEY, previousTabSession)
    } catch {}
    throw new Error('Demo data could not be saved')
  }
  window.dispatchEvent(new CustomEvent('fairseat-data', { detail: data }))
  return data
}

export function resetDemoData() {
  const seed = makeSeed()
  try { localStorage.setItem(DEMO_STORAGE_KEY, JSON.stringify(seed)) } catch {}
  try { sessionStorage.removeItem(TAB_SESSION_KEY) } catch {}
  window.dispatchEvent(new CustomEvent('fairseat-data', { detail: seed }))
  return seed
}
