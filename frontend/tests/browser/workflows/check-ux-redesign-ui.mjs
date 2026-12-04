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
  await b.check('Room controls, details and links match the responsive hierarchy at all three widths', async () => {
    for (const width of [1440, 768, 390]) {
      await b.viewport(width)
      if (base) {
        await b.send('Page.navigate', { url: base + '/#/register?browse=1' })
        await text('See room details')
        await b.screenshot('before-' + width + '-room-browse')
        await button('See room details')
        await text('Rent and move-in costs')
        await b.screenshot('before-' + width + '-room-details')
      }
      await route('/register?browse=1')
      await text('See room details')
      await text('Before you apply')
      const controls = await b.evaluate(`[...document.querySelectorAll('.public-room-filters select')].map(e=>({
        top: e.getBoundingClientRect().top, height: e.getBoundingClientRect().height,
        appearance: getComputedStyle(e).appearance, chevron: getComputedStyle(e).backgroundImage
      }))`)
      assert.equal(controls.length, 2)
      assert.equal(controls[0].height, controls[1].height)
      assert.ok(controls.every(control => control.height >= 44 && control.appearance === 'none' && control.chevron !== 'none'))
      assert.equal(controls[0].top === controls[1].top, width >= 768)
      assert.equal(await b.evaluate('Boolean(document.querySelector(".public-room-listing .admin-secondary[href]"))'), true)
      await geometry()
      await b.screenshot('after-' + width + '-room-browse')
      await b.click('.public-room-listing-actions a')
      await text('Rent and move-in costs')
      await text('Continue to application')
      await wait('document.activeElement.matches(".public-room-detail h1")')
      await geometry()
      await b.screenshot('after-' + width + '-room-details')
    }
    const details = await b.evaluate('location.hash')
    await b.reload()
    await text('Continue to application')
    assert.equal(await b.evaluate('location.hash'), details)
    await b.evaluate('history.back()')
    await text('Find a room that fits.')
    await b.evaluate('history.forward()')
    await text('Continue to application')
    await b.click('.public-room-cost .admin-primary')
    await text('Create account & apply')
    await b.fill('input[name=fullName]', 'Long Name For Form Retention')
    await button('View terms')
    await wait('Boolean(document.querySelector("dialog[open]"))')
    await b.escape()
    assert.equal(await b.evaluate('document.activeElement.textContent.trim()'), 'View terms')
    assert.equal(await b.evaluate('document.querySelector("input[name=fullName]").value'), 'Long Name For Form Retention')
    await geometry()
    await b.screenshot('after-390-room-application')
    await route('/register?browse=1&room=missing')
    await text('Back to rooms')
    await text('Try again')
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
  await b.check('Room filters work with keyboard input and the details link responds to a phone tap', async () => {
    await b.viewport(390)
    await route('/register?browse=1')
    await text('See room details')
    await b.evaluate('document.querySelector(".public-room-filters select").focus()')
    await b.tab()
    assert.equal(await b.evaluate('document.activeElement.closest("label").textContent.startsWith("Room type")'), true)
    assert.equal(await b.evaluate('getComputedStyle(document.activeElement).outlineStyle'), 'solid')
    await b.send('Input.dispatchKeyEvent', { type: 'keyDown', key: 'End', code: 'End', windowsVirtualKeyCode: 35 })
    await b.send('Input.dispatchKeyEvent', { type: 'keyUp', key: 'End', code: 'End', windowsVirtualKeyCode: 35 })
    await wait('new URLSearchParams(location.hash.split("?")[1]).get("type") === "SHARED"')
    await b.reload()
    await text('See room details')
    assert.equal(await b.evaluate('document.querySelector(".public-room-filters label:nth-child(2) select").value'), 'SHARED')
    const point = await b.evaluate(`(() => { const link = document.querySelector('.public-room-listing-actions a'); link.scrollIntoView({ block: 'center' }); const r = link.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 } })()`)
    await b.send('Emulation.setTouchEmulationEnabled', { enabled: true, maxTouchPoints: 1 })
    try {
      await b.send('Input.dispatchTouchEvent', { type: 'touchStart', touchPoints: [point] })
      await b.send('Input.dispatchTouchEvent', { type: 'touchEnd', touchPoints: [] })
      await text('Rent and move-in costs')
    } finally {
      await b.send('Emulation.setTouchEmulationEnabled', { enabled: false })
    }
    await b.click('.public-room-detail > a')
    await text('See room details')
    assert.equal(await b.evaluate('document.querySelector(".public-room-filters label:nth-child(2) select").value'), 'SHARED')
    await b.fill('.public-room-filters label:nth-child(2) select', 'PRIVATE')
    await text('No rooms match this filter.')
    await button('Show all room types')
    await text('See room details')
  })
  await b.check('Owner application refresh preserves keyboard access and queue filters', async () => {
    await login(owner, password)
    for (const width of [1440, 768, 390]) {
      await b.viewport(width)
      await route('/admin/dashboard')
      await text('Property overview')
      await geometry()
      if (width === 1440) assert.equal(await b.evaluate('getComputedStyle(document.querySelector(".admin-sidebar")).backgroundColor'), 'rgb(255, 240, 230)')
      await b.screenshot('after-' + width + '-owner-overview')
    }
    await b.evaluate(`(() => {
      const list = document.querySelector('.editorial-owner-dashboard .editorial-activity-list')
      const first = list?.firstElementChild
      if (!first) return
      first.querySelector('p').textContent = 'Maria Encarnacion Santos Villanueva de la Cruz'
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
