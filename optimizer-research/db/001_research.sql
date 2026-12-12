-- Apply once to an empty optimizer database as owner. Provision optimizer_api first.
BEGIN;

CREATE SCHEMA research;

CREATE TABLE research.results (
  scenario bytea NOT NULL CHECK (octet_length(scenario) = 32),
  build bytea NOT NULL CHECK (octet_length(build) = 32),
  stats integer[] NOT NULL,
  rounds bigint[] NOT NULL,
  PRIMARY KEY (scenario, build)
);

CREATE INDEX targets_128 ON research.results (scenario, (rounds[13]) DESC, build)
 WHERE cardinality(rounds) >= 16;

CREATE INDEX targets_512 ON research.results (scenario, (rounds[17]) DESC, build)
 WHERE cardinality(rounds) = 20;

CREATE FUNCTION research.lookup(p_scenario text, p_builds text[])
RETURNS TABLE(build text, rounds bigint[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  SELECT encode(r.build,'hex'), r.rounds
  FROM research.results AS r
  WHERE r.scenario = decode(p_scenario,'hex')
    AND r.build IN (SELECT decode(k,'hex') FROM unnest(p_builds[1:128]) AS k)
  LIMIT 128
$$;

CREATE FUNCTION research.targets(p_scenario text, p_n integer)
RETURNS TABLE(stats integer[], total bigint, best bigint, wins bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = pg_catalog
AS $$
  (SELECT r.stats, r.rounds[13], r.rounds[15], r.rounds[16]
   FROM research.results r
   WHERE p_n = 128 AND r.scenario = decode(p_scenario,'hex') AND cardinality(r.rounds) >= 16
   ORDER BY r.rounds[13] DESC, r.build LIMIT 24)
  UNION ALL
  (SELECT r.stats, r.rounds[17], r.rounds[19], r.rounds[20]
   FROM research.results r
   WHERE p_n = 512 AND r.scenario = decode(p_scenario,'hex') AND cardinality(r.rounds) = 20
   ORDER BY r.rounds[17] DESC, r.build LIMIT 24)
$$;

CREATE FUNCTION research.save(p_scenario text, p_rows jsonb)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path = pg_catalog
AS $$
DECLARE
  item record;
  saved integer := 0;
  changed integer;
  i integer;
  n integer;
  total bigint;
  squares bigint;
  best bigint;
  wins bigint;
  prev_best bigint;
BEGIN
  IF p_scenario IS NULL OR p_scenario !~ '^[0-9a-f]{64}$'
     OR p_rows IS NULL OR jsonb_typeof(p_rows) <> 'array'
     OR jsonb_array_length(p_rows) NOT BETWEEN 1 AND 128
     OR octet_length(p_rows::text) > 131072 THEN
    RAISE EXCEPTION 'Invalid research batch' USING ERRCODE = '22023';
  END IF;

  -- Leave space for maintenance and in-flight requests. Reads remain available.
  IF pg_total_relation_size('research.results') >= 450 * 1024 * 1024 THEN
    RETURN -1;
  END IF;

  FOR item IN
    SELECT x.build, x.stats, x.rounds
    FROM jsonb_to_recordset(p_rows) AS x(build text, stats int[], rounds bigint[])
    ORDER BY x.build
  LOOP
    IF item.build IS NULL OR item.build !~ '^[0-9a-f]{64}$'
       OR item.stats IS NULL OR cardinality(item.stats) <> 7 OR array_ndims(item.stats) <> 1
       OR array_position(item.stats, NULL) IS NOT NULL OR 0 > ANY(item.stats)
       OR item.rounds IS NULL OR cardinality(item.rounds) NOT IN (12,16,20)
       OR array_ndims(item.rounds) <> 1 OR array_position(item.rounds, NULL) IS NOT NULL
       OR 0 > ANY(item.rounds) OR 9007199254740991 < ANY(item.rounds) THEN
      RAISE EXCEPTION 'Invalid research record' USING ERRCODE = '22023';
    END IF;

    -- Each block extends the previous fixed seed prefix. Validate only the new fights.
    FOR i IN 1..cardinality(item.rounds) BY 4 LOOP
      n := CASE i WHEN 1 THEN 4 WHEN 5 THEN 12 WHEN 9 THEN 16 WHEN 13 THEN 96 ELSE 384 END;
      total := item.rounds[i] - coalesce(item.rounds[i-4],0);
      squares := item.rounds[i+1] - coalesce(item.rounds[i-3],0);
      best := item.rounds[i+2];
      prev_best := coalesce(item.rounds[i-2],0);
      wins := item.rounds[i+3] - coalesce(item.rounds[i-1],0);
      IF wins NOT BETWEEN 0 AND n OR best < prev_best OR best > 16777214
         OR total NOT BETWEEN 0 AND n*best OR squares < total
         OR (best > prev_best AND (total < best OR squares < best*best))
         OR total::numeric*total > n::numeric*squares OR squares > total::numeric*best THEN
        RAISE EXCEPTION 'Inconsistent research totals' USING ERRCODE = '22023';
      END IF;
    END LOOP;

    INSERT INTO research.results AS r (scenario, build, stats, rounds)
    VALUES (decode(p_scenario,'hex'), decode(item.build,'hex'), item.stats, item.rounds)
    ON CONFLICT (scenario, build) DO UPDATE SET rounds = excluded.rounds
    WHERE cardinality(excluded.rounds) > cardinality(r.rounds)
      AND excluded.stats = r.stats
      AND excluded.rounds[1:cardinality(r.rounds)] = r.rounds;
    GET DIAGNOSTICS changed = ROW_COUNT;
    saved := saved + changed;
  END LOOP;
  RETURN saved;
END
$$;

REVOKE EXECUTE ON ALL FUNCTIONS IN SCHEMA research FROM PUBLIC;

GRANT USAGE ON SCHEMA research TO optimizer_api;

GRANT EXECUTE ON FUNCTION research.lookup(text,text[]), research.targets(text,integer), research.save(text,jsonb) TO optimizer_api;

COMMIT;
