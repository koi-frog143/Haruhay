import assert from 'node:assert/strict'
import { browserChecks } from '../browser-check-client.mjs'

const browser = await browserChecks('workspace-loading')
let navigation = 0
async function wait(expression) {
  for (let attempt = 0; attempt < 120; attempt++) {
    if (await browser.evaluate(expression)) return
    await browser.pause(75)
  }
  throw Error(expression + '\n' + (await browser.evaluate('document.body.innerText')).slice(-1200))
}

await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: String.raw`
  const query = new URLSearchParams(location.search)
  const active = { id: 'stay', status: 'APPROVED', tenancy_id: 'current', tenancy_status: 'ACTIVE',
    property_name: 'Test House', room_label: 'Room 1' }
  const ended = { ...active, id: 'past', tenancy_id: 'previous', tenancy_status: 'ENDED', tenancy_end_kind: 'MOVE_OUT',
    tenancy_ended_at: '2026-12-03T18:00:00Z' }
  window.admissions = query.has('pending') ? [ended, { id: 'new-request', status: 'PENDING_APPROVAL', property_name: 'Another house' }]
    : query.has('another') ? [ended, active] : [active]
  window.endStay = (signal = true) => {
    window.admissions = [ended]
    if (signal) window.dispatchEvent(new Event('focus'))
  }
  window.blocked = new Set(query.getAll('hold'))
  window.releaseResponses = []
  window.release = (path, status = 200) => {
    window.blocked.delete(path)
    for (const release of window.releaseResponses.splice(0)) if (!release(path, status)) window.releaseResponses.push(release)
  }
  const payload = path => {
    if (path === '/api/account') return { id: 'resident', role: 'APPLICANT', email: 'test@example.test', full_name: 'Test Resident', email_verified: true }
    if (path === '/api/account/admissions') return window.admissions
    if (path === '/api/resident/notifications/unread-count') return { unread: 0 }
    if (path === '/api/public/properties') return [{ id: 'house', name: 'Test House' }]
    return []
  }
  window.fetch = async input => {
    const path = String(input).split('?')[0]
    let status = 200
    if (window.blocked.has(path)) status = await new Promise(resolve =>
      window.releaseResponses.push((released, code) => { if (released !== path) return false; resolve(code); return true }))
    return new Response(JSON.stringify(status === 200 ? payload(path) : { message: 'Temporary connection failure.' }),
      { status, headers: { 'Content-Type': 'application/json' } })
  }
  window.EventSource = class extends EventTarget { close() {} }
` })

async function open(route, width, hold = '', status = '') {
  await browser.viewport(width)
  const search = new URLSearchParams({ run: String(++navigation) })
  if (hold) search.set('hold', hold)
  if (status) search.set(status, '1')
  await browser.send('Page.navigate', { url: browser.origin + '/?' + search + '#' + route })
}
const release = (path, status) => browser.evaluate('window.release(' + JSON.stringify(path) + ',' + (status ?? 200) + ')')
const noOverflow = async () => assert.equal(await browser.evaluate('document.documentElement.scrollWidth > document.documentElement.clientWidth'), false)

try {
  await browser.check('Slow dashboard, room list, and details use accessible skeletons at desktop and narrow widths', async () => {
    for (const width of [1440, 768, 390]) {
      await open('/resident/dashboard', width, '/api/resident/bills')
      await wait('!!document.querySelector(".resident-sidebar") && !!document.querySelector(".loading-skeleton[data-variant=dashboard][aria-busy=true]")')
      assert.equal(await browser.evaluate('!!document.querySelector(".skeleton-layout[aria-hidden=true]")'), true)
      await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
      assert.equal(await browser.evaluate('getComputedStyle(document.querySelector(".skeleton-line")).animationName'), 'none')
      await browser.send('Emulation.setEmulatedMedia', { features: [] })
      await browser.pause(160)
      await noOverflow()
      await browser.screenshot(width + '-dashboard-skeleton')
      await release('/api/resident/bills')
      await wait('!!document.querySelector(".editorial-next-task") && !document.querySelector(".loading-skeleton")')

      await open('/register?browse=1', width, '/api/public/properties')
      await wait('!!document.querySelector(".public-header") && !!document.querySelector(".loading-skeleton[data-variant=list]")')
      await browser.pause(160)
      await noOverflow()
      await browser.screenshot(width + '-listing-skeleton')
      await release('/api/public/properties')
      await wait('document.body.innerText.includes("no published rooms") && !document.querySelector(".loading-skeleton")')

      await open('/resident/maintenance/ticket', width, '/api/maintenance/tickets/ticket')
      await wait('!!document.querySelector(".resident-topbar .workspace-brand") && !!document.querySelector(".loading-skeleton[data-variant=detail]")')
      await browser.pause(160)
      await noOverflow()
      await browser.screenshot(width + '-detail-skeleton')
      await release('/api/maintenance/tickets/ticket', 503)
      await wait('document.body.innerText.includes("Temporary connection failure.") && !document.querySelector(".loading-skeleton")')
      assert.equal(await browser.evaluate('!![...document.querySelectorAll("button")].find(button => button.textContent === "Retry")'), true)
    }
  })

  await browser.check('Cached navigation, keyboard focus, fast loads, and refresh keep the workspace usable', async () => {
    await open('/resident/payments', 1440)
    await wait('!!document.querySelector(".billing-overview") && !document.querySelector(".loading-skeleton")')
    await browser.evaluate('window.blocked.add("/api/resident/bills")')
    await browser.click('.billing-heading-actions button')
    await wait('document.querySelector(".billing-overview").getAttribute("aria-busy") === "true"')
    assert.equal(await browser.evaluate('!!document.querySelector(".loading-skeleton")'), false)
    await release('/api/resident/bills')
    await wait('document.querySelector(".billing-overview").getAttribute("aria-busy") === "false"')
    await browser.route('/resident/payments/history')
    await wait('!!document.querySelector("[data-navigation-skeleton]") && !!document.querySelector(".resident-sidebar")')
    await wait('!!document.querySelector(".payment-history-toolbar") && !document.querySelector("[data-navigation-skeleton]")')
    assert.equal(await browser.evaluate('!!document.querySelector(".loading-skeleton")'), false)
    await browser.click('.payment-filters button.active')
    await browser.tab()
    assert.equal(await browser.evaluate('!!document.activeElement.closest(".payment-filters")'), true)
  })

  await browser.check('Application and active-stay routes take precedence over an ended stay', async () => {
    await open('/resident/payments', 390, '', 'pending')
    await wait('location.hash === "#/account/status" && !!document.querySelector(".application-columns")')
    assert.equal(await browser.evaluate('!!document.querySelector(".resident-nav")'), false)
    await open('/account/tenancy-ended', 390, '', 'another')
    await wait('location.hash === "#/resident/dashboard" && !!document.querySelector(".editorial-next-task")')
  })
  await browser.check('Focus rechecks access and a late billing refresh cannot restore the ended stay', async () => {
    await open('/resident/payments', 390)
    await wait('!!document.querySelector(".billing-overview")')
    await browser.evaluate('window.blocked.add("/api/resident/bills")')
    await browser.click('.billing-heading-actions button')
    await wait('document.querySelector(".billing-overview").getAttribute("aria-busy") === "true"')
    await browser.evaluate('window.endStay()')
    await wait('location.hash === "#/account/tenancy-ended" && !!document.querySelector(".tenancy-ended-card")')
    await release('/api/resident/bills')
    await browser.route('/resident/payments/history')
    await wait('location.hash === "#/account/tenancy-ended"')
    assert.equal(await browser.evaluate('!!document.querySelector(".resident-nav,.payment-history-toolbar")'), false)
    await browser.contains('December 4, 2026')
  })
  await browser.check('Cached billing stays hidden when a move-out event was missed', async () => {
    await open('/resident/payments', 1440)
    await wait('!!document.querySelector(".billing-overview")')
    await browser.evaluate('window.endStay(false); window.blocked.add("/api/account/admissions")')
    await browser.route('/resident/payments/history')
    await wait('window.releaseResponses.length > 0 && !!document.querySelector(".workspace-initial-loading")')
    assert.equal(await browser.evaluate('!!document.querySelector(".billing-overview,.payment-history-toolbar")'), false)
    await release('/api/account/admissions')
    await wait('location.hash === "#/account/tenancy-ended" && !!document.querySelector(".tenancy-ended-card")')
    await browser.contains('Tenancy terminated')
  })
  await browser.check('A denied resident request rechecks access even without a focus or live event', async () => {
    await open('/resident/payments', 390)
    await wait('!!document.querySelector(".billing-overview")')
    await browser.evaluate('window.endStay(false); window.blocked.add("/api/resident/bills")')
    await browser.click('.billing-heading-actions button')
    await wait('window.releaseResponses.length > 0')
    await release('/api/resident/bills', 403)
    await wait('location.hash === "#/account/tenancy-ended" && !!document.querySelector(".tenancy-ended-card")')
    assert.equal(await browser.evaluate('!!document.querySelector(".billing-overview,.resident-nav")'), false)
  })
  await browser.finish()
} finally {
  await browser.close()
}
