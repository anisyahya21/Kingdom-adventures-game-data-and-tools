DO $test$
DECLARE
  scope text := repeat('0',64);
  builds text[] := ARRAY[repeat('f',64),repeat('1',64),repeat('2',64)];
  a int[] := ARRAY[7000,7986,3000,2,238,389,386];
  s bigint[] := ARRAY[4,4,1,4,16,16,1,16,32,32,1,32,128,128,1,128];
  data jsonb;
BEGIN
  BEGIN
    INSERT INTO research.results(scenario,build,stats,rounds,updated_at)
    SELECT decode(scope,'hex'),decode(b,'hex'),a,s,now()-interval '10 years' FROM unnest(builds) AS b;
    SELECT jsonb_agg(to_jsonb(t)-'scenario') INTO data FROM research.next_pack() t WHERE t.scenario=scope;
    IF jsonb_array_length(data) IS DISTINCT FROM 3 THEN RAISE EXCEPTION 'export'; END IF;
    PERFORM research.save(scope,jsonb_build_array(jsonb_build_object('build',builds[3],'stats',a,'rounds',s||ARRAY[512,512,1,512]::bigint[])));
    IF research.retire(scope,data,repeat('a',64),repeat('b',40)) <> 2 THEN RAISE EXCEPTION 'retire'; END IF;
    IF (SELECT count(*) FROM research.lookup(scope,builds))<>1 THEN RAISE EXCEPTION 'preserve new'; END IF;
    IF (SELECT count(*) FROM research.packs_for(scope,ARRAY[-1]))<>1 THEN RAISE EXCEPTION 'archive lookup'; END IF;
    IF (SELECT count(*) FROM research.suggestions(scope,128))<>1 THEN RAISE EXCEPTION 'leaders'; END IF;
    IF research.retire(scope,data,repeat('a',64),repeat('b',40))<>0 THEN RAISE EXCEPTION 'idempotence'; END IF;
    RAISE EXCEPTION USING ERRCODE='ZT001';
  EXCEPTION WHEN SQLSTATE 'ZT001' THEN NULL;
  END;
END
$test$;
