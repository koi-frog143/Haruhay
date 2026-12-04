import assert from 'node:assert/strict'
import { browserChecks } from '../browser-check-client.mjs'

// Run after onboarding against the same disposable H2 database.
const debug = process.env.UI_DEBUG || 'http://127.0.0.1:9227'
const password = process.env.DEV_OWNER_PASSWORD
assert.ok(password)
const { webSocketDebuggerUrl } = await (await fetch(debug + '/json/version')).json()
const chrome = new WebSocket(webSocketDebuggerUrl)
await new Promise((resolve, reject) => { chrome.onopen = resolve; chrome.onerror = reject })
let id = 0
async function command(method, params = {}) {
  const commandId = ++id
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { chrome.removeEventListener('message', receive); reject(Error(method + ' timed out')) }, 10_000)
    function receive(event) {
      const result = JSON.parse(event.data)
      if (result.id !== commandId) return
      chrome.removeEventListener('message', receive)
      clearTimeout(timer)
      if (result.error) reject(Error(result.error.message))
      else resolve(result.result)
    }
    chrome.addEventListener('message', receive)
    chrome.send(JSON.stringify({ id: commandId, method, params }))
  })
}
const contexts = []
const pages = []
async function open(role) {
  const { browserContextId } = await command('Target.createBrowserContext')
  contexts.push(browserContextId)
  const { targetId } = await command('Target.createTarget', { url: 'about:blank', browserContextId })
  const targets = await (await fetch(debug + '/json/list')).json()
  const page = await browserChecks('live-holding/' + role, targets.find(target => target.id === targetId))
  pages.push(page)
  return page
}
async function wait(page, expression, timeout = 7_000) {
  const end = Date.now() + timeout
  do {
    if (await page.evaluate(expression)) return
    await page.pause(75)
  } while (Date.now() < end)
  throw Error(expression + '\n' + (await page.evaluate('document.body.innerText')).slice(-1000))
}
const text = (page, value, timeout) => wait(page, 'document.body.innerText.includes(' + JSON.stringify(value) + ')', timeout)
async function button(page, value) {
  const code = `[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(value)}&&!b.disabled)`
  await wait(page, 'Boolean(' + code + ')')
  await page.evaluate('(()=>{const e=' + code + ';e.focus();e.click()})()')
}
async function api(page, endpoint, data) {
  return page.evaluate(`(async()=>{
    const body=${JSON.stringify(data)}, headers={}
    if(body!==undefined){const csrf=await(await fetch('/api/auth/csrf')).json();headers[csrf.headerName]=csrf.token;headers['Content-Type']='application/json'}
    const response=await fetch('/api'+${JSON.stringify(endpoint)},{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body)})
    return {status:response.status,data:response.status===204?null:await response.json()}
  })()`)
}
async function login(page, email, secret, destination) {
  await page.navigate('/login')
  await wait(page, 'Boolean(document.querySelector("input[name=password]:enabled"))')
  await page.fill('input[name=email]', email)
  await page.fill('input[name=password]', secret)
  await page.submit('form[aria-label="Sign in to your account"]')
  await wait(page, 'location.hash === ' + JSON.stringify(destination))
}
try {
  const owner = await open('owner')
  const resident = await open('resident')
  // Track the real event source, and let the network reconnect exercise the same subscription.
  await resident.send('Page.addScriptToEvaluateOnNewDocument', { source: `{
    const EventStream = window.EventSource;
    window.holdingSignals = 0;
    window.streamReady = 0;
    window.EventSource = class extends EventStream {
      constructor(...args) { super(...args);
        this.addEventListener('holding', () => window.holdingSignals++);
        this.addEventListener('ready', () => window.streamReady++);
      }
    };
  }` })
  await login(owner, process.env.UI_OWNER_EMAIL || 'owner@onboarding.test', password, '#/admin/dashboard')
  const apps = (await api(owner, '/owner/admissions')).data
  const app = apps.find(record => record.email.startsWith('resident-') && record.tenancy_status === 'ACTIVE')
  assert.ok(app, 'Run onboarding first on disposable data')
  const records = (await api(owner, '/owner/holding-items')).data
  for (const record of records.filter(item => item.residentId === app.id && /^(Live|Reconnect) parcel \d{13}$/.test(item.description))) {
    assert.equal((await api(owner, '/owner/holding-items/' + record.id + '/delete', {})).status, 204)
  }
  await login(resident, app.email, 'Browser-resident-password42', '#/resident/dashboard')
  await owner.navigate('/admin/holding-station')
  await resident.viewport(390)
  await resident.navigate('/resident/holding-station')
  await wait(resident, 'window.streamReady > 0')
  const suffix = Date.now()
  const label = 'Live parcel ' + suffix
  const parcel = { applicationId: app.id, description: label, category: 'Parcel', depositor: 'Courier / sender', slot: 'A-2' }

  if (process.env.UI_HOLDING_BASELINE === '1') {
    // Let the first Holding Station request and the stream handshake settle before saving.
    await resident.pause(1_500)
    const saved = await api(owner, '/owner/holding-items', { ...parcel, slot: 'A-1' })
    assert.equal(saved.status, 200)
    const stored = await api(resident, '/resident/holding-items')
    assert.ok(stored.data.some(item => item.description === label))
    await resident.pause(3_500)
    assert.equal(await resident.evaluate('document.body.innerText.includes(' + JSON.stringify(label) + ')'), false)
    assert.equal((await api(owner, '/owner/holding-items/' + saved.data.id + '/delete', {})).status, 204)
    console.log('Reproduced with pre-change backend: saved package absent in open resident tab.')
  } else {
    await owner.check('Failed save preserves the form, then a saved package appears live in the resident tab and inbox', async () => {
      await owner.evaluate(`(() => {
        const fetchRecord = window.fetch.bind(window)
        window.fetch = (url, ...options) => {
          if (url === '/api/owner/holding-items' && options[0]?.method === 'POST') {
            window.fetch = fetchRecord
            return Promise.resolve(new Response('{"message":"private-diagnostic"}', { status: 503 }))
          }
          return fetchRecord(url, ...options)
        }
      })()`)
      await button(owner, 'Record held item')
      await button(owner, 'Save holding record')
      await wait(owner, 'document.activeElement.matches(".ux-error-summary")')
      for (const width of [1440, 768, 390]) {
        await owner.viewport(width)
        assert.equal(await owner.evaluate('document.documentElement.scrollWidth > innerWidth'), false)
      }
      await owner.click('.ux-error-summary a')
      assert.equal(await owner.evaluate('document.activeElement.name'), 'residentId')
      await owner.fill('dialog select[name=residentId]', app.id)
      await owner.fill('dialog input[name=description]', label)
      await owner.fill('dialog select[name=slot]', parcel.slot)
      await button(owner, 'Save holding record')
      await text(owner, 'Check your connection and try again.')
      assert.equal(await owner.evaluate('document.querySelector("dialog input[name=description]").value'), label)
      assert.equal(await owner.evaluate('document.body.innerText.includes("private-diagnostic")'), false)
      await button(owner, 'Save holding record')
      await text(owner, 'Holding record saved. Ready for pickup.')
      await text(resident, label)
      await wait(resident, `Array.from(document.querySelectorAll('.hs-pickup-card[data-live-highlight]')).some(card => card.textContent.includes(${JSON.stringify(label)}))`)
      await wait(resident, 'window.holdingSignals > 0')
      await text(resident, 'Package ready for pickup')
      const inbox = (await api(resident, '/resident/notifications')).data
      assert.equal(inbox.filter(item => item.type === 'HOLDING' && item.title === 'Package ready for pickup').length, 1)
      await button(resident, 'View pickup details')
      await wait(resident, 'Boolean(document.querySelector("dialog .hs-pickup-code"))')
    })

    await owner.check('Release rejects a wrong pickup code, then updates owner and resident history', async () => {
      const code = await resident.evaluate('document.querySelector("dialog .hs-pickup-code").textContent')
      await button(owner, 'Release')
      await owner.fill('dialog select[name=idType]', 'Student ID')
      await owner.fill('dialog input[name=idLastFour]', '1234')
      await owner.click('dialog input[name=verifiedId]')
      await owner.click('dialog input[name=signed]')
      await owner.fill('dialog input[name=pickupCode]', code === '000000' ? '000001' : '000000')
      await button(owner, 'Confirm release')
      await text(owner, 'This code does not match the package.')
      assert.equal(await owner.evaluate('document.querySelector("dialog input[name=idLastFour]").value'), '1234')
      await owner.fill('dialog input[name=pickupCode]', code)
      await button(owner, 'Confirm release')
      await text(owner, 'Item released and transaction recorded.')
      await text(resident, 'This package has already been collected.')
      assert.equal(await resident.evaluate('!!document.querySelector("dialog .hs-pickup-code")'), false)
      await button(resident, 'Done')
      assert.equal(await resident.evaluate('document.querySelector(".hs-collected-card h3")?.textContent'), label)
      await button(owner, 'Record held item')
      await owner.fill('dialog select[name=residentId]', app.id)
      await wait(owner, 'document.querySelector("dialog select[name=slot] option[value=A-2]")?.disabled === false')
      await owner.escape()
    })

    await owner.check('Reconnect reloads Holding Station once with stable inbox event IDs', async () => {
      const label = 'Reconnect parcel ' + suffix
      await button(owner, 'Record held item')
      await owner.fill('dialog select[name=residentId]', app.id)
      await owner.fill('dialog input[name=description]', 'Draft that must survive updates')
      await resident.send('Network.enable')
      const network = (offline) => resident.send('Network.emulateNetworkConditions', { offline, latency: 0, downloadThroughput: -1, uploadThroughput: -1 })
      await network(true)
      assert.equal((await api(owner, '/owner/holding-items', { ...parcel, description: label })).status, 200)
      await network(false)
      await text(resident, label, 20_000)
      await wait(owner, 'document.querySelector("dialog select[name=slot] option[value=A-2]")?.disabled === true')
      assert.equal(await owner.evaluate('document.querySelector("dialog input[name=description]").value'), 'Draft that must survive updates')
      await wait(resident, `document.querySelectorAll('.hs-pickup-card h3').length === 1 && document.querySelector('.hs-pickup-card h3').textContent === ${JSON.stringify(label)}`)
      const inbox = (await api(resident, '/resident/notifications')).data.filter(item => item.type === 'HOLDING')
      assert.equal(inbox.length, 3)
      assert.equal(new Set(inbox.map(item => item.id)).size, inbox.length)
    })
    await owner.finish({ database: 'Disposable H2', separateSessions: true })
    await resident.finish()
  }
} finally {
  await Promise.allSettled(pages.map(page => page.close()))
  for (const browserContextId of contexts) await command('Target.disposeBrowserContext', { browserContextId }).catch(() => {})
  chrome.close()
}

