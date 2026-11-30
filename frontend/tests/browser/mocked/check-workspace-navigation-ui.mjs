import assert from 'node:assert/strict'
import { browserChecks } from '../browser-check-client.mjs'

const browser = await browserChecks('workspace-navigation')

async function waitFor(expression) {
  for (let attempt = 0; attempt < 80; attempt++) {
    if (await browser.evaluate(expression)) return
    await browser.pause(100)
  }
  throw new Error('Timed out waiting for ' + expression)
}

const heading = (title) => waitFor(`[...document.querySelectorAll('h1')].some(element => element.textContent.includes(${JSON.stringify(title)}))`)

try {
  await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    const realNow = Date.now
    const realFetch = window.fetch.bind(window)
    const role = location.search === '?resident' ? 'APPLICANT' : 'OWNER'
    window.workspaceClockOffset = 0
    Date.now = () => realNow() + window.workspaceClockOffset
    window.accountRequests = 0
    window.sessionResponse = 200
    window.holdSessionResponse = false
    window.maintenanceTickets = []
    const identity = { id: 'test-' + role, role, email: 'test@example.test',
      full_name: role === 'OWNER' ? 'Test Owner' : 'Test Resident', contact: '', email_verified: true }
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    window.fetch = async (url, init) => {
      if (url === '/api/account') {
        window.accountRequests++
        if (window.holdSessionResponse) await new Promise(resolve => { window.releaseSessionResponse = resolve })
        return window.sessionResponse === 200 ? json(identity) : json({ message: 'Could not verify this session.' }, window.sessionResponse)
      }
      if (url === '/api/account/admissions') return json([{ id: 'stay', status: 'APPROVED', tenancy_status: 'ACTIVE', property_name: 'Test House', room_label: '101' }])
      if (url === '/api/resident/notifications/unread-count') return json({ unread: 0 })
      if (url === '/api/owner/payment-collections') return json({ outstanding: 0, period: '2026-11', months: {} })
      if (url === '/api/maintenance/tickets') return json(window.maintenanceTickets)
      if (typeof url === 'string' && url.startsWith('/api/')) return json([])
      return realFetch(url, init)
    }
    window.workspaceLoadingFrames = 0
    window.observeWorkspaceNavigation = () => {
      const observer = new MutationObserver(() => {
        if (document.querySelector('.onboarding-loading')) window.workspaceLoadingFrames++
      })
      observer.observe(document.body, { childList: true, subtree: true })
    }
  ` })

  await browser.viewport(1440)
  await browser.navigate('/admin/dashboard')
  await heading('Property overview')

  await browser.check('Owner tabs reuse the verified workspace and stay visible through Back and Forward', async () => {
    await browser.evaluate('window.observeWorkspaceNavigation()')
    const requests = await browser.evaluate('window.accountRequests')
    assert.equal(requests, 1, 'Initial session loads are shared')
    await browser.click('a[href="#/admin/applications"]')
    await heading('Resident applications')
    await browser.click('a[href="#/admin/property"]')
    await heading('Property & rooms')
    await browser.evaluate('history.back()')
    await heading('Resident applications')
    await browser.evaluate('history.forward()')
    await heading('Property & rooms')
    assert.equal(await browser.evaluate('window.accountRequests'), requests)
    assert.equal(await browser.evaluate('window.workspaceLoadingFrames'), 0)
  })

  await browser.check('Stale sessions refresh in the background and failed refreshes offer a retry', async () => {
    await browser.evaluate('window.workspaceClockOffset += 31000; window.holdSessionResponse = true')
    await browser.click('a[href="#/admin/settings"]')
    await heading('Settings & permissions')
    await waitFor('Boolean(window.releaseSessionResponse)')
    assert.equal(await browser.evaluate('window.workspaceLoadingFrames'), 0)
    await browser.evaluate('window.sessionResponse = 503; window.holdSessionResponse = false; window.releaseSessionResponse()')
    await waitFor('document.body.innerText.includes("Retry refresh")')
    await heading('Settings & permissions')
    await browser.evaluate('window.sessionResponse = 200')
    await browser.click('[data-tone="warning"] button')
    await waitFor('!document.body.innerText.includes("Retry refresh")')
    assert.equal(await browser.evaluate('window.workspaceLoadingFrames'), 0)
  })

  await browser.check('Maintenance uses an empty panel and keeps populated table captions visually hidden', async () => {
    await browser.click('a[href="#/admin/maintenance"]')
    await heading('Maintenance queue')
    await waitFor('document.querySelector(".admin-table-empty")?.textContent === "No requests need assignment."')
    assert.equal(await browser.evaluate('!!document.querySelector(".maintenance-list table")'), false)

    await browser.evaluate(`window.maintenanceTickets = [{
      id: 'repair', ticket_number: 'MT-101', property_id: 'house', property_name: 'Test House',
      room_label: '101', category_label: 'Plumbing', description: 'Loose faucet', location: 'Room 101',
      priority: 'ROUTINE', status: 'SUBMITTED', needs_assignment: true, submitted_at: new Date().toISOString()
    }]`)
    await browser.click('.maintenance-inline-actions button:last-child')
    await waitFor('Boolean(document.querySelector(".maintenance-list tbody a"))')
    for (const width of [1440, 390]) {
      await browser.viewport(width)
      assert.deepEqual(await browser.evaluate(`(() => {
        const caption = document.querySelector('.maintenance-list caption')
        return { text: caption.textContent, clip: getComputedStyle(caption).clipPath }
      })()`), { text: 'Issue, Ticket, Location, Status', clip: 'inset(50%)' })
      assert.equal(await browser.evaluate('document.documentElement.scrollWidth > innerWidth'), false)
    }
    await browser.fill('.maintenance-live-toolbar input[type=search]', 'unmatched repair')
    await waitFor('Boolean(document.querySelector(".admin-table-empty"))')
    assert.equal(await browser.evaluate('!!document.querySelector(".maintenance-list table")'), false)
    await browser.viewport(1440)
  })

  await browser.check('Expired sessions clear the workspace and return to sign-in', async () => {
    await browser.evaluate('window.workspaceClockOffset += 31000; window.sessionResponse = 401')
    await browser.click('a[href="#/admin/dashboard"]')
    await heading('Sign in to Haruhay')
    assert.equal(await browser.evaluate('location.hash'), '#/login')
    assert.equal(await browser.evaluate('Boolean(document.querySelector(".admin-shell"))'), false)
  })

  await browser.viewport(390)
  await browser.send('Page.navigate', { url: browser.origin + '/?resident#/resident/dashboard' })
  await heading('Welcome home, Test')
  await browser.check('Resident navigation at phone width reuses the session across billing and profile', async () => {
    await browser.evaluate('window.observeWorkspaceNavigation()')
    const requests = await browser.evaluate('window.accountRequests')
    await browser.click('button[aria-label="Open resident navigation"]')
    await browser.click('.resident-nav a[href="#/resident/payments"]')
    await heading('Payments & billing')
    await browser.click('button[aria-label="Open resident navigation"]')
    await browser.click('.resident-nav a[href="#/resident/profile"]')
    await heading('My profile')
    assert.equal(await browser.evaluate('window.accountRequests'), requests)
    assert.equal(await browser.evaluate('window.workspaceLoadingFrames'), 0)
    assert.equal(await browser.evaluate('document.documentElement.scrollWidth > innerWidth'), false)
  })

  await browser.finish()
} finally {
  await browser.close()
}
