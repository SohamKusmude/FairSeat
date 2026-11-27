export function code(prefix) {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return `${prefix}-${Array.from(bytes, (b) => b.toString(16).padStart(2, "0"))
    .join("")
    .slice(0, 16)
    .toUpperCase()}`;
}

export function dateLabel(iso) {
  const d = new Date(iso);
  const weekday = new Intl.DateTimeFormat("en-IN", {
    weekday: "short",
    timeZone: "Asia/Kolkata",
  }).format(d);
  const day = new Intl.DateTimeFormat("en-IN", {
    day: "numeric",
    timeZone: "Asia/Kolkata",
  }).format(d);
  const month = new Intl.DateTimeFormat("en-IN", {
    month: "short",
    timeZone: "Asia/Kolkata",
  }).format(d);
  let time = new Intl.DateTimeFormat("en-IN", {
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
    timeZone: "Asia/Kolkata",
  }).format(d);
  time = time.replace(/\s?am/i, " AM").replace(/\s?pm/i, " PM");
  return `${weekday}, ${day} ${month} · ${time}`;
}

export function eventMapUrl(existing, venue, city) {
  if (existing && existing.venue === venue && existing.city === city)
    return existing.mapUrl;
  if (!venue.trim()) return existing?.mapUrl || "";
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(`${venue.trim()} ${city}`)}`;
}
