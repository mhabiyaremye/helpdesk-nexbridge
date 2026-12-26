ALTER TABLE users ADD COLUMN account_state text NOT NULL DEFAULT 'approved';
UPDATE users SET account_state='disabled' WHERE NOT active;
ALTER TABLE users ADD CONSTRAINT users_account_state_check CHECK (account_state IN ('pending','approved','rejected','disabled'));
ALTER TABLE users ADD CONSTRAINT users_account_active_check CHECK (active = (account_state='approved'));
ALTER TABLE users ADD CONSTRAINT users_pending_employee_check CHECK (account_state NOT IN ('pending','rejected') OR role='employee');
ALTER TABLE users ADD COLUMN account_updated_at timestamptz NOT NULL DEFAULT now();

CREATE TABLE recovery_requests (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id),
  state text NOT NULL DEFAULT 'pending' CHECK (state IN ('pending','issued','completed','cancelled')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  handled_by integer REFERENCES users(id)
);
CREATE UNIQUE INDEX recovery_requests_one_pending ON recovery_requests(user_id) WHERE state='pending';
CREATE INDEX recovery_requests_user_idx ON recovery_requests(user_id, created_at DESC);
CREATE TABLE account_activity (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id),
  actor_id integer REFERENCES users(id),
  action text NOT NULL CHECK (action IN ('registered','approved','rejected','reopened','disabled','enabled','activation_issued','activated','recovery_requested','recovery_issued','recovery_completed','password_changed')),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX account_activity_user_idx ON account_activity(user_id,created_at DESC);
