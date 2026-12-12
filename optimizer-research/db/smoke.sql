-- Run as optimizer_api on an empty test branch. All fixtures roll back.
DO $test$
DECLARE
  scenario text := repeat('a',64);
  key1 text := repeat('b',64);
  stats int[] := ARRAY[7000,7986,3000,2,238,389,386];
  -- Synthetic fixtures, one chest and one win per fight.
  a bigint[] := ARRAY[4,4,1,4,16,16,1,16,32,32,1,32];
  b bigint[] := a || ARRAY[128,128,1,128]::bigint[];
  c bigint[] := b || ARRAY[512,512,1,512]::bigint[];
  row1 jsonb := jsonb_build_object('build',key1,'stats',stats,'rounds',a);
  batch jsonb;
  got bigint[];
BEGIN
  BEGIN
    IF research.save(scenario,jsonb_build_array(row1)) <> 1 THEN RAISE EXCEPTION 'new'; END IF;
    IF research.save(scenario,jsonb_build_array(row1)) <> 0 THEN RAISE EXCEPTION 'duplicate'; END IF;
    IF EXISTS (SELECT 1 FROM research.lookup(repeat('c',64),ARRAY[key1])) THEN RAISE EXCEPTION 'scope'; END IF;
    IF research.save(scenario,jsonb_build_array(row1 || jsonb_build_object('rounds',b))) <> 1 THEN RAISE EXCEPTION 'extend128'; END IF;
    IF research.save(scenario,jsonb_build_array(row1)) <> 0 THEN RAISE EXCEPTION 'downgrade'; END IF;
    IF research.save(scenario,jsonb_build_array(row1 || jsonb_build_object('rounds',array_fill(0,ARRAY[20])))) <> 0 THEN RAISE EXCEPTION 'conflict'; END IF;
    IF research.save(scenario,jsonb_build_array(row1 || jsonb_build_object('rounds',c))) <> 1 THEN RAISE EXCEPTION 'extend512'; END IF;
    SELECT rounds INTO got FROM research.lookup(scenario,ARRAY[key1,key1]);
    IF got IS DISTINCT FROM c THEN RAISE EXCEPTION 'rounds lost'; END IF;
    IF (SELECT total FROM research.targets(scenario,128)) IS DISTINCT FROM 128::bigint
       OR (SELECT total FROM research.targets(scenario,512)) IS DISTINCT FROM 512::bigint THEN
      RAISE EXCEPTION 'target scores';
    END IF;
    BEGIN
      PERFORM research.save(scenario,jsonb_build_array(row1 || jsonb_build_object('rounds',a || ARRAY[128,128,1,132]::bigint[])));
      RAISE EXCEPTION 'accepted impossible wins';
    EXCEPTION WHEN invalid_parameter_value THEN NULL;
    END;
    SELECT jsonb_agg(row1 || jsonb_build_object('build',lpad(to_hex(i),64,'0'),'rounds',b))
      INTO batch FROM generate_series(1,128) i;
    IF research.save(scenario,batch) <> 128 THEN RAISE EXCEPTION 'batch'; END IF;
    IF (SELECT count(*) FROM research.lookup(scenario,ARRAY(SELECT lpad(to_hex(i),64,'0') FROM generate_series(1,128) i))) <> 128 THEN
      RAISE EXCEPTION 'batch lookup';
    END IF;
    IF (SELECT count(*) FROM research.targets(scenario,128)) <> 24 THEN RAISE EXCEPTION 'unbounded targets'; END IF;
    BEGIN
      PERFORM research.save(scenario,batch || jsonb_build_array(row1));
      RAISE EXCEPTION 'oversize accepted';
    EXCEPTION WHEN invalid_parameter_value THEN NULL;
    END;
    RAISE EXCEPTION USING ERRCODE = 'ZT001', MESSAGE = 'roll back fixtures';
  EXCEPTION WHEN SQLSTATE 'ZT001' THEN NULL;
  END;
  IF EXISTS (SELECT 1 FROM research.lookup(scenario,ARRAY[key1])) THEN RAISE EXCEPTION 'fixture leak'; END IF;
END
$test$;
