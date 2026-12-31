ALTER TABLE users DROP CONSTRAINT users_role_check;
ALTER TABLE users ADD CONSTRAINT users_role_check CHECK (role IN ('employee','technician','administrator'));

ALTER TABLE account_activity
  ADD COLUMN reason text NOT NULL DEFAULT '',
  ADD COLUMN details jsonb NOT NULL DEFAULT '{}'::jsonb;

ALTER TABLE account_activity DROP CONSTRAINT account_activity_action_check;
ALTER TABLE account_activity ADD CONSTRAINT account_activity_action_check CHECK (
  action IN (
    'registered','approved','rejected','reopened','disabled','enabled',
    'activation_issued','activated','recovery_requested','recovery_issued',
    'recovery_completed','password_changed','administrator_bootstrapped',
    'it_role_changed','invited','invitation_issued'
  )
);

CREATE INDEX account_activity_created_idx ON account_activity(created_at DESC, id DESC);
CREATE INDEX account_activity_actor_idx ON account_activity(actor_id, created_at DESC);
CREATE INDEX account_activity_action_idx ON account_activity(action, created_at DESC);

CREATE FUNCTION prevent_account_activity_mutation() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  RAISE EXCEPTION 'account_activity records are immutable'
    USING ERRCODE = '42501';
END;
$$;

CREATE TRIGGER account_activity_immutable
BEFORE UPDATE OR DELETE ON account_activity
FOR EACH ROW EXECUTE FUNCTION prevent_account_activity_mutation();
