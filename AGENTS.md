# Local development preferences

- After requested changes, reset local test resident accounts and registration records, preserving the owner's account/password, properties and rooms. This is the user's standing preference for registration testing.
- Back up the local development database before each reset. Reset only the configured local test database; do not reset production, external databases or unrelated data. Stop the local backend before editing its H2 database.
- Keep the complete resident and admin UI backed by real account records. Keep test fixtures in disposable databases and mocked checks.
- Pending applicants see only Application status. After approval, show the complete resident portal and remove Application status from navigation.
