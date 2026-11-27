export function canCancel(showStartsAt, now = new Date()) {
  return showStartsAt.getTime() - now.getTime() >= 6 * 60 * 60 * 1000
}

export function cancelRefundPaise(pricePaise) {
  return Math.round(pricePaise * 50 / 100)
}

export function resaleRefundPaise(pricePaise) {
  return cancelRefundPaise(pricePaise) + resaleBonusRefundPaise(pricePaise)
}

export function resaleBonusRefundPaise(pricePaise) {
  return Math.round(pricePaise * 40 / 100)
}

export function holdExpiry(heldAt) {
  return new Date(heldAt.getTime() + 5 * 60 * 1000)
}

export function offerExpiry(offeredAt) {
  return new Date(offeredAt.getTime() + 15 * 60 * 1000)
}

export function canOffer(showStartsAt, now = new Date()) {
  return showStartsAt.getTime() - now.getTime() > 60 * 60 * 1000
}

export function canChooseSeatCount(count) {
  return count <= 6
}

export function canHoldSeat(state) {
  return state === 'available'
}

export function checkInOnce(ticket, now = new Date()) {
  if (ticket.status !== 'valid') return false
  ticket.status = 'used'
  ticket.checkedInAt = now.toISOString()
  return true
}
