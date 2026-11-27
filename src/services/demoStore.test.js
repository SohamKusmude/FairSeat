import { beforeEach, describe, expect, it } from 'vitest'
import { DEMO_STORAGE_KEY, loadDemoData, makeSeed, saveDemoData } from './demoStore'

beforeEach(() => {
  localStorage.clear()
  sessionStorage.clear()
})

describe('demo session persistence', () => {
  it('keeps an unchecked session through reloads in the same tab only', async () => {
    const data = { ...makeSeed(), session: { accountId: 'customer-1', keep: false } }

    await saveDemoData(data)

    expect(JSON.parse(localStorage.getItem(DEMO_STORAGE_KEY)).session).toBeNull()
    expect(JSON.parse(sessionStorage.getItem('fairseat.tab-session'))).toEqual(data.session)
    expect(loadDemoData().session).toEqual(data.session)
  })

  it('persists a checked session in demo storage for a later tab', async () => {
    const data = { ...makeSeed(), session: { accountId: 'customer-1', keep: true } }

    await saveDemoData(data)

    expect(JSON.parse(localStorage.getItem(DEMO_STORAGE_KEY)).session).toEqual(data.session)
    expect(sessionStorage.getItem('fairseat.tab-session')).toBeNull()
    expect(loadDemoData().session).toEqual(data.session)
  })

  it('clears tab-only sign-in when the user signs out', async () => {
    const signedIn = { ...makeSeed(), session: { accountId: 'customer-1', keep: false } }
    await saveDemoData(signedIn)

    await saveDemoData({ ...signedIn, session: null })

    expect(sessionStorage.getItem('fairseat.tab-session')).toBeNull()
    expect(loadDemoData().session).toBeNull()
  })
})
