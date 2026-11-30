# Haruhay frontend

The React and TypeScript frontend serves the public site and the applicant, resident, owner, guard, and technician workspaces. The [Haruhay test guide](../README.md) covers the test suites, disposable databases, and test staff logins.

## Run locally

Start Spring Boot using the [registration guide](../docs/registration.md). Then run these commands from `frontend/`.

```powershell
npm.cmd ci
npm.cmd run dev
```

Visit `http://localhost:5173`. Vite proxies `/api` to `http://localhost:8080` by default. Set `HARUHAY_API_TARGET` before starting Vite to use a different local backend.

| Route | Purpose |
| --- | --- |
| `/#/` | Public landing page |
| `/#/register?browse=1` | Browse live room listings and review terms before applying |
| `/#/login`, `/#/register`, `/#/forgot-password` | Sign-in, application, and password recovery |
| `/#/account/status` | Application progress and owner decisions |
| `/#/resident/dashboard` | Resident services for approved stays |
| `/#/admin/dashboard` | Owner workspace |
| `/#/guard/logbook` | Assigned guard workspace |
| `/#/technician/jobs` | Assigned maintenance jobs |
| `/#/front-desk/holding-station` | Saved Holding Station records for signed-in owners |

The app uses the signed-in account and server records for protected workspaces. Room listing drafts and payment channel preferences can use account-scoped browser storage.

Residents can add a nickname and a private JPEG or PNG profile picture under **My profile → Edit profile**. The nickname appears in the greeting and account menu. Agreements, receipts, and visitor verification use the account name. The notification bell shows unread activity and links to the affected record. [Canva mockups](https://canva.link/lveprs0w1r5lhub)

## Warm Editorial design

The shared palette lives in [base.css](src/shared/styles/base.css), and workspace patterns are in [HaruhayUI.css](src/shared/styles/HaruhayUI.css). The design uses local DM Sans for the interface and Instrument Serif Italic for the homepage headline. [Approved Figma page](https://www.figma.com/design/BrWLcw8zdtGPEEXgmSzRJ4/?node-id=174-34) · [Instrument Serif license](public/assets/landing/instrument-serif-OFL.txt)

The homepage uses the approved reference photograph by Firman Marek_Brew. The live room API supplies listing terms and availability. Room photo placeholders appear until property records can supply actual room images. [Reference photograph](https://www.pexels.com/photo/modern-bedroom-with-cozy-interior-design-35236646/) · [Pexels license](https://www.pexels.com/license/)

## Source layout

| Files | Where to find them |
| --- | --- |
| React entry point and route handling | [`src/main.tsx`](src/main.tsx) and [`src/app/`](src/app) |
| Screens, feature styles, APIs, and data helpers | [`src/features/`](src/features), grouped by workflow |
| Live sign-in, registration, and password recovery | [`src/features/auth/`](src/features/auth) |
| Shared components, stylesheet, and browser storage | [`src/shared/`](src/shared) |
| Artwork maps and local media | The maps live with [auth](src/features/auth/auth-artwork.json), [landing](src/features/landing/landing-artwork.json), and [owner](src/features/owner/admin-artwork.json). Their assets are in [`public/assets/`](public/assets), including the brand artwork and DM Sans with its license. |
| Project configuration | [`package.json`](package.json), [`tsconfig.json`](tsconfig.json), [`vite.config.ts`](vite.config.ts), and [`eslint.config.js`](eslint.config.js) |

## Checks

```powershell
npm.cmd run lint
npm.cmd run build
```

Run `npm.cmd run preview` to serve the production bundle locally with the configured backend. The [test guide](../README.md#browser-checks) describes the Vite and Chrome setup for browser automation.

## Holding Station and visitor logbook

Residents see their held items and pickup history. Owners can record a parcel, assign a shelf, handle walk-in inquiries, and release or archive records. Release requires checking the presented ID and confirming receipt. Parcel caches are scoped to the signed-in account and reject responses from earlier sessions.

The [visitor QR guide](../docs/visitor-qr.md) covers guest passes, staff review, check-in and checkout, and scanner fallback.
