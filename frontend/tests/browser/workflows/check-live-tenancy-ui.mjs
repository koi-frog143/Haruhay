// Run against a disposable dev server with local-file email delivery and a test-only owner.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { browserChecks } from '../browser-check-client.mjs'

const owner = process.env.UI_OWNER_EMAIL || 'owner@onboarding.test'
const ownerPassword = process.env.DEV_OWNER_PASSWORD
assert.ok(ownerPassword, 'Set the disposable owner password.')
const stamp = Date.now()
const resident = 'resident-tenancy-' + stamp + '@example.test'
const newEmail = 'resident-updated-' + stamp + '@example.test'
const password = 'Browser-resident-password42'
const mailDir = path.resolve(process.env.UI_MAIL_DIR || '../haruhay-backend/target/tenancy-browser-mail')
const b = await browserChecks('live-tenancy')

async function wait(expression, browser = b, attempts = 120) {
  for (let attempt = 0; attempt < attempts; attempt++) {
    if (await browser.evaluate(expression)) return
    await browser.pause(100)
  }
  throw new Error('Timed out: ' + expression + '\n' + await browser.evaluate('document.body.innerText'))
}
const text = value => wait('document.body.innerText.includes(' + JSON.stringify(value) + ')')
async function button(label, scope = 'body') {
  const element = `[...document.querySelectorAll(${JSON.stringify(scope + ' button')})].find(e=>e.textContent.trim()===${JSON.stringify(label)}&&!e.disabled)`
  await wait('Boolean(' + element + ')')
  await b.evaluate(`(()=>{const button=${element};button.focus();button.click()})()`)
}
async function response(endpoint, body, browser = b) {
  return browser.evaluate(`(async()=>{
    const body=${JSON.stringify(body)}, headers={}
    if(body!==undefined){
      const csrf=await(await fetch('/api/auth/csrf')).json()
      headers[csrf.headerName]=csrf.token
      headers['Content-Type']='application/json'
    }
    const response=await fetch('/api'+${JSON.stringify(endpoint)},{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body)})
    return {status:response.status,data:response.status===204?null:await response.json()}
  })()`)
}
async function api(endpoint, body) {
  const result = await response(endpoint, body)
  assert.ok(result.status >= 200 && result.status < 300, endpoint + ': ' + JSON.stringify(result.data))
  return result.data
}
async function login(email, secret, browser = b) {
  await browser.navigate('/login')
  assert.equal((await response('/auth/logout', {}, browser)).status, 204)
  await browser.reload()
  await wait('Boolean(document.querySelector("input[name=email]:enabled"))', browser)
  await browser.fill('input[name=email]', email)
  await browser.fill('input[name=password]', secret)
  await browser.submit('form[aria-label="Sign in to your account"]')
  await wait('!location.hash.endsWith("/login") && Boolean(document.querySelector(".admin-heading,.resident-page-heading,.tenancy-ended-card"))', browser)
}

async function privateResidentBrowser() {
  const debug = process.env.UI_DEBUG || 'http://127.0.0.1:9227'
  const { webSocketDebuggerUrl } = await (await fetch(debug + '/json/version')).json()
  const socket = new WebSocket(webSocketDebuggerUrl)
  await new Promise((resolve, reject) => { socket.onopen = resolve; socket.onerror = reject })
  let id = 0
  function command(method, params = {}) {
    const commandId = ++id
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => { socket.removeEventListener('message', receive); reject(Error(method + ' timed out')) }, 10000)
      function receive(event) {
        const result = JSON.parse(event.data)
        if (result.id !== commandId) return
        clearTimeout(timer)
        socket.removeEventListener('message', receive)
        if (result.error) reject(Error(result.error.message))
        else resolve(result.result)
      }
      socket.addEventListener('message', receive)
      socket.send(JSON.stringify({ id: commandId, method, params }))
    })
  }
  const { browserContextId } = await command('Target.createBrowserContext')
  try {
    const { targetId } = await command('Target.createTarget', { url: 'about:blank', browserContextId })
    const targets = await (await fetch(debug + '/json/list')).json()
    const browser = await browserChecks('live-tenancy/resident', targets.find(target => target.id === targetId))
    return { browser, close: async () => {
      await browser.close()
      try { await command('Target.disposeBrowserContext', { browserContextId }) } finally { socket.close() }
    } }
  } catch (error) {
    try { await command('Target.disposeBrowserContext', { browserContextId }) } finally { socket.close() }
    throw error
  }
}
async function fit() {
  assert.equal(await b.evaluate('document.documentElement.scrollWidth>innerWidth+1'), false)
  assert.equal(await b.evaluate('!document.querySelector("dialog[open]") || document.querySelector("dialog[open]").scrollWidth<=document.querySelector("dialog[open]").clientWidth+2'), true)
}
async function room(propertyId, label, monthlyRent) {
  const { id } = await api('/owner/rooms', { propertyId, label, capacity: 1 })
  const details = await api('/owner/rooms/' + id + '/details', {
    version: 1, label, capacity: 1, roomType: 'PRIVATE', description: 'Tenancy test room',
    published: true, acceptingApplications: true, pricingBasis: 'PER_PERSON', monthlyRent,
    securityDeposit: monthlyRent, advanceMonths: 1, inclusions: 'Wi-Fi and desk', houseRules: 'Quiet after 10 pm', charges: [],
  })
  return details
}
async function mailRoute(id, suffix) {
  const mail = await readFile(path.join(mailDir, id + suffix), 'utf8')
  const match = mail.match(/#(\/account\/verify(?:-email-change)?\?token=[A-Za-z0-9_-]+)/)
  assert.ok(match, 'Expected a local verification link.')
  return match[1]
}

try {
  await b.viewport(1440)
  await login(owner, ownerPassword)
  const property = await api('/owner/properties', { name: 'Tenancy House ' + stamp })
  const oldRoom = await room(property.id, 'Garden room', 2500)
  const newRoom = await room(property.id, 'Upper room', 3200)
  await api('/auth/logout', {})
  const application = await api('/public/accounts/signup', {
    email: resident, fullName: 'Tenancy Browser Resident', contact: '09171234567', password,
    propertyId: property.id, roomId: oldRoom.id, roomVersion: oldRoom.terms_version, acceptedTerms: true,
  })
  await login(resident, password)
  const account = await api('/account')
  await b.navigate(await mailRoute(account.id, '.txt'))
  await button('Verify my email')
  await text('Email verified')
  await login(owner, ownerPassword)
  const app = application.applicationId
  await api('/owner/admissions/' + app + '/approve', { roomId: oldRoom.id, reason: 'Browser fixture' })
  const details = '/admin/residents/' + app
  const period = '2026-08'
  const bill = await api('/owner/bills', { applicationId: app, period, dueDate: period + '-10' })

  await b.check('Owner proposes an available room using the live resident record', async () => {
    await b.navigate(details)
    await text('Tenancy management')
    await fit()
    await b.screenshot('1440-owner-resident')
    await button('Propose room transfer')
    await wait('Boolean(document.querySelector("dialog select"))')
    await b.fill('dialog select', newRoom.id)
    await b.click('dialog details summary')
    await text('Your monthly rent')
    await button('Send transfer proposal', 'dialog')
    await text('Waiting for the resident to accept')
    assert.equal((await api('/public/rooms/' + newRoom.id)).available, 1)
  })

  await b.check('Resident reviews and accepts the transfer on a narrow screen', async () => {
    await login(resident,password)
    await b.viewport(390)
    await b.navigate('/resident/profile')
    await text('My profile')
    await button('Review transfer terms')
    await wait('document.activeElement?.matches("dialog h2")')
    await fit()
    await b.screenshot('390-transfer-terms')
    await b.tab(true)
    assert.equal(await b.evaluate('Boolean(document.activeElement.closest("dialog"))'), true)
    await b.click('dialog input[type=checkbox]')
    await button('Accept transfer terms', 'dialog')
    await text('You accepted these terms')
    await b.escape()
    await text('Waiting for owner')
    assert.equal(await b.evaluate('Boolean(document.activeElement.closest(".tenancy-panel"))'), true)
  })

  await b.check('Profile updates persist and sign-in email switches only after verification', async () => {
    await button('Edit profile')
    await b.fill('dialog input[name=fullName]', 'Updated Browser Resident')
    await b.fill('dialog input[name=mobile]', '09991234567')
    await button('Save profile','dialog')
    await text('Your profile was saved.')
    await b.send('Page.reload')
    await text('Updated Browser Resident')
    await text('09991234567')
    await button('Change sign-in email')
    await b.fill('dialog input[name=email]', newEmail)
    await b.fill('dialog input[name=password]', password)
    await fit()
    await b.screenshot('390-email-change')
    await button('Send confirmation link','dialog')
    await text('No email was sent')
    assert.equal((await api('/account')).email,resident)
    await b.navigate(await mailRoute(account.id, '.email-change.txt'))
    await button('Confirm my new email')
    await text('Your email address is updated')
    assert.equal((await response('/account')).status,401)
    await login(newEmail,password)
    assert.equal((await api('/account')).id,account.id)
  })

  await b.check('Completing the transfer refreshes the directory and preserves posted terms', async () => {
    await b.viewport(1440)
    await login(owner,ownerPassword)
    await b.navigate(details)
    await text('Updated Browser Resident')
    await button('Review & complete transfer')
    await button('Confirm room transfer','dialog')
    await text('Room transfer completed')
    await text('Transfer history (1)')
    const row = (await api('/owner/admissions')).find(row => row.id === app)
    assert.equal(row.room_id,newRoom.id)
    assert.equal(row.tenancy_offer.terms.applicant_monthly_rent,3200)
    assert.equal((await api('/owner/bills')).find(row => row.id === bill.id).room_label,oldRoom.label)
  })

  await b.check('Move-out revokes an open resident session and preserves owner billing', async () => {
    const { browser: residentPage, close } = await privateResidentBrowser()
    try {
      await login(newEmail, password, residentPage)
      await residentPage.navigate('/resident/payments')
      await wait('document.body.innerText.includes("Posted bills")', residentPage)
      assert.equal((await response('/resident/bills', undefined, residentPage)).data[0].id, bill.id)

      const report = await response('/resident/payments', {
        billId: bill.id, requestKey: crypto.randomUUID(), amount: 500, method: 'GCASH',
        paymentDate: new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Manila' }).format(new Date()),
        reference: 'Moveout-' + stamp,
      }, residentPage)
      assert.equal(report.status, 200)
      const receipt = '/resident/payments/receipt/' + report.data.id
      await api('/owner/payments/' + report.data.id + '/approve', { verified: true, expectedBalance: bill.balance })
      await residentPage.navigate(receipt)
      await wait('document.body.innerText.includes("Payment acknowledgment") && document.body.innerText.includes("Moveout-")', residentPage)
      await residentPage.route('/resident/payments')
      await wait('!!document.querySelector(".billing-overview")', residentPage)

      await b.viewport(390)
      await button('End tenancy')
      await text('Outstanding bills')
      await text('Guests still inside')
      await fit()
      await b.screenshot('390-move-out')
      await b.fill('dialog textarea[name=reason]','Move-out confirmed with the resident')
      await b.click('dialog input[type=checkbox]')
      await button('Confirm end tenancy','dialog')
      await text('Tenancy ended. The room slot was released.')
      await wait('location.hash === "#/account/tenancy-ended" && !!document.querySelector(".tenancy-ended-card")', residentPage, 75)
      assert.equal(await residentPage.evaluate('!!document.querySelector(".billing-overview,.resident-nav")'), false)
      assert.equal(await residentPage.evaluate('document.activeElement.id'), 'tenancy-ended-title')
      await residentPage.contains('Tenancy terminated')
      await residentPage.contains('Resident services and billing are closed for this stay.')
      await residentPage.contains('Upper room')
      assert.match(await residentPage.evaluate('document.querySelector("time").dateTime'), /^\d{4}-\d{2}-\d{2}T/)
      assert.equal(await residentPage.evaluate('document.body.innerText.includes("Move-out confirmed")'), false)
      for (const width of [1440, 768, 390]) {
        await residentPage.viewport(width)
        assert.equal(await residentPage.evaluate('document.documentElement.scrollWidth > document.documentElement.clientWidth'), false)
        await residentPage.screenshot(width + '-tenancy-ended')
      }
      await residentPage.tab()
      assert.equal(await residentPage.evaluate('document.activeElement.textContent.trim()'), 'Sign out')
      for (const endpoint of ['/resident/bills', '/resident/payments', '/resident/payments/' + report.data.id + '/receipt', '/resident/payments/' + report.data.id + '/proof']) {
        assert.equal((await response(endpoint, undefined, residentPage)).status, 403)
      }
      assert.equal((await response('/resident/payments', { billId: bill.id }, residentPage)).status, 403)
      for (const oldRoute of [receipt, '/resident/maintenance', '/account/status']) {
        await residentPage.route(oldRoute)
        await wait('location.hash === "#/account/tenancy-ended"', residentPage)
      }
      await residentPage.evaluate('history.back()')
      await wait('location.hash === "#/account/tenancy-ended"', residentPage)
      await residentPage.evaluate('history.forward()')
      await wait('location.hash === "#/account/tenancy-ended"', residentPage)
      await residentPage.reload()
      await wait('!!document.querySelector(".tenancy-ended-card")', residentPage)
      await login(newEmail, password, residentPage)
      assert.equal(await residentPage.evaluate('location.hash'), '#/account/tenancy-ended')
      await residentPage.contains('Effective date')

      assert.equal((await api('/public/rooms/' + newRoom.id)).available, 1)
      assert.equal((await api('/owner/bills')).find(row => row.id === bill.id).balance, 2000)
      assert.equal((await api('/owner/payments/' + report.data.id + '/receipt')).reference, 'Moveout-' + stamp)
      assert.equal((await response('/owner/bills', { applicationId: app, period: '2026-09', dueDate: '2026-09-10' })).status, 404)

      const listing = await api('/public/rooms/' + newRoom.id)
      const reapply = await response('/public/accounts/signup', {
        email: newEmail, fullName: 'Returning resident', contact: '09171234567',
        propertyId: property.id, roomId: newRoom.id, roomVersion: listing.terms_version, acceptedTerms: true,
      }, residentPage)
      assert.equal(reapply.status, 200)
      await login(newEmail, password, residentPage)
      assert.equal(await residentPage.evaluate('location.hash'), '#/account/status')
      await residentPage.finish()
    } finally { await close() }
  })
  await b.finish()
} finally { await b.close() }
