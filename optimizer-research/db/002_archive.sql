BEGIN;

ALTER TABLE research.results ADD COLUMN updated_at timestamptz NOT NULL DEFAULT now();

CREATE FUNCTION research.touch() RETURNS trigger LANGUAGE plpgsql SET search_path = pg_catalog AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END $$;

CREATE TRIGGER result_updated BEFORE UPDATE ON research.results FOR EACH ROW EXECUTE FUNCTION research.touch();

CREATE INDEX archive_queue ON research.results (updated_at);

CREATE TABLE research.packs (
  scenario bytea NOT NULL,
  digest text PRIMARY KEY CHECK (digest ~ '^[0-9a-f]{64}$'),
  revision text NOT NULL CHECK (revision ~ '^[0-9a-f]{40}$'),
  prefixes int[] NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX pack_scope ON research.packs(scenario);

CREATE TABLE research.best (
  scenario bytea NOT NULL,
  build bytea NOT NULL,
  stats int[] NOT NULL,
  rounds bigint[] NOT NULL,
  PRIMARY KEY(scenario,build)
);

CREATE FUNCTION research.next_pack() RETURNS TABLE(scenario text, build text, stats int[], rounds bigint[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT encode(r.scenario,'hex'),encode(r.build,'hex'),r.stats,r.rounds
  FROM research.results r
  WHERE r.updated_at < now() - interval '7 days' AND r.scenario = (
    SELECT s.scenario FROM research.results s
    WHERE s.updated_at < now() - interval '7 days' ORDER BY s.updated_at,s.scenario LIMIT 1
  ) ORDER BY r.updated_at, r.build LIMIT 2048
$$;

CREATE FUNCTION research.packs_for(p_scenario text, p_keys int[]) RETURNS TABLE(digest text, revision text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT p.digest,p.revision FROM research.packs p
 WHERE p.scenario = decode(p_scenario,'hex') AND p.prefixes && p_keys
 ORDER BY created_at DESC LIMIT 32
$$;

CREATE FUNCTION research.retire(p_scenario text, p_rows jsonb, p_digest text, p_revision text)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
  scope bytea := decode(p_scenario,'hex');
  qty int;
BEGIN
  -- Called only after byte verification of the committed pack at its immutable revision.
  IF jsonb_array_length(p_rows) NOT BETWEEN 1 AND 2048 OR octet_length(scope) <> 32 THEN
    RAISE EXCEPTION 'invalid pack';
  END IF;
  PERFORM pg_advisory_xact_lock(hashtext(p_scenario));
  IF EXISTS(SELECT 1 FROM research.packs WHERE digest=p_digest) THEN RETURN 0; END IF;
  WITH moved AS (
    DELETE FROM research.results r USING jsonb_to_recordset(p_rows) AS v(build text, stats int[], rounds bigint[])
    WHERE r.scenario=scope AND r.build=decode(v.build,'hex') AND r.rounds=v.rounds
      AND r.stats=v.stats AND r.updated_at < now() - interval '7 days'
    RETURNING r.build, r.stats, r.rounds
  ), leaders AS (
    INSERT INTO research.best AS b
    SELECT scope,build,stats,rounds FROM moved WHERE cardinality(rounds)>=16
    ON CONFLICT (scenario,build) DO UPDATE SET rounds=excluded.rounds, stats=excluded.stats
    WHERE cardinality(b.rounds)<cardinality(excluded.rounds)
  ), recorded AS (
    INSERT INTO research.packs(scenario,digest,revision,prefixes)
    SELECT scope,p_digest,p_revision,array_agg(('x'||left(encode(build,'hex'),8))::bit(32)::int)
    FROM moved HAVING count(*)>0 RETURNING cardinality(prefixes) AS n
  ) SELECT n INTO qty FROM recorded;
  DELETE FROM research.best b WHERE b.scenario=scope AND b.build NOT IN (
    (SELECT build FROM research.best WHERE scenario=scope ORDER BY rounds[13] DESC,build LIMIT 24)
    UNION
    (SELECT build FROM research.best WHERE scenario=scope AND cardinality(rounds)=20 ORDER BY rounds[17] DESC,build LIMIT 24)
  );
  RETURN coalesce(qty,0);
END $$;

CREATE FUNCTION research.suggestions(p_scenario text,p_n integer)
RETURNS TABLE(stats int[], total bigint, best bigint, wins bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
  SELECT DISTINCT x.stats,x.total,x.best,x.wins FROM (
    SELECT * FROM research.targets(p_scenario,p_n)
    UNION ALL
    SELECT b.stats, b.rounds[i], b.rounds[i+2], b.rounds[i+3] FROM research.best b
    CROSS JOIN (SELECT CASE p_n WHEN 128 THEN 13 WHEN 512 THEN 17 END AS i) z
    WHERE b.scenario=decode(p_scenario,'hex') AND b.rounds[i] IS NOT NULL
  ) x ORDER BY x.total DESC,x.best DESC,x.stats LIMIT 24
$$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA research FROM PUBLIC;

GRANT EXECUTE ON FUNCTION research.suggestions(text,integer), research.packs_for(text,int[]),research.next_pack(),research.retire(text,jsonb,text,text) TO optimizer_api;

COMMIT;
