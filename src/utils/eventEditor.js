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
