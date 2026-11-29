import assert from 'node:assert/strict'
import { browserChecks } from '../browser-check-client.mjs'

// Run after check-onboarding-ui against the same disposable test database.
const base = process.env.UI_BASE_ORIGIN
const owner = process.env.UI_OWNER_EMAIL || 'owner@onboarding.test'
const password = process.env.DEV_OWNER_PASSWORD
assert.ok(password, 'Set the disposable owner password')
const b = await browserChecks('ux-redesign')

async function wait(expression) {
  for (let i = 0; i < 120; i++) {
    if (await b.evaluate(expression)) return
    await b.pause(80)
  }
  throw Error('Timed out: ' + expression + '\n' + await b.evaluate('document.body.innerText.slice(0, 1200)'))
}
async function text(value) {
  await wait('document.body.innerText.includes(' + JSON.stringify(value) + ')')
}
async function route(path) {
  await b.navigate(path)
  await wait('Boolean(document.querySelector("h1"))')
}
async function button(label) {
  await b.evaluate(`(() => {
    const button = [...document.querySelectorAll('button')].find(node => node.textContent.trim() === ${JSON.stringify(label)});
    if (!button) throw Error('Button missing');
    button.focus(); button.click();
  })()`)
}
async function login(email, secret) {
  await b.navigate('/login')
  await b.evaluate(`(async()=>{const c=await(await fetch('/api/auth/csrf')).json();
    await fetch('/api/auth/logout',{method:'POST',headers:{[c.headerName]:c.token}})})()`)
  await b.send('Page.reload')
  await b.pause(350)
  await wait('Boolean(document.querySelector("input[name=password]"))')
  await b.fill('input[name=email]', email)
  await b.fill('input[name=password]', secret)
  await b.submit('form[aria-label="Sign in to your account"]')
  await wait('location.hash.endsWith("/dashboard") || location.hash === "#/guard/logbook"')
}
async function geometry() {
  assert.equal(await b.evaluate('document.documentElement.scrollWidth > innerWidth + 1'), false)
}

try {
  await b.check('Public room browsing and sign-in are visible at phone, tablet and desktop widths', async () => {
    for (const width of [320, 390, 768, 1440]) {
      await b.viewport(width)
      if (base && (width === 390 || width === 1440)) {
        await b.send('Page.navigate', { url: base + '/#/' })
        await wait('Boolean(document.querySelector(".landing-hero h1"))')
        await b.evaluate('document.fonts.ready.then(()=>true)')
        await b.screenshot('before-' + width + '-landing')
      }
      await route('/')
      await text('Browse rooms')
      await geometry()
      assert.equal(await b.evaluate('document.querySelector(".landing-cta a").hash'), '#/register?browse=1')
      if (width === 390 || width === 1440) await b.screenshot('after-' + width + '-landing')
    }
  })
  await b.check('Phone room details show costs before application fields and return focus after Escape', async () => {
    await b.viewport(390)
    await route('/register?browse=1')
    await text('Rooms you can apply for')
    await text('See room details')
    await button('See room details')
    await text('Rent and move-in costs')
    await text('Known move-in subtotal')
    await geometry()
    assert.ok(await b.evaluate(`(() => {
      const rent = document.querySelector('.editorial-room-costs dd')
      const range = document.createRange()
      range.selectNodeContents(rent)
      return range.getClientRects().length === 1
    })()`), 'Room rent remains on one line')
    assert.ok(await b.evaluate('document.querySelector("dialog").scrollHeight > document.querySelector("dialog").clientHeight'))
    await b.screenshot('after-390-room-details')
    await b.escape()
    assert.equal(await b.evaluate('document.activeElement.textContent.trim()'), 'See room details')
  })
  await b.check('Validation summary focuses the invalid field and preserves the email entry', async () => {
    await login(owner, password)
    await b.evaluate(`(async()=>{const c=await(await fetch('/api/auth/csrf')).json();
      await fetch('/api/auth/logout',{method:'POST',headers:{[c.headerName]:c.token}})})()`)
    await b.viewport(390)
    await route('/login')
    await b.fill('input[name=email]', 'bad-email')
    await b.submit('form[aria-label="Sign in to your account"]')
    await text('Check the highlighted fields')
    await wait('document.activeElement.matches(".ux-error-summary")')
    await b.click('.ux-error-summary a')
    assert.equal(await b.evaluate('document.activeElement.name'), 'email')
    assert.equal(await b.evaluate('document.activeElement.value'), 'bad-email')
    assert.equal(await b.evaluate('document.activeElement.getAttribute("aria-invalid")'), 'true')
    await b.screenshot('after-390-validation')
  })
  await b.check('Owner application refresh preserves keyboard access and queue filters', async () => {
    await login(owner, password)
    for (const width of [1440, 768, 390]) {
      await b.viewport(width)
      await route('/admin/dashboard')
      await text('Needs attention')
      await geometry()
      assert.equal(await b.evaluate('getComputedStyle(document.querySelector(".admin-sidebar")).backgroundColor'), 'rgb(242, 234, 224)')
      await b.screenshot('after-' + width + '-owner-overview')
    }
    await b.evaluate(`(() => {
      const list = document.querySelector('.editorial-queue-group .editorial-queue')
      const first = list?.firstElementChild
      if (!first) return
      first.querySelector('h4').textContent = 'Maria Encarnacion Santos Villanueva de la Cruz'
      for (let index = 0; index < 6; index++) list.append(first.cloneNode(true))
    })()`)
    await geometry()
    await b.screenshot('after-390-dense-overview')
    await b.viewport(1440)
    await route('/admin/applications')
    await text('Resident applications')
    await b.fill('select[aria-label="Filter applications"]', 'APPROVED')
    await b.fill('input[aria-label="Search applications"]', 'Browser')
    await button('Refresh records')
    await wait('document.querySelector("select[aria-label=\\"Filter applications\\"]").value === "APPROVED"')
    assert.equal(await b.evaluate('document.querySelector("input[aria-label=\\"Search applications\\"]").value'), 'Browser')
    await b.click('.ux-skip')
    assert.equal(await b.evaluate('document.activeElement.id'), 'admin-main')
    await b.screenshot('after-1440-applications')
    await b.viewport(768)
    await geometry()
    await b.viewport(390)
    await geometry()
    await b.screenshot('after-390-applications')
  })
  await b.check('Resident form protects unsaved input and links visit date errors to the field', async () => {
    const residents = await b.evaluate('(async()=>await(await fetch("/api/owner/admissions")).json())()')
    const resident = residents.find(account => account.tenancy_status === 'ACTIVE' && account.email.startsWith('resident-'))
    assert.ok(resident)
    await login(resident.email, 'Browser-resident-password42')
    await route('/resident/dashboard')
    await wait('Boolean(document.querySelector(".editorial-next-task a"))')
    for (const width of [1440, 768, 390]) {
      await b.viewport(width)
      await geometry()
      assert.equal(await b.evaluate('getComputedStyle(document.querySelector(".resident-sidebar")).backgroundColor'), 'rgb(242, 234, 224)')
      assert.ok(await b.evaluate('Boolean(document.querySelector(".editorial-room-plaque strong")?.textContent)'))
      await b.screenshot('after-' + width + '-resident')
    }
    await route('/resident/logbook/register')
    await text('Invite a guest')
    await b.fill('input[name=fullName]', 'Friction Test Visitor')
    await b.fill('input[name=purpose]', 'Family visit')
    await button('Planning for another day?')
    await b.fill('input[name=plannedDate]', '2000-01-01')
    await b.submit('dialog form')
    await text('Check the highlighted fields')
    assert.equal(await b.evaluate('document.querySelector("input[name=plannedDate]").getAttribute("aria-invalid")'),'true')
    assert.ok(await b.evaluate('Boolean(document.getElementById(document.querySelector("input[name=plannedDate]").getAttribute("aria-describedby")))'))
    await b.escape()
    await text('You have unsaved changes.')
    await button('Keep editing')
    assert.equal(await b.evaluate('document.querySelector("input[name=fullName]").value'), 'Friction Test Visitor')
    await b.escape()
    await button('Discard changes')
    await wait('!document.querySelector("dialog[open]")')
  })
  await b.finish({ widths: [320, 390, 768, 1440], archivedBaseline: Boolean(base) })
} finally {
  await b.close()
}
