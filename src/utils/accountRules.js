import { getTicketGroups } from './ticketViews'

export function nextFailedAttemptState(failedAttempt, now = Date.now()) {
  const isExpiredLock = failedAttempt?.until > 0 && failedAttempt.until <= now
  const previousCount = isExpiredLock ? 0 : failedAttempt?.count || 0
  const count = previousCount + 1
  return {
    count,
    until: count >= 5 ? now + 60_000 : 0,
  }
}

export function getAccountDeletionBlockers(data, account, now = Date.now()) {
  if (!account) {
    return {
      upcomingTickets: false,
      upcomingEvents: false,
      unfinishedRefunds: false,
      canDelete: false,
    }
  }

  const ownedTickets = data.tickets.filter((ticket) => ticket.accountId === account.id)
  const upcomingTickets = getTicketGroups(ownedTickets, data.events, data.pastEvent, now).upcoming.length > 0
  const ownedTicketIds = new Set(ownedTickets.map((ticket) => ticket.id))
  const unfinishedRefunds = Object.values(data.refunds ?? {}).some((refund) =>
    refund.status !== 'done' && ownedTicketIds.has(refund.ticketId),
  )
  const upcomingEvents = account.role === 'organiser' && data.events.some((event) =>
    event.organiserId === account.id
    && event.status !== 'cancelled'
    && new Date(event.startsAt).getTime() > now,
  )

  return {
    upcomingTickets,
    upcomingEvents,
    unfinishedRefunds,
    canDelete: !upcomingTickets && !upcomingEvents && !unfinishedRefunds,
  }
}
