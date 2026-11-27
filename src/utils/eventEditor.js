const INDIA_TIME_ZONE = 'Asia/Kolkata'

export function getIndiaDateTimeInputs(isoDate) {
  const parts = new Intl.DateTimeFormat('en-CA', {
    timeZone: INDIA_TIME_ZONE,
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(new Date(isoDate))
  const values = Object.fromEntries(parts.map(({ type, value }) => [type, value]))
  return {
    date: `${values.year}-${values.month}-${values.day}`,
    time: `${values.hour}:${values.minute}`,
  }
}

export function getEventStartsAt(date, time, existingStartsAt) {
  if (existingStartsAt) {
    const existing = getIndiaDateTimeInputs(existingStartsAt)
    if (existing.date === date && existing.time === time) return existingStartsAt
  }
  return new Date(`${date}T${time}:00+05:30`).toISOString()
}

export function hasEventChanges(existing, updated) {
  if (!existing) return true
  const fields = [
    'title',
    'description',
    'type',
    'city',
    'venue',
    'startsAt',
    'language',
    'ageLimit',
    'rules',
    'rows',
    'seatsPerRow',
    'pricePaise',
    'status',
    'organiserId',
    'mapUrl',
  ]
  return fields.some((field) => existing[field] !== updated[field])
    || JSON.stringify(existing.seats) !== JSON.stringify(updated.seats)
}

export function upsertEvent(events, event) {
  const index = events.findIndex((item) => item.id === event.id)
  if (index === -1) return [...events, event]
  return events.map((item, itemIndex) => itemIndex === index ? event : item)
}

export function hasMaterialShowChange(existing, updated) {
  return ['startsAt', 'venue', 'city', 'language'].some((field) => existing[field] !== updated[field])
}

export function publishEvent(data, event, now = Date.now()) {
  const existing = data.events.find((item) => item.id === event.id)
  if (existing && hasMaterialShowChange(existing, event)) {
    const changedAt = new Date(now).toISOString()
    for (const ticket of data.tickets) {
      if (ticket.eventId === event.id && ticket.status === 'valid') {
        ticket.showChanged = true
        ticket.showChangedAt = changedAt
      }
    }
  }
  data.events = upsertEvent(data.events, event)
  return data
}

export function validateEventForPublish(event, now = Date.now()) {
  const errors = {}
  if (!event.title?.trim()) errors.title = 'Enter a title'
  if (!event.venue?.trim()) errors.venue = 'Enter a venue'

  const startsAt = event.startsAt ? new Date(event.startsAt).getTime() : Number.NaN
  if (!Number.isFinite(startsAt) || startsAt <= now) errors.date = 'Use a future date and time'
  if (!Number.isInteger(Number(event.rows)) || Number(event.rows) < 1 || Number(event.rows) > 10) {
    errors.rows = 'Use 1 to 10 rows'
  }
  if (!Number.isInteger(Number(event.seatsPerRow)) || Number(event.seatsPerRow) < 1 || Number(event.seatsPerRow) > 12) {
    errors.perRow = 'Use 1 to 12 seats'
  }
  if (!Number.isFinite(Number(event.pricePaise)) || Number(event.pricePaise) < 100) {
    errors.price = 'Enter a valid price'
  }
  return errors
}

export function isCustomerVisibleEvent(event) {
  return event?.status === 'published'
}

export function isEventBookable(event, now = Date.now()) {
  const startsAt = event ? new Date(event.startsAt).getTime() : Number.NaN
  return isCustomerVisibleEvent(event) && Number.isFinite(startsAt) && startsAt > now
}
