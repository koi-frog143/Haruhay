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

const heading = (title) => waitFor(`[...document.querySelectorAll('h1')].some(element => !element.closest('[inert]') && element.getClientRects().length && element.textContent.includes(${JSON.stringify(title)}))`)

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
    window.collectionMonths = {}
    const identity = { id: 'test-' + role, role, email: 'test@example.test',
      full_name: role === 'OWNER' ? 'Test Owner' : 'Test Resident', contact: '', email_verified: true }
    const json = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })
    window.fetch = async (url, init) => {
      if (url === '/api/account') {
        window.accountRequests++
        if (window.holdSessionResponse) await new Promise(resolve => { window.releaseSessionResponse = resolve })
        return window.sessionResponse === 200 ? json(identity) : json({ message: 'Could not verify this session.' }, window.sessionResponse)
      }
      if (url === '/api/account/admissions') return json([{ id: 'stay', status: 'APPROVED', tenancy_status: 'ACTIVE', property_name: 'Test House', room_label: '101',
        tenancy_offer: { terms: { house_rules: 'Quiet hours begin at 10 PM. '.repeat(25), charges: [] } } }])
      if (url === '/api/resident/notifications/unread-count') return json({ unread: 0 })
      if (url === '/api/owner/payment-collections') return json({ outstanding: 0, period: '2026-12', months: window.collectionMonths })
      if (url === '/api/maintenance/tickets') return json(window.maintenanceTickets)
      if (url.startsWith('/api/maintenance/tickets/')) {
        const ticket = window.maintenanceTickets.find(item => url.endsWith('/' + item.id))
        if (ticket) return json({ ...ticket, activity: [], photos: [] })
      }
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

  await browser.check('Owner maintenance restores its filter and scroll through a record and browser history', async () => {
    await browser.viewport(1440, 600)
    await browser.evaluate(`window.maintenanceTickets = Array.from({ length: 20 }, (_, index) => ({
      ...window.maintenanceTickets[0], id: 'repair-' + index, ticket_number: 'MT-' + (index + 101),
      description: 'Faucet repair ' + index
    }))`)
    await browser.click('.maintenance-inline-actions button:last-child')
    const search = '.maintenance-live-toolbar input[type=search]'
    await browser.fill(search, 'faucet')
    const last = '.maintenance-list tbody tr:last-child a'
    await waitFor('document.querySelectorAll(".maintenance-list:not([inert] *) tbody tr").length === 20')
    await browser.evaluate(`document.querySelector(${JSON.stringify(last)}).scrollIntoView({ block: "center" })`)
    await browser.pause(180)
    const scrollTop = await browser.evaluate('scrollY')
    assert.ok(scrollTop > 0)
    assert.ok(Math.abs(await browser.evaluate('document.querySelector(".admin-sidebar").getBoundingClientRect().top')) <= 1)
    await browser.click(last)
    await waitFor('!!document.querySelector(".maintenance-back")')
    await waitFor('scrollY === 0')
    for (let time = 0; time < 2; time++) {
      await browser.evaluate('history.back()')
      await heading('Maintenance queue')
      await waitFor(`Math.abs(scrollY - ${scrollTop}) <= 1`)
      assert.equal(await browser.evaluate(`document.querySelector(${JSON.stringify(search)}).value`), 'faucet')
      await browser.evaluate('history.forward()')
      await waitFor('!!document.querySelector(".maintenance-back")')
    }
    await browser.viewport(1440)
  })

  await browser.check('Collection trend matches the overview layout and keeps the full year available', async () => {
    await browser.click('a[href="#/admin/dashboard"]')
    await waitFor('Boolean(document.querySelector(".admin-chart-empty:not([inert] *)"))')
    const emptyChart = await browser.evaluate(`(() => {
      const occupancy = document.getElementById('occupancy-heading').closest('section').getBoundingClientRect()
      const chart = document.querySelector('.admin-chart').getBoundingClientRect()
      return { gap: chart.top - occupancy.bottom, height: chart.height, aligned: Math.abs(chart.left - occupancy.left) <= 1 }
    })()`)
    assert.ok(emptyChart.aligned)
    assert.ok(emptyChart.gap > 0 && emptyChart.gap <= 20)
    assert.ok(emptyChart.height < 160)
    assert.equal(await browser.evaluate('!!document.querySelector(".admin-bars")'), false)
    await browser.screenshot('collection-trend-empty')

    await browser.evaluate('window.collectionMonths = { "2026-05": -700, "2026-09": 3500, "2026-10": -700, "2026-12": 1200 }')
    await browser.click('a[href="#/admin/billing"]')
    await heading('Billing overview')
    await browser.click('.admin-heading .payment-live-actions button')
    await waitFor('document.querySelectorAll(".admin-bar-column").length === 4')
    await browser.click('a[href="#/admin/dashboard"]')
    await heading('Property overview')
    await waitFor('document.querySelectorAll(".admin-bar-column").length === 4')
    await browser.evaluate('document.querySelector(".admin-toast button")?.click()')
    for (const width of [1440, 768, 390]) {
      await browser.viewport(width)
      assert.equal(await browser.evaluate('document.documentElement.scrollWidth > innerWidth'), false)
      const chart = await browser.evaluate(`(() => {
        const bars = document.querySelector('.admin-bars')
        const months = [...bars.querySelectorAll('.admin-bar-column > small')].map(month => month.getBoundingClientRect())
        const heights = [...bars.querySelectorAll('.admin-bar-value > span')].map(bar => bar.getBoundingClientRect().height)
        return { height: bars.offsetHeight, overlaps: months.some((month, i) => i && month.left < months[i-1].right), heights }
      })()`)
      assert.ok(chart.height <= 164)
      assert.equal(chart.overlaps, false)
      assert.ok(chart.heights[0] > chart.heights[3] && chart.heights[3] > chart.heights[1])
      await browser.evaluate('document.querySelector(".admin-chart").scrollIntoView({ block: "center" })')
      await browser.screenshot('collection-trend-' + width)
    }
    await browser.evaluate('document.querySelector(".admin-chart-values summary").focus()')
    assert.equal(await browser.evaluate('document.activeElement.matches(".admin-chart-values summary")'), true)
    const space = { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 }
    await browser.send('Input.dispatchKeyEvent', { ...space, type: 'keyDown', text: ' ' })
    await browser.send('Input.dispatchKeyEvent', { ...space, type: 'keyUp' })
    await waitFor('document.querySelector(".admin-chart-values").open')
    assert.equal(await browser.evaluate('document.querySelectorAll(".admin-chart-values dd").length'), 12)
    assert.equal(await browser.evaluate('document.querySelectorAll(".admin-chart-values dd")[4].textContent'), '-₱700.00')
    assert.equal(await browser.evaluate('document.documentElement.scrollWidth > innerWidth'), false)
    await browser.viewport(1440)
  })

  await browser.check('Expired sessions clear the workspace and return to sign-in', async () => {
    await browser.evaluate('window.workspaceClockOffset += 31000; window.sessionResponse = 401')
    await browser.click('a[href="#/admin/applications"]')
    await heading('Sign in to Haruhay')
    assert.equal(await browser.evaluate('location.hash'), '#/login')
    assert.equal(await browser.evaluate('Boolean(document.querySelector(".admin-shell"))'), false)
  })

  await browser.viewport(390)
  await browser.send('Page.navigate', { url: browser.origin + '/?resident#/resident/dashboard' })
  await heading('Welcome home, Test')
  await browser.check('The approved Visitors highlight has no stripe and the destination visibly moves into place', async () => {
    await browser.viewport(1440)
    await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] })
    const motion = await browser.evaluate(`new Promise((resolve, reject) => {
      const timer = setTimeout(() => reject(Error('Visitors entrance did not start')), 7000)
      function observe(event) {
        if (event.animationName !== 'web-content-enter' || !event.target.matches('.visitor-live')) return
        clearTimeout(timer)
        document.removeEventListener('animationstart', observe)
        const element = event.target
        const offset = new DOMMatrixReadOnly(getComputedStyle(element).transform).m42
        const animation = element.getAnimations().find(item => item.animationName === 'web-content-enter')
        animation.finished.then(() => resolve({ offset, settled: getComputedStyle(element).transform }))
      }
      document.addEventListener('animationstart', observe)
      document.querySelector('.resident-nav a[href="#/resident/logbook"]').click()
    })`)
    assert.ok(motion.offset > 0)
    assert.equal(motion.settled, 'none')
    const selected = await browser.evaluate(`(() => {
      const link = document.querySelector('.resident-nav a[aria-current=page]')
      const style = getComputedStyle(link)
      const icon = link.querySelector('img')
      return { label: link.textContent.trim(), fill: style.backgroundColor, border: style.borderInlineStartWidth,
        width: link.offsetWidth, height: link.offsetHeight, path: new URL(icon.src).pathname, loaded: icon.naturalWidth > 0 }
    })()`)
    assert.deepEqual(selected, {
      label: 'Visitors', fill: 'rgb(230, 241, 248)', border: '0px', width: 192, height: 44,
      path: '/assets/warm-editorial/logbook.svg', loaded: true,
    })
    await browser.screenshot('1440-visitors-selected')
    await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    await browser.click('.resident-nav a[href="#/resident/dashboard"]')
    await heading('Welcome home, Test')
    assert.equal(await browser.evaluate('getComputedStyle(document.querySelector(".editorial-resident-welcome")).animationName'), 'none')
    await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'no-preference' }] })
  })
  await browser.check('The resident header omits global search and keeps notifications, support and services accessible', async () => {
    for (const width of [1440, 768, 390]) {
      await browser.viewport(width)
      assert.equal(await browser.evaluate(`Boolean(document.querySelector('.resident-topbar :is([role=search], [type=search], [aria-label="Search Haruhay"])'))`), false)
      await browser.click('.resident-inbox-launch')
      await waitFor('document.querySelector("dialog[open] h2")?.textContent === "Notifications"')
      await browser.escape()
      await waitFor('document.activeElement.matches(".resident-inbox-launch")')
    }
    await browser.evaluate('[...document.querySelectorAll("button")].find(button => button.textContent === "All services").click()')
    await waitFor(`Boolean(document.querySelector('dialog[open] a[href="#/resident/payments"]'))`)
    await browser.escape()
    await browser.click('.resident-menu-button')
    await browser.click('.resident-support-link')
    await waitFor('document.querySelector("dialog[open] h2")?.textContent === "My support requests"')
    await browser.escape()
  })
  await browser.check('Resident navigation stays visible at desktop and returns focus when dismissed at narrow widths', async () => {
    for (const [width, height] of [[1920, 700], [1440, 600], [1152, 420]]) {
      await browser.viewport(width, height)
      await browser.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)')
      await waitFor('scrollY > 0')
      await browser.evaluate('document.querySelector(".resident-support-link").focus()')
      await browser.tab()
      assert.equal(await browser.evaluate('document.activeElement.classList.contains("resident-signout")'), true)
      await waitFor('document.querySelector(".resident-signout").getBoundingClientRect().bottom <= innerHeight + 1')
      const visible = await browser.evaluate(`(() => {
        const rail = document.querySelector('.resident-sidebar')
        const bottom = rail.querySelector('.resident-signout')
        const bounds = rail.getBoundingClientRect()
        return { top: bounds.top, bottom: bounds.bottom, signout: bottom.getBoundingClientRect().bottom,
          support: !!rail.querySelector('.resident-support-link').getClientRects().length, viewport: innerHeight }
      })()`)
      assert.ok(Math.abs(visible.top) <= 1)
      assert.ok(Math.abs(visible.bottom - visible.viewport) <= 1)
      assert.ok(visible.signout <= visible.viewport + 1)
      assert.ok(visible.support)
    }
    for (const width of [768, 390, 320]) {
      await browser.viewport(width, 600)
      await browser.evaluate('window.scrollTo(0, 0)')
      const menu = 'button[aria-label="Open resident navigation"]'
      if (width === 390) {
        const movement = await browser.evaluate(`new Promise((resolve, reject) => {
          const panel = document.querySelector('.resident-sidebar')
          const timer = setTimeout(() => reject(Error('Menu did not move')), 5000)
          panel.addEventListener('transitionstart', event => {
            if (event.target !== panel || event.propertyName !== 'transform') return
            clearTimeout(timer)
            resolve(new DOMMatrixReadOnly(getComputedStyle(panel).transform).m42)
          })
          document.querySelector(${JSON.stringify(menu)}).click()
        })`)
        assert.ok(movement < 0)
        await browser.evaluate('Promise.all(document.querySelector(".resident-sidebar").getAnimations().map(animation => animation.finished)).then(() => true)')
        await browser.screenshot('390-resident-menu')
      } else {
        await browser.click(menu)
      }
      await waitFor('document.activeElement.closest(".resident-sidebar") !== null')
      await browser.tab(true)
      assert.match(await browser.evaluate('document.activeElement.textContent'), /Sign out/)
      await browser.escape()
      await waitFor(`document.activeElement === document.querySelector(${JSON.stringify(menu)})`)
      assert.equal(await browser.evaluate('document.documentElement.scrollWidth > innerWidth'), false)
    }
    await browser.viewport(390)
  })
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
