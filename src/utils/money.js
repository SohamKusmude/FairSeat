export function feePaise(pricePaise) {
  return Math.round(pricePaise * 5 / 100)
}

export function finalPricePaise(pricePaise) {
  return pricePaise + feePaise(pricePaise)
}

export function formatPaise(paise) {
  const rupees = paise / 100
  return new Intl.NumberFormat('en-IN', {
    style: 'currency',
    currency: 'INR',
    minimumFractionDigits: rupees % 1 === 0 ? 0 : 2,
    maximumFractionDigits: 2,
  }).format(rupees)
}
