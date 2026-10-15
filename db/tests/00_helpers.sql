-- Minimal assertion helpers (no extension needed). Every assertion prints "ok - <name>" or raises.
-- Each test file runs inside BEGIN ... ROLLBACK against a DISPOSABLE database, so tests never leak state.
CREATE SCHEMA IF NOT EXISTS test;

CREATE FUNCTION test.ok(p_name text, p_cond boolean) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_cond IS TRUE THEN RAISE NOTICE 'ok - %', p_name;
  ELSE RAISE EXCEPTION 'FAIL - %', p_name; END IF;
END $$;

CREATE FUNCTION test.eq(p_name text, p_actual anyelement, p_expected anyelement) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  IF p_actual IS NOT DISTINCT FROM p_expected THEN RAISE NOTICE 'ok - %', p_name;
  ELSE RAISE EXCEPTION 'FAIL - %: expected [%] got [%]', p_name, p_expected, p_actual; END IF;
END $$;

-- The statement MUST fail (optionally with a given SQLSTATE). It runs in a sub-transaction, so a rejected
-- write also proves it left nothing behind.
CREATE FUNCTION test.raises(p_name text, p_sql text, p_sqlstate text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE st text; msg text;
BEGIN
  BEGIN
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS st = RETURNED_SQLSTATE, msg = MESSAGE_TEXT;
    IF p_sqlstate IS NOT NULL AND st <> p_sqlstate THEN
      RAISE EXCEPTION 'FAIL - %: expected SQLSTATE % but got % (%)', p_name, p_sqlstate, st, msg;
    END IF;
    RAISE NOTICE 'ok - % [%] <- %', p_name, st, left(msg, 90);
    RETURN;
  END;
  RAISE EXCEPTION 'FAIL - %: statement succeeded but must be rejected', p_name;
END $$;

-- Statement must fail when run as a database role (privilege boundary).
CREATE FUNCTION test.raises_as(p_name text, p_role text, p_sql text, p_sqlstate text DEFAULT NULL) RETURNS void LANGUAGE plpgsql AS $$
DECLARE st text; msg text;
BEGIN
  BEGIN
    EXECUTE format('SET LOCAL ROLE %I', p_role);
    EXECUTE p_sql;
  EXCEPTION WHEN OTHERS THEN
    GET STACKED DIAGNOSTICS st = RETURNED_SQLSTATE, msg = MESSAGE_TEXT;
    RESET ROLE;
    IF p_sqlstate IS NOT NULL AND st <> p_sqlstate THEN
      RAISE EXCEPTION 'FAIL - %: expected SQLSTATE % but got % (%)', p_name, p_sqlstate, st, msg;
    END IF;
    RAISE NOTICE 'ok - % [%] <- %', p_name, st, left(msg, 90);
    RETURN;
  END;
  RESET ROLE;
  RAISE EXCEPTION 'FAIL - %: statement succeeded as % but must be rejected', p_name, p_role;
END $$;

-- Statement must succeed as a database role (the legitimate workflow still works).
CREATE FUNCTION test.works_as(p_name text, p_role text, p_sql text) RETURNS void LANGUAGE plpgsql AS $$
BEGIN
  EXECUTE format('SET LOCAL ROLE %I', p_role);
  EXECUTE p_sql;
  RESET ROLE;
  RAISE NOTICE 'ok - %', p_name;
EXCEPTION WHEN OTHERS THEN
  RESET ROLE;
  RAISE EXCEPTION 'FAIL - %: legitimate statement was rejected: %', p_name, SQLERRM;
END $$;

-- Deterministic clock for a test (owner only; rolled back with the test transaction).
CREATE FUNCTION test.set_clock(p_at timestamptz) RETURNS void LANGUAGE sql AS $$
  UPDATE ops.clock SET mode = 'fixed', fixed_at = p_at
$$;
