CREATE FUNCTION protect_last_active_administrator() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  PERFORM pg_advisory_xact_lock(12732613);
  IF OLD.role = 'administrator'
     AND OLD.active
     AND (TG_OP = 'DELETE' OR NEW.role <> 'administrator' OR NOT NEW.active)
     AND NOT EXISTS (
       SELECT 1 FROM users
       WHERE role = 'administrator' AND active = true AND id <> OLD.id
     ) THEN
    RAISE EXCEPTION 'cannot remove the last active administrator'
      USING ERRCODE = '23514';
  END IF;
  IF TG_OP = 'DELETE' THEN
    RETURN OLD;
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER users_last_active_administrator
BEFORE UPDATE OF role, active OR DELETE ON users
FOR EACH ROW EXECUTE FUNCTION protect_last_active_administrator();
