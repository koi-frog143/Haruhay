import assert from 'node:assert/strict'
import { browserChecks } from '../browser-check-client.mjs'

const browser = await browserChecks('billing-statement')
const baseline = process.env.UI_BILLING_BASELINE === '1'
const phase = baseline ? 'before' : 'after'
let navigation = 0

async function wait(expression) {
  for (let attempt = 0; attempt < 75; attempt++) {
    if (await browser.evaluate(expression)) return
    await browser.pause(100)
  }
  throw new Error('Timed out waiting for ' + expression)
}

async function open(state, width) {
  await browser.viewport(width, width >= 1440 ? 850 : 770)
  await browser.send('Page.navigate', { url: browser.origin + '/?billing=' + state + '&view=' + ++navigation + '#/resident/payments' })
  await wait('!!document.querySelector(".billing-overview")')
  await browser.evaluate('document.fonts.ready.then(() => true)')
}

function luminance(color) {
  const channels = color.match(/[\d.]+/g).slice(0, 3).map(value => {
    const channel = Number(value) / 255
    return channel <= .04045 ? channel / 12.92 : ((channel + .055) / 1.055) ** 2.4
  })
  return .2126 * channels[0] + .7152 * channels[1] + .0722 * channels[2]
}

try {
  await browser.send('Page.addScriptToEvaluateOnNewDocument', { source: `
    const realFetch = window.fetch.bind(window)
    const state = new URLSearchParams(location.search).get('billing')
    const json = (value, status = 200) => new Response(JSON.stringify(value), { status, headers: { 'Content-Type': 'application/json' } })
    const date = offset => new Intl.DateTimeFormat('sv-SE', { timeZone: 'Asia/Manila', year: 'numeric', month: '2-digit', day: '2-digit' }).format(Date.now() + offset * 86400000)
    const paid = state === 'paid' ? 2700 : state === 'partial' ? 1200 : 0
    const bill = {
      id: 'statement-bill', application_id: 'stay', period: date(0).slice(0, 7),
      due_date: date(['grace','overdue'].includes(state) ? -5 : 5),
      billing_grace_through: date(state === 'grace' ? 2 : state === 'overdue' ? -1 : 5),
      rent: 2500, fixed_charges: 200, total: 2700, paid, balance: 2700 - paid,
      bill_status: paid === 2700 ? 'PAID' : paid ? 'PARTIAL' : 'UNPAID',
      property_name: 'Amihan House and Gardens', room_label: 'Room 2B',
      account_total: state === 'due' ? 3100 : 2700, account_balance: state === 'due' ? 3100 : 2700 - paid, account_paid: paid,
    }
    const previous = { ...bill, id: 'second-bill', due_date: date(7), period: date(-40).slice(0, 7), balance: 400, total: 400, rent: 400, fixed_charges: 0 }
    const payment = {
      id: 'report', bill_id: bill.id, application_id: 'stay', date_paid: date(0), payment_date: date(0),
      submitted_at: new Date().toISOString(), due_date: bill.due_date, period: bill.period,
      property_name: bill.property_name, room_label: bill.room_label,
      status: 'PENDING', amount: 2700, method: 'FRONT_DESK', reference: 'mock-statement',
    }
    window.fetch = async (url, options) => {
      if (url === '/api/account') return json({ id: 'statement-resident', role: 'APPLICANT', email: 'maya@example.test', full_name: 'Maya Reyes', email_verified: true })
      if (url === '/api/account/admissions') return json([{ id: 'stay', status: 'APPROVED', tenancy_status: 'ACTIVE', property_name: bill.property_name, room_label: bill.room_label,
        tenancy_offer: { terms: { applicant_monthly_rent: state === 'unknown' ? null : 2500,
          charges: [{ basis: 'FIXED_MONTHLY', amount: 200 }] } } }])
      if (url === '/api/resident/bills') {
        if (state === 'unavailable' && !window.billingRecovered) return json({ message: 'Billing temporarily unavailable.' }, 503)
        return json(['unposted','unknown'].includes(state) ? [] : state === 'due' ? [bill, previous] : [bill])
      }
      if (url === '/api/resident/payments') return json(state === 'pending' ? [payment] : [])
      if (url === '/api/resident/notifications/unread-count') return json({ unread: 0 })
      if (typeof url === 'string' && url.startsWith('/api/')) return json([])
      return realFetch(url, options)
    }
  ` })

  const status = {
    paid: 'All posted bills paid', due: 'Payment due', overdue: 'Overdue', partial: 'Partially paid',
    pending: 'Waiting for verification', unposted: 'No bill posted yet', unknown: 'No bill posted yet',
    grace: 'Grace period', unavailable: 'Billing unavailable',
  }
  await browser.check('Billing at desktop and narrow widths', async () => {
    for (const width of [1440, 1920, 768, 390, 320]) {
      await open('paid', width)
      await browser.screenshot(phase + '-' + width + '-paid')
      if (!baseline) {
        const { scrollWidth, clientWidth } = await browser.evaluate('({ scrollWidth: document.documentElement.scrollWidth, clientWidth: document.documentElement.clientWidth })')
        assert.equal(scrollWidth, clientWidth, 'Billing must fit the viewport after the vertical scrollbar at ' + width + ' px')
        await browser.contains(status.paid)
        assert.equal(await browser.evaluate('!!document.querySelector(".billing-balance-circle")'), false)
      }
    }
  })
  if (!baseline) {
    await browser.check('Statement distinguishes bill states and keeps pending reports out of balance math', async () => {
      for (const [state, label] of Object.entries(status)) {
        await open(state, 1440)
        await browser.contains(label)
        const colors = await browser.evaluate(`(() => {
          const badge = getComputedStyle(document.querySelector('.billing-statement-header .editorial-label'))
          return [badge.color, badge.backgroundColor]
        })()`)
        const [dark, light] = colors.map(luminance).sort((a, b) => a - b)
        assert.ok((light + .05) / (dark + .05) >= 4.5, state + ' status text contrast')
        await browser.screenshot('after-1440-' + state)
        if (state === 'unknown' || state === 'unavailable') {
          assert.equal(await browser.evaluate('document.querySelector(".billing-balance").innerText.includes("₱0.00")'), false)
        }
      }
      await open('pending', 320)
      await browser.contains('₱2,700.00')
      await browser.contains('Waiting for verification')
      assert.equal(await browser.evaluate('document.documentElement.scrollWidth > document.documentElement.clientWidth'), false)
      await open('due', 1440)
      await browser.contains('₱3,100.00')
      assert.match(await browser.evaluate('document.querySelector(".billing-breakdown").innerText'), /₱2,700\.00/)
      await browser.click('.billing-balance button')
      await wait('!!document.querySelector("dialog[open]")')
      await browser.contains('Report a payment')
      await browser.escape()
      assert.ok(await browser.evaluate('document.activeElement === document.querySelector(".billing-balance button")'))
    })
    await browser.check('Unavailable billing can be retried', async () => {
      await open('unavailable', 390)
      await browser.evaluate('window.billingRecovered = true')
      await browser.click('.billing-balance button')
      await wait('document.querySelector(".billing-balance").innerText.includes("₱2,700.00")')
    })
  }
  await browser.finish({ phase })
} finally {
  await browser.close()
}
