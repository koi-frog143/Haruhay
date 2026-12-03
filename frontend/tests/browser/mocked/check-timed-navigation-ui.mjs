import assert from 'node:assert/strict'
import { browserChecks } from '../browser-check-client.mjs'

const browser = await browserChecks('timed-navigation')
const measurements = []
const skeleton = '[data-navigation-skeleton]'
const testScript = `
  const mode = new URLSearchParams(location.search).get('role')
  const property = { id: 'house', name: 'Test House' }
  const room = { id: 'room', property_id: 'house', property_name: 'Test House', label: 'Test Room',
    published: true, accepting_applications: true, capacity: 1, available: 1, room_type: 'PRIVATE',
    pricing_basis: 'PER_ROOM', monthly_rent: 2500, applicant_monthly_quote: 2500, security_deposit: 1000,
    advance_months: 1, terms_version: 1, description: 'A quiet room.', inclusions: 'Desk', house_rules: 'Sign in guests', charges: [] }
  const realFetch = window.fetch.bind(window)
  window.navigationTimings = []
  window.delayRequest = ''
  window.releaseRequest = null
  const starts = new Map()
  new MutationObserver(() => {
    const pending = new Set(document.querySelectorAll('[data-navigation-skeleton]'))
    for (const [node, start] of starts) if (!pending.has(node)) {
      window.navigationTimings.push(performance.now() - start)
      starts.delete(node)
    }
    for (const node of pending) if (!starts.has(node)) starts.set(node, performance.now())
  }).observe(document, { subtree: true, childList: true })
  const json = (data, status = 200) => new Response(JSON.stringify(data), {
    status, headers: { 'Content-Type': 'application/json' }
  })
  window.fetch = async (resource, init) => {
    if (typeof resource !== 'string' || !resource.startsWith('/api/')) return realFetch(resource, init)
    const path = resource.split('?')[0]
    if (path === window.delayRequest) {
      const status = await new Promise(resolve => { window.releaseRequest = resolve })
      if (status !== 200) return json({ message: 'Connection interrupted. Try again.' }, status)
    }
    if (path === '/api/account') {
      if (mode === 'owner') return json({ id: 'owner', role: 'OWNER', full_name: 'Test Owner', email: 'owner@example.test', email_verified: true })
      return json({ message: 'Sign in required.' }, 401)
    }
    if (path === '/api/owner/properties' || path === '/api/public/properties') return json([property])
    if (path === '/api/public/rooms') return json([room])
    if (path === '/api/public/rooms/room') return json(room)
    if (path === '/api/owner/payment-collections') return json({ outstanding: 0, period: '2026-12', months: {} })
    if (path === '/api/resident/notifications/unread-count') return json({ unread: 0 })
    return json([])
  }
  window.EventSource = class extends EventTarget { close() {} }
`

const has = selector => 'Boolean(document.querySelector(' + JSON.stringify(selector) + '))'
const visibleText = value => 'document.body.innerText.includes(' + JSON.stringify(value) + ')'
async function wait(expression) {
  for (let count = 0; count < 240; count++) {
    if (await browser.evaluate(expression)) return
    await browser.pause(50)
  }
  throw Error(expression + '\n' + (await browser.evaluate('document.body.innerText')).slice(-1000))
}
async function open(route, width, role = '') {
  await browser.viewport(width)
  await browser.send('Page.navigate', { url: browser.origin + '/?role=' + role + '&width=' + width + '#' + route })
  await wait(has('h1'))
}
const navigate = path => browser.evaluate('location.hash = ' + JSON.stringify(path))
const headerPosition = () => browser.evaluate(`(() => {
  const {x, y, width, height} = document.querySelector('.public-header img').getBoundingClientRect()
  const top = document.querySelector('.public-header').offsetHeight
  return [x, y, width, height, top]
})()`)

async function verifyElapsed(label, outcome, { min = 1500, max } = {}) {
  await wait('!'+has(skeleton) + ' && ' + visibleText(outcome))
  const duration = await browser.evaluate('window.navigationTimings.at(-1)')
  assert.ok(duration >= min, label + ' revealed too early: ' + duration)
  if (max) assert.ok(duration < max, label + ' waited too long: ' + duration)
  measurements.push({ label, durationMs: Math.round(duration) })
  assert.equal(await browser.evaluate('document.documentElement.scrollWidth > innerWidth'), false)
}

async function transition({ label, action, variant, outcome, shot, header, timing }) {
  await action()
  await wait(has(skeleton + ' [data-variant="' + variant + '"]'))
  assert.equal(await browser.evaluate(has(skeleton + ' [aria-busy=true] [aria-hidden=true]')), true)
  assert.equal(await browser.evaluate(has('.navigation-content-pending[inert]')), true)
  if (header) assert.deepEqual(await headerPosition(), header)
  if (shot) await browser.screenshot(shot)
  await verifyElapsed(label, outcome, timing)
}

const readyTiming = { min: 500, max: 1200 }

try {
  await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: testScript })
  for (const width of [1440, 768, 390]) {
    await browser.check('Public routes keep the header steady and show timed skeletons at ' + width + 'px', async () => {
      await open('/', width)
      const header = await headerPosition()
      await transition({ label: 'Sign in ' + width, action: () => browser.click('.public-header a[href="#/login"]'),
        variant: 'sign-in', outcome: 'Sign in to Haruhay', header, shot: width === 1440 ? 'desktop-sign-in-transition' : '' })
      await transition({ label: 'Room list ' + width, action: () => browser.click('.signup-entry a'),
        variant: 'list', outcome: 'Rooms you can apply for', header })
      await transition({ label: 'Room details ' + width, action: () => browser.click('.public-room-listing-actions a'),
        variant: 'detail', outcome: 'Rent and move-in costs', header })
      await transition({ label: 'Sign up ' + width, action: () => browser.click('.public-room-cost a.admin-primary'),
        variant: 'sign-up', outcome: 'Your selected room', header, shot: width === 390 ? 'narrow-sign-up-transition' : '' })
      await transition({ label: 'Back ' + width, action: () => browser.evaluate('history.back()'), variant: 'detail', outcome: 'Rent and move-in costs', header })
      await transition({ label: 'Forward ' + width, action: () => browser.evaluate('history.forward()'), variant: 'sign-up', outcome: 'Your selected room', header })
      await transition({ label: 'Landing ' + width, action: () => navigate('/'), variant: 'landing', outcome: 'Feel at home.', header, timing: { min: 500 } })
    })
  }
  await browser.check('A request still pending after the minimum keeps the skeleton visible, then renders the error', async () => {
    await open('/login', 1440)
    await browser.evaluate('window.delayRequest = "/api/public/properties"')
    await navigate('/register?browse=1')
    await wait(has(skeleton) + ' && Boolean(window.releaseRequest)')
    await browser.pause(1800)
    assert.equal(await browser.evaluate(has(skeleton)), true)
    await browser.evaluate('window.releaseRequest(503)')
    await verifyElapsed('Slow failed room-list request', 'Try again')
    assert.ok(measurements.at(-1).durationMs >= 1800)
  })
  await browser.check('A ready destination uses the short transition even after leaving an unfinished request', async () => {
    await open('/', 768)
    await browser.evaluate('window.delayRequest = "/api/public/properties"')
    await navigate('/register?browse=1')
    await wait(has(skeleton + ' [data-variant="list"]') + ' && Boolean(window.releaseRequest)')
    await transition({ label: 'Latest rapid destination', action: () => navigate('/forgot-password'),
      variant: 'sign-in', outcome: 'Forgot your password?', timing: readyTiming })
    await browser.evaluate('window.releaseRequest(200)')
    assert.equal(await browser.evaluate(has(skeleton + ' [data-variant="list"]')), false)
    assert.equal(await browser.evaluate(visibleText('Rooms you can apply for')), false)
  })
  await browser.check('Holding Station tabs remain usable with the keyboard and honor reduced motion', async () => {
    await open('/admin/holding-station', 1440, 'owner')
    await wait(has('.hs-tabs button[aria-current="page"]'))
    await browser.send('Page.bringToFront')
    await browser.send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: 'reduce' }] })
    await browser.evaluate('document.querySelector(".hs-tabs button:first-child").focus()')
    await browser.tab()
    assert.equal(await browser.evaluate('document.activeElement.textContent'), 'Walk-in inquiries')
    const space = { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 }
    await browser.send('Input.dispatchKeyEvent', { ...space, type: 'keyDown', text: ' ' })
    await browser.send('Input.dispatchKeyEvent', { ...space, type: 'keyUp' })
    await wait(has(skeleton + ' [data-variant="detail"]'))
    assert.equal(await browser.evaluate('document.activeElement.textContent'), 'Walk-in inquiries')
    assert.equal(await browser.evaluate('document.activeElement.getAttribute("aria-current")'), 'page')
    assert.equal(await browser.evaluate('getComputedStyle(document.querySelector("[data-navigation-skeleton] .skeleton-line")).animationName'), 'none')
    await browser.screenshot('desktop-holding-tab-transition')
    await verifyElapsed('Cached walk-in tab', 'Walk-in inquiry', readyTiming)
    await transition({ label: 'Cached holding records tab', action: () => browser.click('.hs-tabs button:first-child'),
      variant: 'list', outcome: 'Find a package', timing: readyTiming })
    await browser.fill('.hs-toolbar input', 'unknown')
    assert.equal(await browser.evaluate(has(skeleton)), false)
    await browser.send('Emulation.setEmulatedMedia', { features: [] })
  })
  await browser.finish({ measurements })
} finally {
  await browser.close()
}
