function assertLayoutDimension(value, maximum, name) {
  if (!Number.isInteger(value) || value < 1 || value > maximum) {
    throw new RangeError(`${name} must be a whole number between 1 and ${maximum}`)
  }
}

export function createSeatLayout(rows, seatsPerRow, existingSeats = {}) {
  assertLayoutDimension(rows, 10, 'Rows')
  assertLayoutDimension(seatsPerRow, 12, 'Seats per row')

  const seats = {}
  for (let rowIndex = 0; rowIndex < rows; rowIndex += 1) {
    const row = String.fromCharCode(65 + rowIndex)
    seats[row] = {}
    for (let number = 1; number <= seatsPerRow; number += 1) {
      seats[row][number] = existingSeats[row]?.[number] ?? 'available'
    }
  }
  return seats
}

export function getSeatRows(seats) {
  return Object.entries(seats ?? {})
    .sort(([left], [right]) => left.localeCompare(right, undefined, { numeric: true }))
    .map(([row, states]) => ({
      row,
      seats: Object.entries(states ?? {})
        .map(([number, status]) => ({ number: Number(number), status }))
        .filter(({ number }) => Number.isSafeInteger(number) && number > 0)
        .sort((left, right) => left.number - right.number),
    }))
}

export function sortSeatLabels(labels) {
  const parse = (label) => {
    const match = /^([A-Za-z]+)(\d+)$/.exec(String(label))
    return match ? { row: match[1], number: Number(match[2]) } : null
  }

  return [...labels].sort((left, right) => {
    const leftSeat = parse(left)
    const rightSeat = parse(right)
    if (!leftSeat || !rightSeat) {
      return String(left).localeCompare(String(right), undefined, { numeric: true })
    }
    return leftSeat.row.localeCompare(rightSeat.row) || leftSeat.number - rightSeat.number
  })
}

export function isEventSoldOut(event) {
  const statuses = Object.values(event?.seats ?? {}).flatMap((row) => Object.values(row ?? {}))
  return !statuses.includes('available')
}
