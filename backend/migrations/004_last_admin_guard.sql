CREATE FUNCTION protect_last_active_administrator() RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  IF OLD.role = 'administrator'
     AND OLD.active
     AND (NEW.role <> 'administrator' OR NOT NEW.active)
     AND NOT EXISTS (
       SELECT 1 FROM users
       WHERE role = 'administrator' AND active = true AND id <> OLD.id
     ) THEN
    RAISE EXCEPTION 'cannot remove the last active administrator'
      USING ERRCODE = '23514';
  END IF;
  RETURN NEW;
END;
$$;

CREATE TRIGGER users_last_active_administrator
BEFORE UPDATE OF role, active ON users
FOR EACH ROW EXECUTE FUNCTION protect_last_active_administrator();
