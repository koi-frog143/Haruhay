import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { browserChecks } from '../browser-check-client.mjs'

const debug = process.env.UI_DEBUG || 'http://127.0.0.1:9227'
const ownerPassword = process.env.DEV_OWNER_PASSWORD
assert.ok(ownerPassword && process.env.UI_MAIL_DIR, 'Use a disposable dev backend with local-file delivery.')
const { webSocketDebuggerUrl } = await (await fetch(debug + '/json/version')).json()
const chrome = new WebSocket(webSocketDebuggerUrl)
await new Promise((resolve, reject) => { chrome.onopen = resolve; chrome.onerror = reject })
let sequence = 0
function command(method, params = {}) {
  const id = ++sequence
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => { chrome.removeEventListener('message', receive); reject(new Error(method + ' timed out')) }, 10_000)
    function receive(event) {
      const reply = JSON.parse(event.data)
      if (reply.id !== id) return
      clearTimeout(timer); chrome.removeEventListener('message', receive)
      if (reply.error) reject(new Error(reply.error.message))
      else resolve(reply.result)
    }
    chrome.addEventListener('message', receive)
    chrome.send(JSON.stringify({ id, method, params }))
  })
}
const contexts = []
async function session(role) {
  const { browserContextId } = await command('Target.createBrowserContext')
  contexts.push(browserContextId)
  const { targetId } = await command('Target.createTarget', { url: 'about:blank', browserContextId })
  const targets = await (await fetch(debug + '/json/list')).json()
  return browserChecks('live-personalization/' + role, targets.find(target => target.id === targetId))
}
async function wait(b, expression) {
  for (let attempt = 0; attempt < 100; attempt++) {
    if (await b.evaluate(expression).catch(() => false)) return
    await b.pause(100)
  }
  throw new Error(expression + '\n' + await b.evaluate('document.body.innerText'))
}
const text = (b, value) => wait(b, 'document.body.innerText.includes(' + JSON.stringify(value) + ')')
async function button(b, label, scope = 'body') {
  const item = '[...document.querySelectorAll(' + JSON.stringify(scope + ' button') + ')].find(node=>node.textContent.trim()===' + JSON.stringify(label) + '&&!node.disabled)'
  await wait(b, 'Boolean(' + item + ')')
  await b.evaluate('(()=>{const node='+item+';node.focus();node.click()})()')
}
async function request(b, endpoint, data, method = data === undefined ? 'GET' : 'POST') {
  return b.evaluate(`(async()=>{
    const method=${JSON.stringify(method)}, data=${JSON.stringify(data)}, headers={}
    if(method!=='GET'){const csrf=await(await fetch('/api/auth/csrf')).json();headers[csrf.headerName]=csrf.token;headers['Content-Type']='application/json'}
    const res=await fetch('/api'+${JSON.stringify(endpoint)},{method,headers,body:data===undefined?undefined:JSON.stringify(data)});
    return {status:res.status,data:res.headers.get('content-type')?.includes('application/json')?await res.json():null}
  })()`)
}
async function api(b, endpoint, data, method) {
  const response = await request(b, endpoint, data, method)
  assert.ok(response.status >= 200 && response.status < 300, endpoint + ' returned ' + response.status)
  return response.data
}
async function login(b, email, password, expected) {
  await b.navigate('/login')
  await wait(b, 'Boolean(document.querySelector("input[name=password]:enabled"))')
  await b.fill('input[name=email]', email)
  await b.fill('input[name=password]', password)
  await b.submit('form[aria-label="Sign in to your account"]')
  await text(b, expected)
}
async function invite(resident, name, email = '') {
  await button(resident, 'Invite a guest')
  await wait(resident, 'Boolean(document.querySelector("dialog input[name=fullName]"))')
  await resident.fill('dialog input[name=fullName]', name)
  await resident.fill('dialog input[name=purpose]', 'Visit for coffee')
  if (email) await resident.fill('dialog input[name=guestEmail]', email)
  await button(resident, 'Send invitation', 'dialog')
  await wait(resident, 'Boolean(document.querySelector("dialog input[readonly]")?.value)')
  return new URL(await resident.evaluate('document.querySelector("dialog input[readonly]").value')).hash.slice(1)
}

const browsers = []
try {
  for (const role of ['owner','resident','guard','guest']) browsers.push(await session(role))
  const [owner, resident, guard, guest] = browsers
  const suffix = Date.now()
  const password = 'Browser-visitor-profile42'
  const residentEmail = 'profile-' + suffix + '@example.test'
  const guardEmail = 'guard-' + suffix + '@example.test'
  await owner.viewport(1440); await resident.viewport(390); await guard.viewport(1440); await guest.viewport(390)
  await login(owner, process.env.UI_OWNER_EMAIL || 'owner@onboarding.test', ownerPassword, 'Property overview')
  const property = await api(owner, '/owner/properties', { name: 'Visitor profile test ' + suffix })
  const room = await api(owner, '/owner/rooms', { propertyId: property.id, label: 'Room 1', capacity: 1 })
  const listing = await api(owner, '/owner/rooms/' + room.id + '/details', {
    version: 1, label: 'Room 1', capacity: 1, roomType: 'PRIVATE', description: '',
    published: true, acceptingApplications: true, pricingBasis: 'PER_PERSON', monthlyRent: 2500,
    securityDeposit: 0, advanceMonths: 0, inclusions: '', houseRules: '', charges: [],
  })
  await resident.navigate('/')
  const application = await api(resident, '/public/accounts/signup', {
    email: residentEmail, fullName: 'Resident Account Name', contact: '09171234567', password,
    propertyId: property.id, roomId: room.id, roomVersion: listing.terms_version, acceptedTerms: true,
  })
  await login(resident, residentEmail, password, 'Application status')
  const account = await api(resident, '/account')
  const mail = await readFile(path.join(process.env.UI_MAIL_DIR, account.id + '.txt'), 'utf8')
  await api(resident, '/public/email/verify', { token: mail.match(/token=([A-Za-z0-9_-]+)/)[1] })
  await api(owner, '/owner/admissions/' + application.applicationId + '/approve', { roomId: room.id, reason: 'Disposable fixture' })
  await api(owner, '/logbook/properties/' + property.id + '/guards', { email: guardEmail, fullName: 'Guard Test', password, canReview: false })
  await login(guard, guardEmail, password, 'Visitor logbook')
  await resident.reload(); await text(resident, 'Welcome home')
  await resident.navigate('/resident/profile')

  await owner.check('Profile picture and nickname persist, while staff see the account name', async () => {
    await button(resident, 'Edit profile')
    await resident.fill('dialog input[name=nickname]', 'Home Name')
    await resident.evaluate(`(async()=>{const canvas=document.createElement('canvas');canvas.width=16;canvas.height=16;canvas.getContext('2d').fillRect(0,0,16,16);const file=new File([await new Promise(resolve=>canvas.toBlob(resolve,'image/png'))],'profile.png',{type:'image/png'});const data=new DataTransfer();data.items.add(file);const input=document.querySelector('dialog input[type=file]');input.files=data.files;input.dispatchEvent(new Event('change',{bubbles:true}))})()`)
    await button(resident, 'Save profile', 'dialog')
    await text(resident, 'Your profile was saved.')
    await resident.reload()
    await text(resident, 'Nickname · Home Name')
    await wait(resident, 'document.querySelector(".profile-avatar img")?.naturalWidth === 16')
    assert.equal((await request(guard, '/resident/profile/photo')).status, 403)
    await resident.navigate('/resident/dashboard'); await text(resident, 'Welcome home, Home Name!')
  })

  await resident.navigate('/resident/logbook'); await owner.navigate('/admin/logbook')
  await wait(owner, `[...document.querySelectorAll('select[aria-label="Logbook property"] option')].some(option=>option.value===${JSON.stringify(property.id)})`)
  await owner.fill('select[aria-label="Logbook property"]', property.id)
  await owner.check('Immediate pass reaches the guard and opens directly for the guest', async () => {
    const link = await invite(resident, 'Instant Guest')
    await guest.navigate(link)
    await text(guest, 'Ready to visit')
    await wait(guest, 'Boolean(document.querySelector(".visitor-pass img")?.naturalWidth)')
    await text(guard, 'Instant Guest')
    await text(guard, 'Resident Account Name')
    await resident.escape()
  })

  await button(owner, 'Visitor approval settings')
  await wait(owner, 'Boolean(document.querySelector("dialog input[type=checkbox]"))')
  await owner.click('dialog input[type=checkbox]')
  await button(owner, 'Save visitor settings', 'dialog')
  await text(owner, 'Visitor approval settings saved.')
  await owner.check('Owner approval updates the same guest link, resident inbox, and guard logbook', async () => {
    const link = await invite(resident, 'Approval Guest', 'recipient@example.test')
    await guest.navigate(link); await text(guest, 'Waiting for approval')
    assert.equal(await guest.evaluate('Boolean(document.querySelector(".visitor-pass img"))'), false)
    await guest.send('Page.bringToFront'); await guest.screenshot('390-guest-pending')
    await resident.escape()
    await button(owner, 'Review request'); await button(owner, 'Approve visit', 'dialog')
    await text(guest, 'Ready to visit')
    await wait(guest, 'Boolean(document.querySelector(".visitor-pass img")?.naturalWidth)')
    await wait(resident, 'Boolean(document.querySelector(".notification-count"))')
    assert.equal(await resident.evaluate('getComputedStyle(document.querySelector(".notification-count")).backgroundColor'), 'rgb(161, 38, 56)')
    const approval = (await api(owner, '/logbook/records?property=' + property.id)).find(item => item.full_name === 'Approval Guest')
    const delivered = await readFile(path.join(process.env.UI_MAIL_DIR, approval.id + '.visitor-pass.txt'), 'utf8')
    assert.ok(delivered.includes('LOCAL DEVELOPMENT ONLY') && delivered.includes(link))
    await guest.reload(); await text(guest, 'Ready to visit')
    await guest.send('Page.bringToFront'); await guest.screenshot('390-guest-ready')
    await wait(guard, 'Boolean([...document.querySelectorAll(".visitor-table tbody tr")].find(row=>row.innerText.includes("Approval Guest")&&row.innerText.includes("Ready to visit")))')
    await guard.evaluate(`[...document.querySelectorAll(".visitor-table tbody tr")].find(row=>row.innerText.includes("Approval Guest")).querySelector("button.admin-primary").click()`)
    await guard.fill('dialog input[name=idType]', 'School ID')
    await guard.click('dialog input[name=identity]')
    await guard.fill('dialog textarea[name=reason]', 'ID checked at the front desk')
    await button(guard, 'Confirm check-in', 'dialog')
    await text(guest, 'Inside')
    await guest.viewport(1440); await guest.send('Page.bringToFront'); await guest.screenshot('1440-guest-inside')
    const inbox = await api(resident, '/resident/notifications')
    assert.equal(inbox.filter(item => item.targetId === approval.id && item.title === 'Visitor pass ready').length, 1)
    await api(resident, '/resident/notifications/read', { id: inbox.find(item => item.targetId === approval.id && item.title === 'Visitor pass ready').id })
    await resident.reload()
    assert.ok((await api(resident, '/resident/notifications')).find(item => item.targetId === approval.id && item.title === 'Visitor pass ready').readAt)
    assert.equal(await resident.evaluate('Boolean(document.querySelector(".notification-prompt"))'), false)
    await api(owner, '/logbook/visits/' + approval.visit_id + '/pass/revoke', { reason: 'Verification fixture' })
    await wait(guest, '!document.querySelector(".visitor-pass img")')
    await guard.evaluate(`[...document.querySelectorAll(".visitor-table tbody tr")].find(row=>row.innerText.includes("Approval Guest")).querySelector("button.admin-primary").click()`)
    await guard.fill('dialog textarea[name=reason]', 'Guest checked out at the front desk')
    await button(guard, 'Confirm checkout', 'dialog form')
    await text(guest, 'Left')
  })
  await owner.finish({ widths: [390,1440], roles: ['owner','resident','guard','guest'] })
} finally {
  await Promise.allSettled(browsers.map(page => page.close()))
  for (const browserContextId of contexts) await command('Target.disposeBrowserContext', { browserContextId }).catch(() => {})
  chrome.close()
}
