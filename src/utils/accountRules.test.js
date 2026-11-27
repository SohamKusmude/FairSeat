import { describe, expect, it } from 'vitest'
import { getAccountDeletionBlockers, nextFailedAttemptState } from './accountRules'

describe('account login rules', () => {
  it('resets the failed-attempt count when the one-minute lock expires', () => {
    expect(nextFailedAttemptState({ count: 5, until: 60_000 }, 60_000)).toEqual({
      count: 1,
      until: 0,
    })
  })

  it('starts the one-minute lock on the fifth consecutive failure', () => {
    expect(nextFailedAttemptState({ count: 4, until: 0 }, 1000)).toEqual({
      count: 5,
      until: 61_000,
    })
  })

  it('does not block deletion because another account has an unfinished refund', () => {
    const data = {
      accounts: [],
      events: [],
      tickets: [{ id: 'other-ticket', accountId: 'other', eventId: 'past', status: 'cancelled' }],
      refunds: {
        refund: { id: 'refund', ticketId: 'other-ticket', status: 'queued' },
      },
    }

    expect(getAccountDeletionBlockers(data, { id: 'customer', role: 'customer' }, 1000)).toEqual({
      upcomingTickets: false,
      upcomingEvents: false,
      unfinishedRefunds: false,
      canDelete: true,
    })
  })

  it('blocks deletion for this account’s unfinished refund', () => {
    const data = {
      events: [],
      tickets: [{ id: 'owned-ticket', accountId: 'customer', eventId: 'past', status: 'cancelled' }],
      refunds: {
        refund: { id: 'refund', ticketId: 'owned-ticket', status: 'queued' },
      },
    }

    expect(getAccountDeletionBlockers(data, { id: 'customer', role: 'customer' }, 1000)).toMatchObject({
      unfinishedRefunds: true,
      canDelete: false,
    })
  })
})
