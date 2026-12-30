-- Old anonymous workspaces are preserved, never mapped by name to an account.
CREATE TABLE hn_accounts (
 account_id text PRIMARY KEY,
 login text NOT NULL UNIQUE,
 display_name text NOT NULL,
 role smallint NOT NULL CHECK(role BETWEEN 0 AND 3),
 status text NOT NULL CHECK(status IN ('pending','active','blocked')),
 salt text NOT NULL, verifier text NOT NULL, factor text, last_step bigint,
 recovery_hash text NOT NULL, patient_id text UNIQUE,
 dob date, sex text, portrait bytea,
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(role=0 OR factor IS NOT NULL)
);
CREATE TABLE hn_sessions (
 digest text PRIMARY KEY, account_id text REFERENCES hn_accounts ON DELETE CASCADE NOT NULL,
 expires_at timestamptz NOT NULL, seen_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX hn_session_owner ON hn_sessions(account_id);
CREATE TABLE hn_limits (
 bucket text PRIMARY KEY, attempts int NOT NULL, until_at timestamptz NOT NULL
);
CREATE TABLE hn_audit (
 id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY, actor text NOT NULL,
 event text NOT NULL, subject text, at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE hn_grants (
 staff_id text NOT NULL REFERENCES hn_accounts, patient text NOT NULL REFERENCES hn_accounts,
 qr_digest text NOT NULL, expires_at timestamptz NOT NULL, PRIMARY KEY(staff_id,patient)
);
REVOKE ALL ON hn_accounts,hn_sessions,hn_limits,hn_grants,hn_audit FROM PUBLIC;
