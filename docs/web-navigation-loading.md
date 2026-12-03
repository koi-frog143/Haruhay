# Haruhay web navigation and loading

A page or section change in the browser shows its destination skeleton for at least 500 ms when the destination is ready. If it needs to load data, the skeleton stays visible for at least 1,500 ms and until the required requests settle. A direct entry or hard refresh shows an initial loading state while the required data settles. The header and the verified workspace navigation stay available.

| Workspace | Routes and sections covered | Destination layout |
| --- | --- | --- |
| Public | Landing, room listings, room details | Editorial hero, listing grid, room and price details |
| Account | Sign in, sign up, email verification and email-change confirmation, password recovery and reset, application status and room terms | Account form, form and selected-room summary, record detail |
| Resident | Home, profile and agreement, billing, payment history and receipts, maintenance list, report and ticket, logbook, guest registration and access history, Holding Station, Community Board and notice, support threads | Dashboard, list, or detail according to the route |
| Owner | Overview, applications, residents and resident details, property and rooms, billing, approvals and receipts, maintenance and ticket details, visitor logbook and resident movements, Holding Station, announcements, support, settings | Dashboard, list, or detail according to the route |
| Guard and guests | Front-desk logbook and visit links, guest pass | Visit list and guest detail |
| Technician | Assigned jobs and job details | Job list and repair detail |
| Nested views | Holding records and walk-in inquiries, maintenance queues and history, visit queues, billing-center sections, owner settings sections and reports | Skeleton inside the selected results region or dialog |

Sign-out, session expiry, and tenancy revocation take effect immediately. The tenancy-ended route displays its protected status screen as soon as the account state is verified. Pending applications continue to use Application status.

Search, filters, live refresh, saves, and CSV actions keep their existing interaction feedback. Notifications and other dialogs show a skeleton if their first required request is still pending. Reduced-motion mode uses a static skeleton with the same duration.

The browser timing check is `frontend/tests/browser/mocked/check-timed-navigation-ui.mjs`. It measures the elapsed time from insertion to removal of the navigation skeleton and exercises cached and delayed navigation, keyboard controls, reduced motion, and Back/Forward at desktop and narrow web sizes.

[Editable Warm Editorial examples](https://www.figma.com/design/BrWLcw8zdtGPEEXgmSzRJ4/?node-id=274-3263)
