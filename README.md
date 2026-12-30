# Hema Nexus

Mobile and desktop simulator with account-based check-in and reporting. See [the user manual](public/manual.html) for the complete workflow. Only fictional data is appropriate. There is no hardware ingestion, independent identity verification or clinical validation.

## Deployment

Netlify builds main on Node 24 with npm run build. Deploy the full project, including Netlify Functions and the PostgreSQL migrations in netlify/database/migrations. A static upload cannot run the API. Keep database credentials server-side. Free plan quotas apply.

1. In production, select Admin → Enroll owner. Set a unique passphrase, configure an authenticator and store the one-use recovery key privately.
2. Set HN_OWNER_ID in the production function environment to your non-secret enrollment ID and redeploy. This overrides the optional pin in server/owner.ts. Never use a password, authenticator secret or recovery key as this value. There is no default administrator. Protect both hosting and repository access with MFA.
3. Sign in with a fresh code. Independently verify the identity and username of each requester before granting or restoring access. Each hospital or centre account has an isolated workspace.
4. Test with a fictional patient in a separate browser session. Check QR + PIN, linked publication, report download and sign-out.

## Data and security

The backend checks sessions, roles, record ownership and consent. Secure HttpOnly cookies identify server sessions with a 30-minute idle timeout and an eight-hour maximum. Authentication uses salted scrypt, encrypted TOTP seeds, throttling and single-use recovery keys. QR cards persist until replaced or revoked. A five-minute single-use PIN shares published history and opens a ten-minute window to start one visit. Downloads from a linked visit include the current patient photo and details. The consent check is manual.

PostgreSQL stores accounts, sessions, grants, throttles, audit events, workspace state, reports and visits. The owner dashboard lists accounts, visits, reports, results and activity. Do not expose backing tables or connection strings. Earlier anonymous workspaces are retained separately and never assigned to new users by matching a name. Sign-out does not erase records. No automatic account deletion or backup policy is implemented. Review data retention, access policies, hosting configuration, independent security assessment and clinical requirements before any real-world use.

Netlify Database is sufficient. The optional older directory mirror stays off unless explicitly configured with a server-only Supabase destination and secret. Leave it disabled for this deployment. Never expose keys through frontend environment variables.

## Development

Use Node 24 and npm ci. Run npm run dev on localhost using disposable data. PostgreSQL-compatible PGlite applies migrations under .local-data/postgres. For local owner testing only, set the local enrollment ID in server/owner.ts and revert the test ID before deploying. Use npm test for isolated integration tests and npm run build for type checking and bundling.
