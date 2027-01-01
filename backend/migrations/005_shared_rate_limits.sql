CREATE TABLE rate_limit_counters (
  bucket_key text PRIMARY KEY,
  hits integer NOT NULL CHECK (hits >= 0),
  reset_at timestamptz NOT NULL
);

CREATE INDEX rate_limit_counters_reset_at_idx ON rate_limit_counters (reset_at);
