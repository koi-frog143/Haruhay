// Run against the disposable backend in the root test guide.
import assert from 'node:assert/strict'

const origin = 'http://127.0.0.1:18081'
const ownerEmail = 'owner@onboarding.test'
const staffPassword = 'Haruhay-fixture-staff42'
const fixtures = [
  { email: 'guard@fixtures.example.test', name: 'Test Guard', role: 'GUARD', canReview: false },
  { email: 'review-guard@fixtures.example.test', name: 'Test Review Guard', role: 'GUARD', canReview: true },
  { email: 'technician@fixtures.example.test', name: 'Test Technician', role: 'TECHNICIAN' },
]

function createSession() {
  const cookies = new Map()

  async function request(endpoint, { method = 'GET', headers = {}, body } = {}) {
    const response = await fetch(origin + '/api' + endpoint, {
      method,
      headers: { Cookie: [...cookies].map(([name, value]) => name + '=' + value).join('; '), ...headers },
      body,
      redirect: 'error',
      signal: AbortSignal.timeout(10_000),
    })
    for (const cookie of response.headers.getSetCookie()) {
      const pair = cookie.split(';', 1)[0]
      const separator = pair.indexOf('=')
      cookies.set(pair.slice(0, separator), pair.slice(separator + 1))
    }
    assert.ok(response.ok, method + ' ' + endpoint + ' returned HTTP ' + response.status)
    return response.status === 204 ? null : response.json()
  }

  async function post(endpoint, data) {
    const csrf = await request('/auth/csrf')
    const form = data instanceof URLSearchParams
    return request(endpoint, {
      method: 'POST',
      headers: {
        [csrf.headerName]: csrf.token,
        'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json',
      },
      body: form ? data : JSON.stringify(data),
    })
  }

  async function login(email, password, role) {
    await post('/auth/login', new URLSearchParams({ username: email, password }))
    const identity = await request('/account')
    assert.equal(identity.email, email)
    assert.equal(identity.role, role)
  }

  return { request, post, login }
}

const owner = createSession()
assert.ok(process.env.DEV_OWNER_PASSWORD, 'Set the disposable test owner password from the root test guide.')
await owner.login(ownerEmail, process.env.DEV_OWNER_PASSWORD, 'OWNER')

const properties = await owner.request('/owner/properties')
const requestedProperty = process.env.UI_FIXTURE_PROPERTY
const matches = requestedProperty
  ? properties.filter(property => property.name === requestedProperty)
  : properties
const property = !requestedProperty && properties.length === 0
  ? await owner.post('/owner/properties', { name: 'Haruhay Test House' })
  : matches.length === 1 ? matches[0] : null
assert.ok(property?.id, 'Set UI_FIXTURE_PROPERTY to the exact name of one managed test property.')

for (const fixture of fixtures) {
  const { email, name, role, canReview } = fixture
  const isGuard = role === 'GUARD'
  const endpoint = isGuard
    ? '/logbook/properties/' + property.id + '/guards'
    : '/maintenance/properties/' + property.id + '/technicians'
  const existing = (await owner.request(endpoint)).find(account => account.email === email)
  if (existing) {
    assert.ok(existing.enabled, email + ' is disabled. Restore the assignment or use a fresh test database.')
    if (isGuard) assert.equal(existing.can_review, canReview, email + ' has a different review permission.')
  } else {
    const body = isGuard ? { fullName: name, canReview } : { name }
    await owner.post(endpoint, { ...body, email, password: staffPassword })
  }
  const staff = createSession()
  await staff.login(email, staffPassword, role)
  await staff.post('/auth/logout', {})
  console.log((existing ? 'Verified ' : 'Created and verified ') + email + ' (' + role + ')')
}

await owner.post('/auth/logout', {})
console.log('Fixture property: ' + property.name)
