CREATE TABLE users (
  id integer GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 100),
  email text NOT NULL UNIQUE CHECK (email = lower(email) AND length(email) <= 254),
  role text NOT NULL CHECK (role IN ('employee','technician')),
  password_hash text,
  active boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE sessions (
  token_hash text PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX sessions_user_idx ON sessions(user_id);
CREATE TABLE account_tokens (
  token_hash text PRIMARY KEY,
  user_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  purpose text NOT NULL CHECK (purpose IN ('invite','reset')),
  expires_at timestamptz NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX account_tokens_user_idx ON account_tokens(user_id, purpose);
CREATE TABLE tickets (
  id integer GENERATED ALWAYS AS IDENTITY (START WITH 1001) PRIMARY KEY,
  reporter_id integer NOT NULL REFERENCES users(id),
  assigned_to_id integer REFERENCES users(id),
  title text NOT NULL CHECK (length(btrim(title)) BETWEEN 3 AND 120),
  description text NOT NULL CHECK (length(btrim(description)) BETWEEN 5 AND 3000),
  category text NOT NULL CHECK (category IN ('Hardware','Software','Network','Account Access','CCTV','Attendance / Access Control','Telephony','Other')),
  device_type text NOT NULL CHECK (device_type IN ('Windows laptop','MacBook','Desktop workstation','iPhone','Android phone','iPad / tablet','Printer / scanner','TV / monitor','CCTV camera / NVR','Fingerprint / attendance device','Network equipment','Software / account','Other')),
  location text NOT NULL DEFAULT '' CHECK (length(location) <= 100),
  status text NOT NULL DEFAULT 'open' CHECK (status IN ('open','in_progress','resolved')),
  priority text NOT NULL DEFAULT 'medium' CHECK (priority IN ('low','medium','high')),
  resolution text NOT NULL DEFAULT '' CHECK (length(resolution) <= 3000),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CHECK (status = 'open' OR assigned_to_id IS NOT NULL),
  CHECK ((status = 'resolved' AND length(btrim(resolution)) > 0) OR (status <> 'resolved' AND resolution = ''))
);
CREATE INDEX tickets_reporter_idx ON tickets(reporter_id, created_at DESC);
CREATE INDEX tickets_status_idx ON tickets(status, assigned_to_id);
CREATE TABLE attachments (
  id uuid PRIMARY KEY,
  ticket_id integer NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 200),
  mime_type text NOT NULL CHECK (mime_type IN ('image/png','image/jpeg','image/webp')),
  bytes bytea NOT NULL CHECK (octet_length(bytes) BETWEEN 1 AND 5242880)
);
CREATE INDEX attachments_ticket_idx ON attachments(ticket_id);
CREATE TABLE comments (
  id uuid PRIMARY KEY,
  ticket_id integer NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_id integer NOT NULL REFERENCES users(id),
  message text NOT NULL CHECK (length(btrim(message)) BETWEEN 1 AND 1000),
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX comments_ticket_idx ON comments(ticket_id, created_at);
CREATE TABLE ticket_activity (
  id uuid PRIMARY KEY,
  ticket_id integer NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  author_id integer NOT NULL REFERENCES users(id),
  kind text NOT NULL CHECK (kind IN ('created','assigned','status','priority','resolution','comment')),
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX activity_ticket_idx ON ticket_activity(ticket_id, created_at);
CREATE TABLE notifications (
  id uuid PRIMARY KEY,
  recipient_id integer NOT NULL REFERENCES users(id) ON DELETE CASCADE,
  ticket_id integer NOT NULL REFERENCES tickets(id) ON DELETE CASCADE,
  title text NOT NULL,
  message text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  read_at timestamptz
);
CREATE INDEX notifications_recipient_idx ON notifications(recipient_id, created_at DESC);
