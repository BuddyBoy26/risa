-- Sponsor Growth Center schema.
-- Source tables mirror the provided CampusFest 2025 sponsor dataset column-for-column.
-- They keep import-retry duplicates on purpose (row_id is our own surrogate key);
-- de-duplication and "latest version as of a date" happen in lib/metrics.ts and the v_* views.
-- Timestamps are stored as ISO-8601 text with the +05:30 offset, exactly as in the source.

CREATE TABLE IF NOT EXISTS event (
  event_name TEXT PRIMARY KEY,
  history_start TEXT, history_end TEXT,
  event_starts_at TEXT, event_ends_at TEXT,
  timezone TEXT, currency TEXT, fictional BOOLEAN
);

CREATE TABLE IF NOT EXISTS targets (
  target_version TEXT PRIMARY KEY,
  effective_at TEXT NOT NULL,
  qualified_brands_goal INTEGER NOT NULL,
  confirmed_partnerships_goal INTEGER NOT NULL
);

CREATE TABLE IF NOT EXISTS owners (
  owner_id TEXT PRIMARY KEY,
  owner_name TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS brands (
  brand_id TEXT PRIMARY KEY,
  brand_name TEXT NOT NULL,
  industry TEXT,
  owner_id TEXT, owner_name TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS contacts (
  contact_id TEXT PRIMARY KEY,
  contact_name TEXT, job_title TEXT,
  brand_id TEXT, brand_name TEXT,
  created_at TEXT
);

CREATE TABLE IF NOT EXISTS campaigns (
  sponsor_campaign_id TEXT PRIMARY KEY,
  campaign_name TEXT NOT NULL,
  channel TEXT, objective TEXT, audience TEXT,
  owner_id TEXT, owner_name TEXT,
  planned_start_at TEXT, planned_end_at TEXT, created_at TEXT
);

CREATE TABLE IF NOT EXISTS interactions (
  row_id SERIAL PRIMARY KEY,
  interaction_id TEXT NOT NULL,
  attempt_id TEXT, origin_interaction_id TEXT,
  brand_id TEXT, brand_name TEXT,
  contact_id TEXT, contact_name TEXT,
  sponsor_campaign_id TEXT, campaign_name TEXT,
  channel TEXT, event_type TEXT, outcome TEXT, summary TEXT,
  occurred_at TEXT NOT NULL,
  owner_id TEXT
);

CREATE TABLE IF NOT EXISTS qualification_history (
  row_id SERIAL PRIMARY KEY,
  history_id TEXT NOT NULL,
  brand_id TEXT, brand_name TEXT,
  qualification_status TEXT, reason TEXT,
  sponsor_campaign_id TEXT, source_campaign_name TEXT,
  effective_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS opportunities (
  opportunity_id TEXT PRIMARY KEY,
  opportunity_name TEXT,
  brand_id TEXT, brand_name TEXT,
  primary_contact_id TEXT, primary_contact_name TEXT,
  sponsor_campaign_id TEXT, originating_campaign_name TEXT,
  support_type TEXT,
  created_at TEXT
);

-- Full-state versions. Rows added from the app have source = 'app'.
CREATE TABLE IF NOT EXISTS opportunity_history (
  row_id SERIAL PRIMARY KEY,
  history_id TEXT NOT NULL,
  opportunity_id TEXT NOT NULL,
  opportunity_name TEXT, brand_id TEXT, brand_name TEXT,
  stage TEXT NOT NULL,
  proposed_value_inr INTEGER, confirmed_value_inr INTEGER,
  owner_id TEXT, owner_name TEXT,
  effective_at TEXT NOT NULL,
  source TEXT NOT NULL DEFAULT 'source',
  note TEXT
);

CREATE TABLE IF NOT EXISTS activations (
  activation_id TEXT PRIMARY KEY,
  brand_id TEXT, brand_name TEXT,
  opportunity_id TEXT, opportunity_name TEXT,
  attendee_campaign_id TEXT, attendee_campaign_name TEXT,
  activation_note TEXT, linked_at TEXT
);

-- ---------- App-owned tables (not in the source dataset) ----------

-- Budgets are SIMULATED assumptions; the source has no spend data.
CREATE TABLE IF NOT EXISTS campaign_budgets (
  sponsor_campaign_id TEXT PRIMARY KEY,
  budget_inr INTEGER NOT NULL,
  cost_basis TEXT,
  source TEXT NOT NULL DEFAULT 'simulated',
  updated_at TEXT
);

CREATE TABLE IF NOT EXISTS tasks (
  task_id SERIAL PRIMARY KEY,
  title TEXT NOT NULL,
  description TEXT,
  owner_id TEXT,
  due_date TEXT,
  status TEXT NOT NULL DEFAULT 'todo',      -- todo | in_progress | blocked | done
  priority TEXT NOT NULL DEFAULT 'medium',  -- high | medium | low
  linked_type TEXT,                         -- campaign | opportunity | brand
  linked_id TEXT,
  origin TEXT NOT NULL DEFAULT 'manual',    -- manual | copilot | seed
  created_at TEXT NOT NULL,
  updated_at TEXT NOT NULL
);

-- Cash actually received. The source only has "confirmed value", which is not bank receipt.
CREATE TABLE IF NOT EXISTS cash_receipts (
  receipt_id SERIAL PRIMARY KEY,
  opportunity_id TEXT NOT NULL,
  amount_inr INTEGER NOT NULL,
  received_on TEXT NOT NULL,                -- YYYY-MM-DD
  note TEXT,
  created_at TEXT NOT NULL
);

CREATE TABLE IF NOT EXISTS decisions (
  decision_id SERIAL PRIMARY KEY,
  sponsor_campaign_id TEXT,
  decision TEXT NOT NULL,                   -- scale | change | stop | hold
  rationale TEXT,
  evidence TEXT,
  decided_on TEXT NOT NULL,
  origin TEXT NOT NULL DEFAULT 'manual',
  created_at TEXT NOT NULL
);

-- De-duplicated views for ad-hoc read-only SQL (import retries removed).
CREATE OR REPLACE VIEW v_interactions AS
  SELECT DISTINCT ON (interaction_id) * FROM interactions ORDER BY interaction_id, row_id;
CREATE OR REPLACE VIEW v_qualification_history AS
  SELECT DISTINCT ON (history_id) * FROM qualification_history ORDER BY history_id, row_id;
CREATE OR REPLACE VIEW v_opportunity_history AS
  SELECT DISTINCT ON (history_id) * FROM opportunity_history ORDER BY history_id, row_id;

-- ---------- Accounts & audit ----------
-- Login accounts. A member is linked to an owner (T01..) and works on that owner's deals and tasks.
CREATE TABLE IF NOT EXISTS app_users (
  user_id SERIAL PRIMARY KEY,
  username TEXT NOT NULL UNIQUE,
  display_name TEXT NOT NULL,
  password_hash TEXT NOT NULL,              -- scrypt$<salt>$<hash>
  role TEXT NOT NULL CHECK (role IN ('admin', 'member')),
  owner_id TEXT,
  active BOOLEAN NOT NULL DEFAULT TRUE,
  created_at TEXT NOT NULL,
  last_login_at TEXT
);

-- Who made each app-side change (username). Added with IF NOT EXISTS so older databases upgrade in place.
ALTER TABLE tasks ADD COLUMN IF NOT EXISTS created_by TEXT;
ALTER TABLE cash_receipts ADD COLUMN IF NOT EXISTS created_by TEXT;
ALTER TABLE decisions ADD COLUMN IF NOT EXISTS created_by TEXT;
ALTER TABLE opportunity_history ADD COLUMN IF NOT EXISTS changed_by TEXT;
ALTER TABLE opportunity_history ADD COLUMN IF NOT EXISTS changed_at TEXT;
