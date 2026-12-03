# Haruhay test guide

Use this guide to test Haruhay from sign-up and owner approval through day-to-day resident, owner, guard, and technician workflows. Commands below use PowerShell and assume you start at the repository root unless a step specifies another directory.

The Maven project lives directly in [`haruhay-backend/`](haruhay-backend). See the [registration guide](docs/registration.md#start-with-your-own-blank-owner-account) to start the backend and reuse an existing local database.

## Test files

| Location | Contents |
| --- | --- |
| [Backend tests](haruhay-backend/src/test) | Spring Boot integration tests by feature and the isolated H2 configuration |
| [Browser registration checks](frontend/tests/browser/registration) | Onboarding, application status, room terms, approval, and live portal navigation |
| [Browser workflow checks](frontend/tests/browser/workflows) | Visitors, maintenance, payments, tenancies, and interactions across workspaces |
| [Mocked browser checks](frontend/tests/browser/mocked) | Room listing drafts, sign-up feedback, and Holding Station regressions |
| [Staff fixtures](frontend/tests/browser/fixtures/seed-staff.mjs) | Reusable guard and technician accounts for manual testing |

Use Java 21, Node.js 24, and Chrome for this recipe. Maven runs through the repository wrapper. Test database files, local mail, screenshots, and downloaded CSVs belong in ignored directories. Use the disposable database paths below so tests leave your normal development records untouched.

## Backend integration tests

From `haruhay-backend`, use a fresh test shell and clear any datasource overrides. The test profile uses an in-memory H2 database. Maven writes its reports under `target/surefire-reports/`.

```powershell
Remove-Item Env:SPRING_DATASOURCE_URL, Env:SPRING_DATASOURCE_USERNAME, Env:SPRING_DATASOURCE_PASSWORD, Env:SPRING_DATASOURCE_DRIVER_CLASS_NAME -ErrorAction SilentlyContinue
.\mvnw.cmd test
```

Pass a class name to run one area, for example `.\mvnw.cmd "-Dtest=OnboardingTests" test`.

| Area | Test classes |
| --- | --- |
| Startup and migrations | `HaruhayBackendApplicationTests` |
| Registration, invitation reservations, room selection, email verification, and owner approval | `RegistrationFlowTests`, `OnboardingTests`, `VerificationDeliveryTests` |
| Password recovery and session invalidation | `PasswordRecoveryTests` |
| Move-out, room transfers, and profile changes | `TenancyManagementTests` |
| Visitor passes, approvals, entry, and checkout | `VisitorTests` |
| Resident entry, exit, and corrections | `ResidentAccessTests` |
| Holding Station receiving, storage, and release | `HoldingStationTests` |
| Maintenance requests, assignments, and repair updates | `MaintenanceTests` |
| Payment verification, ledger, receipts, and reversals | `PaymentTests` |
| Automatic monthly bill posting | `AutomaticMonthlyBillingTests` |
| Announcements and resident notifications | `AnnouncementTests`, `ResidentNotificationTests` |
| Owner settings and reports | `OwnerSettingsTests`, `OwnerReportTests` |
| Resident support threads | `ResidentSupportTests` |

To check PostgreSQL compatibility, create a disposable local database named `haruhay_registration_test` first and use a database role limited to that database. The suite clears test records. Adjust the local port if needed and use the dedicated test database password.

```powershell
$env:SPRING_DATASOURCE_URL = 'jdbc:postgresql://127.0.0.1:5432/haruhay_registration_test'
$env:SPRING_DATASOURCE_DRIVER_CLASS_NAME = 'org.postgresql.Driver'
$env:SPRING_DATASOURCE_USERNAME = Read-Host 'PostgreSQL test role'
$testPassword = Read-Host 'PostgreSQL test password' -AsSecureString
$env:SPRING_DATASOURCE_PASSWORD = [System.Net.NetworkCredential]::new('', $testPassword).Password
try {
    .\mvnw.cmd test
} finally {
    Remove-Item Env:SPRING_DATASOURCE_URL, Env:SPRING_DATASOURCE_DRIVER_CLASS_NAME, Env:SPRING_DATASOURCE_USERNAME, Env:SPRING_DATASOURCE_PASSWORD
    Remove-Variable testPassword
}
```

## Frontend lint and build

From `frontend`, install the locked dependencies, run ESLint, and build the production bundle.

```powershell
npm.cmd ci
npm.cmd run lint
npm.cmd run build
```

## Browser checks

Run browser check commands from `frontend`. Start an isolated Chrome process from the repository root. The checks use its debugging port and save results under `frontend/.ui-verification/`.

```powershell
$chrome = Join-Path $env:ProgramFiles 'Google/Chrome/Application/chrome.exe'
$browserProfile = Join-Path (Get-Location).Path 'frontend/.ui-verification/chrome-test-profile'
Start-Process -FilePath $chrome -ArgumentList @('--headless=new', '--remote-debugging-address=127.0.0.1', '--remote-debugging-port=19227', ('--user-data-dir="' + $browserProfile + '"'), 'about:blank') -WindowStyle Hidden
```

Start Vite in a separate terminal from `frontend`.

```powershell
$env:HARUHAY_API_TARGET = 'http://127.0.0.1:18081'
npm.cmd run dev -- --host 127.0.0.1 --port 15173 --strictPort
```

Set these values in the terminal you will run checks from.

```powershell
$env:UI_ORIGIN = 'http://127.0.0.1:15173'
$env:UI_DEBUG = 'http://127.0.0.1:19227'
```

Set `$env:UI_SKIP_SCREENSHOTS = '1'` to run the shared browser checks without saving screenshots.

### Mocked API checks

These run against Vite using mocked API responses in an isolated Chrome tab.

| Command | What it covers |
| --- | --- |
| `node tests/browser/mocked/check-room-drafts-ui.mjs` | Listing draft behavior and dialog interactions |
| `node tests/browser/mocked/check-signup-email-ui.mjs` | Sign-up feedback for different email delivery results |
| `node tests/browser/mocked/check-holding-fixes-ui.mjs` | Holding Station account switching, late responses, and release validation |
| `node tests/browser/mocked/check-workspace-navigation-ui.mjs` | Fast tab changes, browser history, slow refreshes, and expired sessions |

### Live checks

Start a disposable backend in a separate terminal from `haruhay-backend`. Use a fresh directory name for each new full run, and keep that same name through the visitor restart check.

```powershell
$testRun = 'target/test-browser-run'
$env:SPRING_DATASOURCE_URL = "jdbc:h2:file:./$testRun/haruhay;MODE=PostgreSQL;DATABASE_TO_LOWER=TRUE;DEFAULT_NULL_ORDERING=HIGH"
$env:SPRING_DATASOURCE_USERNAME = 'sa'
Remove-Item Env:SPRING_DATASOURCE_PASSWORD -ErrorAction SilentlyContinue
$env:SPRING_DATASOURCE_DRIVER_CLASS_NAME = 'org.h2.Driver'
$env:SERVER_ADDRESS = '127.0.0.1'
$env:SERVER_PORT = '18081'
$env:DEV_OWNER_EMAIL = 'owner@onboarding.test'
$env:DEV_OWNER_NAME = 'Browser Owner'
$env:DEV_OWNER_PASSWORD = 'Haruhay-fixture-owner42'
$env:HARUHAY_DEV_SAMPLE_DATA = 'false'
$env:HARUHAY_DELIVERY = 'local-file'
$env:HARUHAY_LOCAL_MAIL_DIR = "$testRun/mail"
$env:HARUHAY_VISITOR_PASS_KEY_FILE = "$testRun/visitor-pass.key"
Remove-Item Env:VISITOR_PASS_KEY -ErrorAction SilentlyContinue
$env:HARUHAY_BILLING_POSTING_CRON = '-'
$env:HARUHAY_ATTEMPT_LIMIT = '10000'
$env:SESSION_COOKIE_SECURE = 'false'
$env:FRONTEND_URL = 'http://127.0.0.1:15173'
.\mvnw.cmd spring-boot:run "-Dspring-boot.run.profiles=dev"
```

In the frontend check terminal, set the same disposable owner credentials and mail directory. Update `UI_MAIL_DIR` if you chose another run directory. Verification and reset messages appear as local files.

```powershell
$env:UI_OWNER_EMAIL = 'owner@onboarding.test'
$env:DEV_OWNER_PASSWORD = 'Haruhay-fixture-owner42'
$env:UI_MAIL_DIR = '..\haruhay-backend\target\test-browser-run\mail'
```

| Order | Command | What it covers |
| --- | --- | --- |
| 1 | `node tests/browser/registration/check-onboarding-ui.mjs` | Blank accounts, new property and room, resident sign-up, verification, approval, corrections, and rejection |
| 2 | `node tests/browser/registration/check-live-workspaces-ui.mjs` | All owner and resident tabs while activity is still empty, permissions, layout, and sign-out |
| 3 | `node tests/browser/workflows/check-visitor-qr-ui.mjs` | Resident requests, staff approval, anonymous guest passes, scanning and confirmation, checkout, and fallback |
| 4 | `node tests/browser/workflows/check-maintenance-ui.mjs` | Ticket creation, assignment, the technician workspace, and completion |
| 5 | `node tests/browser/workflows/check-live-payments-ui.mjs` | Reporting, verifying, and correcting payments, including receipts and reversals |
| 6 | `node tests/browser/workflows/check-live-tenancy-ui.mjs` | Transfers, profile edits, verified email changes, live access revocation, and owner access to final bills |
| 7 | `node tests/browser/workflows/check-ux-redesign-ui.mjs` | Desktop and narrow layouts across public, applicant, resident, and owner screens |
| 8 | `node tests/browser/registration/check-application-status-ui.mjs` | Applicant-only navigation, corrections, and the transition to the resident portal |
| 9 | `node tests/browser/registration/check-room-flow-ui.mjs` | Room pricing and disclosures, accepted terms, and revised offers |
| 10 | `node tests/browser/registration/check-approval-billing-ui.mjs` | Approved room agreement pricing, owner approval feedback, and billing |
| 11 | `node tests/browser/workflows/check-cross-workspace-ui.mjs` | Settings, export download, announcements, notification reads, support, Holding Station, access history, and password reset |
| 12 | `node tests/browser/workflows/check-visitor-restart-ui.mjs` | Pass recovery and logbook persistence after a backend restart |

Before step 12, stop the disposable Spring Boot process and start it again with the same database and visitor pass key. Keep the step 3 results in `frontend/.ui-verification/visitor-qr/results.json`.

These checks use local-file email and exercise QR workflows without physical hardware. To test actual scanning, manually use an authorized guard session and a real camera. Verify SMTP delivery separately with your email provider and test recipient.

## Dummy accounts for manual testing

A guest opens a private visit pass without an account. Create applicant and boarder accounts through sign-up, verification, and approval. The live browser checks create those accounts and their own scenario-specific staff. For manual checks, use the reusable staff accounts below on a separate run so the onboarding check can still start with empty records.

Start the disposable backend above with `$testRun = 'target/test-staff-fixtures'`. From a frontend terminal with `DEV_OWNER_PASSWORD` set to that backend's test owner password, run the seed script.

```powershell
$env:DEV_OWNER_PASSWORD = 'Haruhay-fixture-owner42'
node tests/browser/fixtures/seed-staff.mjs
```

The script uses the test owner on `127.0.0.1:18081`, creates **Haruhay Test House** if the owner has no property, and signs in as each fixture to check its role. On a repeat run it verifies the existing accounts. If there is more than one property, set `UI_FIXTURE_PROPERTY` to the exact test property name.

All three staff accounts use the test-only password `Haruhay-fixture-staff42`.

| Account | Use in manual checks | Landing page |
| --- | --- | --- |
| `guard@fixtures.example.test` | Scan and confirm visitor movements or record resident entry and exit | `/#/guard/logbook` |
| `review-guard@fixtures.example.test` | Verify visitor approval and decline with review permission | `/#/guard/logbook` |
| `technician@fixtures.example.test` | View and update jobs after an owner assigns a maintenance ticket | `/#/technician/jobs` |

For a manual cross-role walkthrough, sign in as `owner@onboarding.test`, add and publish a room in the fixture property, and approve a newly registered boarder there. Use separate browser profiles or a private window for the different accounts. Keep the disposable database if you want to use the same fixtures again. For a clean run, select a new directory under `target/`.

## Feature reference

- [Registration, approval, and local email](docs/registration.md)
- [Room listings and agreements](docs/rooms.md)
- [Visitor QR passes and logbook](docs/visitor-qr.md)
- [Maintenance](docs/maintenance.md)
- [Payments and receipts](docs/payments.md)
- [Frontend setup and workspaces](frontend/README.md)
- [Interface design and browser checks](docs/ui-ux.md)
