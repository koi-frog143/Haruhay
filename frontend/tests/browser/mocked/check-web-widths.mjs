import assert from 'node:assert/strict'
import { browserChecks } from '../browser-check-client.mjs'

const browser = await browserChecks('web-width-polish')
const before = process.env.UI_WIDTH_BASELINE === '1'
const phase = before ? 'before' : 'after'
let navigation = 0

async function wait(expression) {
  for (let attempt = 0; attempt < 75; attempt++) {
    if (await browser.evaluate(expression)) return
    await browser.pause(100)
  }
  throw new Error('Timed out waiting for ' + expression)
}

async function open(role, route, heading) {
  await browser.send('Page.navigate', { url: browser.origin + '/?role=' + role + '&view=' + ++navigation + '#' + route })
  await wait(`[...document.querySelectorAll('h1')].some(node => node.textContent.toLowerCase().includes(${JSON.stringify(heading.toLowerCase())}))`)
  await browser.evaluate('document.fonts.ready.then(() => true)')
}

const profileLayout = `(() => {
  const bounds = selector => document.querySelector(selector).getBoundingClientRect().toJSON()
  return {
    content: bounds('.profile-grid'), account: bounds('.profile-account'),
    preferences: bounds('.profile-preferences'), agreement: bounds('.profile-content > .room-agreement'),
    summary: bounds('.profile-content details > summary'), room: bounds('.editorial-room-description'),
    costs: bounds('.editorial-room-costs'), overflow: document.documentElement.scrollWidth > innerWidth
  }
})()`

try {
  await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    const realFetch = window.fetch.bind(window)
    const role = new URLSearchParams(location.search).get('role')
    const owner = role === 'OWNER'
    const pending = role === 'PENDING'
    const today = '2026-05-08T07:00:00Z'
    const property = { id: 'house', name: 'Amihan House and Gardens' }
    const account = {
      id: 'layout-' + role, role: owner || role === 'GUARD' || role === 'TECHNICIAN' ? role : 'APPLICANT',
      email: 'maya.reyes.resident.communications.and.agreements@example.test',
      full_name: 'Maya Gabriela Reyes de los Santos', contact: '09175550100', email_verified: true,
    }
    const terms = {
      id: 'room', property_id: property.id, property_name: property.name, label: 'Room 2B',
      room_type: 'PRIVATE', capacity: 1, terms_version: 1, available: 1, published: true,
      accepting_applications: true, pricing_basis: 'PER_ROOM', monthly_rent: 2500,
      applicant_monthly_quote: null, security_deposit: 1000, advance_months: 2,
      description: 'Furnished private room with a garden-facing window and a reading desk.',
      inclusions: 'Private bath, desk, storage and access to the common kitchen.',
      house_rules: 'Quiet hours begin at 10 PM. Keep shared doors and corridors clear.\\nAsk the front desk about overnight visitors before inviting them.',
      charges: [{ name: 'Electricity', basis: 'USAGE_BASED', amount: null, notes: 'Individually metered. Ask the front desk for the current rate.' }],
    }
    const offer = { id: 'offer', room_id: terms.id, room_version: 1, version: 1, terms, accepted_at: today }
    const admission = {
      ...account, id: 'application', property_id: property.id, property_name: property.name, room_id: terms.id,
      room_label: terms.label, status: pending || owner ? 'PENDING_APPROVAL' : 'APPROVED',
      submitted_at: today, tenancy_id: 'stay', tenancy_status: pending || owner ? null : 'ACTIVE',
      tenancy_started_at: today, tenancy_offer: offer, offers: [offer],
    }
    const announcements = [
      { id: 'top', propertyName: property.name, category: 'GENERAL', title: 'A note from the front desk',
        summary: 'The front desk is open daily and can help with pickups and guest passes.', publishedAt: today },
      { id: 'recent', propertyName: property.name, category: 'MAINTENANCE', title: 'Water line inspection on Saturday',
        summary: 'The contractor will inspect the common kitchen and ground-floor water lines. The front desk can answer questions.', publishedAt: today },
    ]
    window.fetch = async (url, options) => {
      const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
      if (url === '/api/account') return json(account)
      if (url === '/api/account/admissions' || url === '/api/owner/admissions') return json([admission])
      if (url === '/api/owner/properties' || url === '/api/logbook/properties') return json([{ ...property, can_review: true }])
      if (url === '/api/owner/rooms') return json([{ ...terms, active: 1, held: 0 }])
      if (url === '/api/owner/payment-collections') return json({ outstanding: 0, period: '2026-05', months: {} })
      if (url === '/api/resident/agreements') {
        if (window.emptyAgreement) await new Promise(resolve => { window.releaseAgreement = resolve })
        return json(window.emptyAgreement ? [] : [offer])
      }
      if (url === '/api/resident/notifications/preferences') return json({ announcements: true, maintenance: true, payments: true })
      if (url === '/api/resident/notifications/unread-count') return json({ unread: 0 })
      if (url === '/api/resident/announcements') return json(announcements)
      if (String(url).startsWith('/api/')) return json([])
      return realFetch(url, options)
    }
  ` })

  const measurements = {}
  for (const width of [1920, 1440, 768, 390, 320]) {
    await browser.viewport(width, width > 1000 ? 850 : 770)
    await open('RESIDENT', '/resident/profile', 'My profile')
    await wait('!!document.querySelector(".profile-content details > summary")')
    const summary = '.profile-content details > summary'
    assert.equal(await browser.evaluate('document.querySelector(".profile-content details").open'), false)
    if (width >= 1440) await browser.screenshot(phase + '-' + width + '-profile')
    await browser.click(summary)
    await wait('document.querySelector(".profile-content details").open')
    await browser.evaluate(`document.querySelector(${JSON.stringify(summary)}).scrollIntoView({ block: "start" })`)
    await browser.screenshot(phase + '-' + width + '-agreement')
    measurements[width] = await browser.evaluate(profileLayout)
    if (!before) {
      assert.ok(await browser.evaluate('document.activeElement === document.querySelector(".profile-content details > summary")'))
      const layout = measurements[width]
      assert.equal(layout.overflow, false, 'Profile must reflow at ' + width)
      assert.ok(Math.abs(layout.agreement.width - layout.content.width) <= 1)
      assert.ok(layout.room.top >= layout.summary.bottom + 10)
      if (width >= 1440) {
        assert.ok(layout.account.right < layout.preferences.left)
        assert.ok(Math.abs(layout.account.top - layout.preferences.top) <= 1)
        assert.ok(Math.abs(layout.agreement.right - layout.preferences.right) <= 1)
        assert.ok(layout.room.right < layout.costs.left)
      } else {
        assert.ok(layout.preferences.top > layout.account.bottom)
        if (width <= 390) assert.ok(layout.costs.top > layout.room.bottom)
      }
      await browser.contains('Quiet hours begin at 10 PM.')
      await browser.contains('Known move-in subtotal')
      await browser.contains('₱6,000')
      if (width === 390) {
        const key = { key: ' ', code: 'Space', windowsVirtualKeyCode: 32, nativeVirtualKeyCode: 32 }
        await browser.send('Input.dispatchKeyEvent', { ...key, type: 'keyDown', text: ' ', unmodifiedText: ' ' })
        await browser.send('Input.dispatchKeyEvent', { ...key, type: 'keyUp' })
        await wait('!document.querySelector(".profile-content details").open')
      }
    }
  }

  await browser.viewport(1440, 620)
  await open('RESIDENT', '/resident/profile', 'My profile')
  if (!before) {
    await browser.check('Profile actions preserve focus and empty agreement records are distinct', async () => {
      for (const [button, label] of [
        ['.profile-account .admin-primary', 'Edit my profile'],
        ['.profile-account .admin-secondary', 'Change sign-in email'],
        ['.profile-preferences button', 'Notification preferences'],
      ]) {
        await browser.click(button)
        await wait('!!document.querySelector("dialog[open]")')
        await browser.contains(label)
        await browser.escape()
        await wait('!document.querySelector("dialog[open]")')
        assert.ok(await browser.evaluate(`document.activeElement === document.querySelector(${JSON.stringify(button)})`))
      }
      await browser.evaluate('window.emptyAgreement = true')
      await browser.route('/resident/dashboard')
      await browser.route('/resident/profile')
      await wait('typeof window.releaseAgreement === "function"')
      await browser.contains('Loading your room agreement')
      assert.equal(await browser.evaluate('document.body.innerText.includes("No digital room terms")'), false)
      await browser.evaluate('window.releaseAgreement()')
      await wait('document.body.innerText.includes("No digital room terms")')
      await browser.evaluate('window.scrollTo(0, document.documentElement.scrollHeight)')
      assert.ok(Math.abs(await browser.evaluate('document.querySelector(".resident-sidebar").getBoundingClientRect().top')) <= 1)
    })
  }

  await open('RESIDENT', '/resident/community', 'Community announcements')
  await wait('!!document.querySelector(".community-card-grid .live-community-card")')
  await browser.evaluate('document.querySelector(".community-recent").scrollIntoView({ block: "center" })')
  await browser.screenshot(phase + '-1440-community')
  measurements.community = await browser.evaluate(`(() => {
    const grid = document.querySelector('.community-card-grid')
    return { grid: grid.offsetWidth, notice: grid.firstElementChild.offsetWidth }
  })()`)

  await browser.viewport(1920, 850)
  await open('PENDING', '/account/status', 'Waiting for owner approval')
  await browser.screenshot(phase + '-1920-application-status')
  measurements.applicant = await browser.evaluate(`(() => {
    const page = document.querySelector('.application-page').getBoundingClientRect()
    const main = document.querySelector('.applicant-main').getBoundingClientRect()
    return { left: page.left - main.left, right: main.right - page.right, width: page.width }
  })()`)

  if (!before) {
    await browser.check('A single recent community notice uses its available row', async () => {
      assert.ok(Math.abs(measurements.community.grid - measurements.community.notice) <= 1)
      await open('RESIDENT', '/resident/community', 'Community announcements')
      await wait('!!document.querySelector(".community-section-heading button")')
      await browser.click('.community-section-heading button')
      await wait('!!document.querySelector("dialog[open]")')
      await browser.contains('Water line inspection on Saturday')
      await browser.escape()
    })
    await browser.check('Owner room review keeps agreement details readable inside the dialog', async () => {
      await browser.viewport(1440)
      await open('OWNER', '/admin/applications', 'Resident applications')
      await wait('!!document.querySelector(".onboarding-row-actions .admin-primary")')
      await browser.click('.onboarding-row-actions .admin-primary')
      await browser.click('dialog .room-agreement summary')
      await browser.contains('Known move-in subtotal')
      assert.equal(await browser.evaluate('getComputedStyle(document.querySelector("dialog .room-terms")).gridTemplateColumns.includes(" ")'), false)
      await browser.screenshot('after-1440-owner-room-review')
    })
  }

  if (!before) {
    await browser.check('The applicant status is centered and the other workspaces reflow at narrow browser widths', async () => {
      assert.ok(Math.abs(measurements.applicant.left - measurements.applicant.right) <= 1)
      for (const width of [1440, 390]) {
        await browser.viewport(width)
        for (const [role, route, heading] of [
          ['RESIDENT', '/resident/dashboard', 'Welcome home'],
          ['RESIDENT', '/resident/payments', 'Payments & billing'],
          ['RESIDENT', '/resident/maintenance', 'Maintenance tickets'],
          ['RESIDENT', '/resident/logbook/access-history', 'Access history'],
          ['RESIDENT', '/resident/holding-station', 'Holding Station'],
          ['PENDING', '/account/status', 'Waiting for owner approval'],
          ['OWNER', '/admin/payments/approvals', 'Payment approvals'],
          ['GUARD', '/guard/logbook', 'Visitor logbook'],
          ['TECHNICIAN', '/technician/jobs', 'Assigned jobs'],
        ]) {
          await open(role, route, heading)
          assert.equal(await browser.evaluate('document.documentElement.scrollWidth > innerWidth + 1'), false, route + ' at ' + width)
        }
      }
    })
  }
  await browser.finish({ phase, measurements })
} finally {
  await browser.close()
}
