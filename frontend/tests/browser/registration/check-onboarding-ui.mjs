// This suite requires a fresh disposable dev database. It creates its own property, rooms and accounts.
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import path from 'node:path'
import { browserChecks } from '../browser-check-client.mjs'

assert.ok(process.env.DEV_OWNER_PASSWORD, 'Set the disposable backend DEV_OWNER_PASSWORD.')
const owner = process.env.UI_OWNER_EMAIL || 'owner@onboarding.test'
const password = process.env.DEV_OWNER_PASSWORD
const residentPassword = 'Browser-resident-password42'
const email = 'resident-' + Date.now() + '@example.test'
const rejectedEmail = 'rejected-' + Date.now() + '@example.test'
const mailDirectory = path.resolve(process.env.UI_MAIL_DIR || '../haruhay-backend/target/onboarding-mail')
const b = await browserChecks('onboarding')
const { check, navigate, route, evaluate, viewport, fill, submit, screenshot, contains, pause, tab, escape, send } = b
async function until(expression, description) {
  for (let n = 0; n < 120; n++) { if (await evaluate(expression)) return; await pause(100) }
  throw new Error('Timed out: ' + description + '\n' + await evaluate('document.body.innerText'))
}
const text = value => until('document.body.innerText.includes(' + JSON.stringify(value) + ')', value)
async function button(value) {
  await until(`[...document.querySelectorAll('button')].some(b=>b.textContent.trim()===${JSON.stringify(value)}&&!b.disabled)`, 'button ' + value)
  await evaluate(`(()=>{const b=[...document.querySelectorAll('button')].find(b=>b.textContent.trim()===${JSON.stringify(value)});b.focus();b.click()})()`)
  await pause()
}
async function api(endpoint, body) {
  return evaluate(`(async()=>{const headers={};const body=${JSON.stringify(body)};
    if(body!==undefined){const c=await(await fetch('/api/auth/csrf')).json();headers[c.headerName]=c.token;headers['Content-Type']='application/json'}
    const r=await fetch('/api'+${JSON.stringify(endpoint)},{method:body===undefined?'GET':'POST',headers,body:body===undefined?undefined:JSON.stringify(body)});
    return {status:r.status,data:r.status===204?null:await r.json()}})()`)
}
async function login(address, secret) {
  await navigate('/login'); await text('Sign in to Haruhay'); await fill('input[name=email]', address); await fill('input[name=password]', secret); await submit('form[aria-label="Sign in to your account"]')
  await until('Boolean(document.querySelector(".admin-heading,.resident-page-heading"))', 'signed-in account')
  await navigate(address === owner ? '/admin/applications' : '/account/status'); const approved = address !== owner && (await api('/account/admissions')).data.some(a => a.status === 'APPROVED'); await text(address === owner ? 'Resident applications' : approved ? 'Welcome home' : 'Your account')
}
async function logout() { assert.equal((await api('/auth/logout', {})).status, 204); await navigate('/login'); await text('Sign in to Haruhay') }
async function signup(address) {
  const browse = address === email
  if (browse) {
    await navigate('/login')
    await b.click('.signup-entry a')
  } else await navigate('/register')
  await text(browse ? 'Find a room that fits.' : 'Create your account')
  if (browse) {
    await until('Boolean(document.querySelector(".public-room-listing-actions a"))', 'room available')
    assert.equal(await evaluate('Boolean(document.querySelector("input[name=password]"))'), false)
    await b.click('.public-room-listing-actions a')
    await text('Rent and move-in costs')
    await text('move-in')
    await b.click('.public-room-cost .admin-primary')
    await text('Apply for Shared room')
    await until('document.activeElement.id === "live-auth-title"', 'focus on application heading')
    await text('Your selected room')
    await text('Fixed monthly cost')
    await text('Estimated move-in total')
    await b.click('.application-room-actions a')
    await text('Find a room that fits.')
    await evaluate('history.back()'); await text('Apply for Shared room')
    await evaluate('history.forward()'); await text('Find a room that fits.')
    await evaluate('history.back()'); await text('Apply for Shared room')
    for (const width of [1440, 1920, 768, 390]) {
      await viewport(width)
      const geometry = await evaluate(`(() => {
        const form = document.querySelector('.application-details-card').getBoundingClientRect()
        const summary = document.querySelector('.application-room-summary').getBoundingClientRect()
        return {
          beside: Math.abs(form.top - summary.top) < 1 && form.right < summary.left,
          above: summary.bottom < form.top,
          overflow: document.documentElement.scrollWidth > innerWidth,
        }
      })()`)
      assert.equal(geometry.overflow, false)
      assert.equal(width === 390 ? geometry.above : geometry.beside, true)
      await screenshot('after-' + width + '-application')
      const alignment = await evaluate('[...document.querySelectorAll(".public-header, .public-header .workspace-brand img")].map(node => { const {x,y,width,height}=node.getBoundingClientRect(); return [x,y,width,height] })')
      const location = await evaluate('location.hash')
      await navigate('/')
      assert.deepEqual(await evaluate('[...document.querySelectorAll(".public-header, .public-header .workspace-brand img")].map(node => { const {x,y,width,height}=node.getBoundingClientRect(); return [x,y,width,height] })'), alignment)
      await navigate(location.slice(1)); await text('Apply for Shared room')
    }
    await viewport(1440)
    await b.click('.application-room-actions button')
    await text('Room terms')
    await escape()
    await until('document.activeElement.textContent === "View terms"', 'focus returned to View terms')
  } else {
    await until('document.querySelector("select[name=propertyId]")?.options.length>1', 'property available')
    const propertyId = await evaluate('document.querySelector("select[name=propertyId]").options[1].value')
    await fill('select[name=propertyId]', propertyId)
    await until('Boolean(document.querySelector(".room-card .admin-primary"))','room cards')
    await b.click('.room-card .admin-primary')
  }
  await fill('input[name=fullName]', 'Browser Resident'); await fill('input[name=contact]', '09171234567')
  await fill('input[name=email]', address); await fill('input[name=password]', residentPassword)
  await b.click('input[name=acceptedTerms]')
  if (browse) {
    await evaluate(`(() => {
      const request = window.fetch.bind(window)
      window.fetch = (url, ...options) => {
        if (url === '/api/public/accounts/signup') {
          window.fetch = request
          return Promise.resolve(new Response('{"message":"private-diagnostic"}', { status: 503 }))
        }
        return request(url, ...options)
      }
    })()`)
    await submit('form[aria-label="Create your account"]')
    await text('Check your connection and try again.')
    assert.equal(await evaluate('document.querySelector("input[name=email]").value'), address)
    assert.equal(await evaluate('document.body.innerText.includes("private-diagnostic")'), false)
  }
  await submit('form[aria-label="Create your account"]'); await text('Your application is on its way')
}
async function verifyAccount(address) {
  await login(address, residentPassword)
  const account = (await api('/account')).data
  const mail = await readFile(path.join(mailDirectory, account.id + '.txt'), 'utf8')
  const fragment = mail.match(/#(\/account\/verify\?token=[A-Za-z0-9_-]+)/)[1]
  await navigate(fragment); await text('Verify my email'); await button('Verify my email'); await text('Email verified')
  await navigate('/account/status'); await text('Pending owner approval')
  return account.id
}
async function reviewNotes(reason) { await fill('dialog textarea[name=reason]', reason); await submit('dialog form'); await until('!document.querySelector("dialog")', 'review saved') }
let propertyId, roomId, applicantId, appId
try {
  await viewport(1440); await navigate('/login'); await api('/auth/logout', {}); await b.reload()
  await check('Canonical login uses Figma branding and real sign-in', async () => {
    await text('Sign in to Haruhay'); assert.equal(await evaluate('Boolean(document.querySelector(".public-header .workspace-brand"))'), true)
    await until('[...document.images].every(i => i.complete && i.naturalWidth > 0)', 'local sign-in branding images')
    const assets = await evaluate('[...document.images].map(i=>({src:i.getAttribute("src"),loaded:i.complete&&i.naturalWidth>0,w:i.getBoundingClientRect().width,h:i.getBoundingClientRect().height}))')
    assert.ok(assets.every(a => a.loaded)); assert.equal(assets.find(a => a.src.includes('FallbackMark')).w, 32)
    assert.equal(assets.find(a => a.src.includes('FallbackWordmark')).w, 96)
    await screenshot('1440-login')
  })
  await check('Public header and sign-in link to room-first signup without shifting the logo', async () => {
    const headerGeometry = () => evaluate(`[...document.querySelectorAll('.public-header, .public-header .workspace-brand img')].map(node => {
      const {x,y,width,height} = node.getBoundingClientRect()
      return [x,y,width,height]
    })`)
    for (const width of [1440, 1920, 768, 390]) {
      await viewport(width)
      await navigate('/')
      const alignment = await headerGeometry()
      assert.equal(await evaluate('[...document.querySelectorAll(".public-header a")].find(a=>a.textContent==="Sign up").hash'), '#/register?browse=1')
      assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth'), false)
      await screenshot(width + '-signup-header')
      await navigate('/login')
      await text('New to Haruhay?')
      assert.equal(await evaluate('[...document.querySelectorAll("a")].filter(link => link.textContent.trim() === "Sign up").length'), 1)
      assert.deepEqual(await headerGeometry(), alignment)
      assert.deepEqual(await evaluate('[...document.querySelectorAll("input")].map(node => node.autocomplete)'), ['username', 'current-password'])
      assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth'), false)
      await screenshot(width + '-signup-entry')
      await navigate('/register?browse=1')
      await text('Find a room that fits.')
      assert.deepEqual(await headerGeometry(), alignment)
      await navigate('/forgot-password')
      await text('Forgot your password?')
      assert.deepEqual(await headerGeometry(), alignment)
    }
    await viewport(1440)
    await navigate('/login')
    await b.click('form a[href="#/forgot-password"]')
    await text('Forgot your password?')
    assert.equal(await evaluate('document.activeElement.id'), 'password-recovery-title')
    await evaluate('history.back()')
    await text('Sign in to Haruhay')
    assert.equal(await evaluate('document.activeElement.id'), 'live-auth-title')
    await fill('input[name=email]', 'unknown@example.test')
    await fill('input[name=password]', 'incorrect-password')
    await b.click('.password-toggle')
    assert.equal(await evaluate('document.querySelector("input[name=password]").type'), 'text')
    await b.click('.password-toggle')
    assert.equal(await evaluate('document.querySelector("input[name=password]").type'), 'password')
    await evaluate('document.querySelector("input[name=email]").focus()')
    await tab()
    assert.equal(await evaluate('document.activeElement.name'), 'password')
    await tab()
    assert.equal(await evaluate('document.activeElement.textContent'), 'Show')
    await tab()
    assert.equal(await evaluate('document.activeElement.textContent'), 'Sign in')
    await tab()
    assert.equal(await evaluate('document.activeElement.textContent'), 'Forgot password?')
    await submit('form[aria-label="Sign in to your account"]')
    await text('Email or password is incorrect.')
    assert.equal(await evaluate('document.querySelector("input[name=email]").value'), 'unknown@example.test')
  })
  await check('Signup starts empty and never offers fake properties', async () => {
    await navigate('/register'); await text('Create your account'); await text('No properties are accepting applications yet.')
    assert.equal(await evaluate('document.querySelector("select[name=propertyId]").options.length'), 1)
    assert.equal(await evaluate('[...document.querySelectorAll("input")].every(i=>i.value==="")'), true)
    await screenshot('1440-signup-empty')
  })
  await check('Owner starts with blank records and no sample identities', async () => {
    await login(owner, password); await text('Welcome to your empty workspace')
    assert.equal((await api('/owner/admissions')).data.length, 0); assert.equal((await api('/owner/rooms')).data.length, 0)
    assert.equal(await evaluate('/Andrea|Joy D\\.|3,500/.test(document.body.innerText)'), false)
    await screenshot('1440-owner-empty')
  })
  await check('Owner enters their property and room capacity', async () => {
    await route('/account/property'); await text('Add a property')
    await fill('.onboarding-setup-grid section:first-child input[name=name]', 'Browser House')
    await submit('.onboarding-setup-grid section:first-child form')
    await until('Boolean(document.querySelector("select[name=propertyId]"))', 'property created')
    propertyId = (await api('/owner/properties')).data[0].id
    await fill('input[name=label]', 'Shared room'); await fill('input[name=capacity]', '2'); await submit('.onboarding-setup-grid section:last-child form')
    await text('Shared room'); roomId = (await api('/owner/rooms')).data[0].id
    await api('/owner/rooms/'+roomId+'/details',{version:1,label:'Shared room',capacity:2,roomType:'SHARED',description:'Browser test room',published:true,acceptingApplications:true,pricingBasis:'PER_PERSON',monthlyRent:2500,applicantMonthlyQuote:null,securityDeposit:2500,advanceMonths:1,inclusions:'Wi-Fi and desk',houseRules:'No smoking',charges:[]})
    await screenshot('1440-property-setup')
  })
  await check('Signup creates the account without reserving a room', async () => {
    await logout(); await signup(email); await contains('no email was sent'); await login(email, residentPassword)
    applicantId = (await api('/account')).data.id; const app = (await api('/account/admissions')).data[0]; appId = app.id
    assert.equal(app.status, 'AWAITING_EMAIL'); assert.equal(app.reservation_status, null); assert.equal(app.room_label, null)
    assert.equal((await api('/resident/tenancies')).status, 403); assert.equal((await api('/owner/admissions')).status, 403)
  })
  await check('Pending applicants see only application status and cannot open resident services', async () => {
    assert.deepEqual(await evaluate('[...document.querySelectorAll(".applicant-workspace nav a")].map(a=>a.hash)'), ['#/account/status'])
    assert.equal(await evaluate('Boolean(document.querySelector(".resident-search,.resident-icon-button"))'), false)
    for (const route of ['dashboard','payments','profile','maintenance']) { await navigate('/resident/'+route); await text('Your account'); assert.equal(await evaluate('location.hash'),'#/account/status') }
    await viewport(390); await screenshot('390-awaiting-email'); assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'),false)
    await evaluate('document.querySelector(".applicant-workspace nav a").focus()'); await tab()
    assert.equal(await evaluate('document.activeElement.textContent.trim()'), 'Sign out')
    await viewport(1440)
  })
  await check('Email verification advances to owner review and survives refresh', async () => {
    const mail = await readFile(path.join(mailDirectory, applicantId + '.txt'), 'utf8')
    await navigate(mail.match(/#(\/account\/verify\?token=[A-Za-z0-9_-]+)/)[1]); await text('Verify my email'); await button('Verify my email'); await text('Email verified')
    await navigate('/account/status'); await text('Pending owner approval'); await send('Page.reload'); await text('Pending owner approval')
    await screenshot('1440-pending-approval')
  })
  await check('Application rows have one Review action and the review dialog restores focus', async () => {
    await logout(); await login(owner, password)
    const review = '.onboarding-row-actions .admin-primary'
    for (const width of [1440, 768, 390]) {
      await viewport(width)
      assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth'), false)
      assert.deepEqual(await evaluate('[...document.querySelectorAll(".onboarding-row-actions button")].map(button => button.textContent)'), ['Review'])
      await screenshot(width + '-application-actions')
    }
    await viewport(1440)
    await evaluate(`document.querySelector('${review}').focus()`)
    const enter = { key: 'Enter', code: 'Enter', windowsVirtualKeyCode: 13, nativeVirtualKeyCode: 13 }
    await send('Input.dispatchKeyEvent', { ...enter, type: 'keyDown', text: '\r' })
    await send('Input.dispatchKeyEvent', { ...enter, type: 'keyUp' })
    await until('document.querySelector("dialog[open] h2")?.textContent === "Approve room assignment"', 'keyboard opens the application review')
    await button('Request corrections')
    await until('document.activeElement.textContent === "Request corrections"', 'focus moved to the correction form heading')
    for (let n = 0; n < 8; n++) { await tab(); assert.equal(await evaluate('Boolean(document.activeElement.closest("dialog"))'), true) }
    await escape(); assert.equal(await evaluate(`document.activeElement.matches('${review}')`), true)
    await b.click(review); await button('Request corrections'); await reviewNotes('Please correct your contact number')
    await text('Corrections requested')
  })
  await check('Applicant corrects their existing application', async () => {
    await logout(); await login(email, residentPassword); await button('Edit and resubmit'); await fill('dialog input[name=contact]', '09991234567'); await submit('dialog form')
    await text('Pending owner approval'); assert.equal((await api('/account/admissions')).data.length, 1)
  })
  await check('Owner approval immediately starts tenancy without a second verification', async () => {
    await logout(); await login(owner, password); await navigate('/admin/dashboard')
    await text('Property overview')
    for (const width of [1440, 768, 390]) {
      await viewport(width)
      assert.equal(await evaluate('document.documentElement.scrollWidth > innerWidth'), false)
      assert.equal(await evaluate('document.querySelector(".editorial-owner-heading .editorial-property-name").textContent'), 'Browser House')
      await screenshot(width + '-owner-overview')
    }
    await viewport(1440)
    await b.click('.admin-bell')
    await text('Admin notifications')
    await escape()
    await until('document.activeElement.matches(".admin-bell")', 'owner notification focus restored')
    await b.click('a[href^="#/admin/applications?application="]')
    await text('Approve room assignment')
    assert.equal(await evaluate('document.querySelector("dialog input[name=roomId]").value'),roomId); await reviewNotes('Room agreement and identity reviewed');
    await text('Active tenancy');
    const r=(await api('/owner/rooms')).data[0]; assert.equal(r.held,0); assert.equal(r.active,1);
    await logout(); await login(email,residentPassword); await text('Welcome home');
    assert.equal(await evaluate('[...document.querySelectorAll(".resident-nav a")].some(a=>a.hash==="#/account/status")'),false);
    assert.equal(await evaluate('document.querySelectorAll(".resident-nav a").length'),7);
    await navigate('/account/status'); await text('Welcome home');
    assert.equal(await evaluate('location.hash'),'#/resident/dashboard');
    assert.equal((await api('/resident/tenancies')).data.length,1);
    assert.equal(await evaluate('Boolean(document.querySelector("input[name=code]"))'),false);
    const approval=await readFile(path.join(mailDirectory,applicantId+'.approval.txt'),'utf8');
    assert.match(approval,/No additional verification/); assert.doesNotMatch(approval,/single-use activation code/);
    assert.equal(await evaluate('Boolean(document.querySelector(".editorial-overview-header .editorial-room-plaque"))'), true)
    assert.equal(await evaluate('getComputedStyle(document.querySelector(".editorial-room-plaque strong")).fontSize'), '20px')
    assert.match(await evaluate('document.querySelector(".resident-inbox-launch").getAttribute("aria-label")'), /^Notifications/u)
    assert.doesNotMatch(await evaluate('document.querySelector(".resident-inbox-launch").textContent'), /Notifications/u)
    await b.click('.resident-inbox-launch')
    await until('document.querySelector("dialog[open] h2")?.textContent === "Notifications"', 'resident notification dialog')
    await escape()
    await until('document.activeElement.matches(".resident-inbox-launch")', 'resident notification focus restored')
    await screenshot('1440-active-stay');
  })
  await check('Narrow account pages contain only real account data and support history', async () => {
    await viewport(390); await screenshot('390-active-stay'); assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'), false)
    await route('/register'); await text('Create your account'); assert.equal(await evaluate('Boolean(document.querySelector("input[name=password]"))'), false)
    await evaluate('history.back()'); await text('Welcome home'); await evaluate('history.forward()'); await text('Create your account')
    await send('Page.reload'); await text('Create your account')
  })
  await check('Existing accounts are reused and duplicate applications are rejected', async () => {
    const account = (await api('/account')).data
    assert.equal(account.id, applicantId)
    const response = await api('/public/accounts/signup', { email, fullName: 'Browser Resident', contact: '09991234567', propertyId,roomId,roomVersion:2,acceptedTerms:true })
    assert.equal(response.status, 409); assert.equal(response.data.code, 'APPLICATION_EXISTS')
  })
  await check('A second applicant can sign up without inheriting the first account data', async () => {
    await logout(); await signup(rejectedEmail); await verifyAccount(rejectedEmail)
    assert.equal((await api('/account/admissions')).data.length, 1); assert.equal((await api('/resident/tenancies')).status, 403)
    assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'), false)
    await screenshot('390-pending-approval')
  })
  await check('Rejection before approval leaves the room unassigned', async () => {
    await logout(); await login(owner,password); await button('Review'); await b.click('.onboarding-more-actions summary'); await button('Reject application'); await reviewNotes('No room agreement'); await text('Rejected');
    const r=(await api('/owner/rooms')).data[0]; assert.equal(r.held,0); assert.equal(r.active,1);
    await b.click('button[aria-label="Open admin navigation"]'); await tab();
    assert.equal(await evaluate('Boolean(document.activeElement.closest(".admin-sidebar"))'),true); await escape();
  })
  await check('Old preview bookmarks open real sign-in and stale sample state cannot open protected pages', async () => {
    await logout()
    await navigate('/preview/login')
    await text('Sign in to Haruhay')
    assert.equal(await evaluate('location.hash'), '#/login')
    assert.equal(await evaluate('Boolean(document.querySelector(".admin-preview, a[href*=preview]"))'), false)
    await evaluate('sessionStorage.setItem("haruhay-ui-mode", "sample")')
    for (const route of ['/admin/dashboard', '/resident/dashboard', '/front-desk/holding-station']) {
      await navigate(route)
      await text('Sign in to Haruhay')
      assert.equal(await evaluate('location.hash'), '#/login')
    }
    await evaluate('sessionStorage.removeItem("haruhay-ui-mode")')
  })
  for (const width of [1440, 390]) await check(width + 'px canonical auth: local assets and no overflow', async () => {
    await logout(); await viewport(width); await navigate('/login'); await text('Sign in to Haruhay'); await screenshot(width + '-login-final')
    await navigate('/register'); await text('Create your account'); await screenshot(width + '-signup-final')
    assert.equal(await evaluate('document.documentElement.scrollWidth>innerWidth'), false)
    assert.equal(await evaluate('[...document.images].every(i=>i.complete&&i.naturalWidth>0)'), true)
    if (width === 390) { await evaluate('document.querySelector("form").scrollIntoView({block:"start"})'); await screenshot('390-signup-fields') }
    if (width === 1440) await login(owner, password)
  })
  await b.finish({ screens: ['login', 'signup', 'email verification', 'owner empty state', 'property setup', 'review', 'corrections', 'pending activation', 'active stay', 'rejected-held', 'explicit release'], widths: [1440, 390], delivery: 'local files, no real emails sent' })
} catch (error) { await screenshot('failure'); throw error } finally { await b.close() }
