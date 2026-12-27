-- Each migration step runs in one transaction. Preserve the old state as a private archive.
SELECT pg_advisory_xact_lock(20270115, 4180);
-- migration-step
SET LOCAL lock_timeout = '30s';
-- migration-step
LOCK TABLE public.imec_2027_state IN ACCESS EXCLUSIVE MODE;
-- migration-step
CREATE TABLE public.imec_schema_migrations (
  version integer PRIMARY KEY CHECK (version > 0),
  applied_at timestamptz NOT NULL DEFAULT now()
);
-- migration-step
CREATE TABLE public.settings (
  id integer PRIMARY KEY CHECK (id = 1),
  staff_accounts_active boolean NOT NULL
);
-- migration-step
CREATE TABLE public.users (
  id uuid PRIMARY KEY,
  sort_order integer NOT NULL CHECK (sort_order >= 0),
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 120),
  username text NOT NULL CHECK (username ~ '^[a-zA-Z0-9_.@-]{3,80}$'),
  role text NOT NULL CHECK (role IN ('admin','session_handler','poster_evaluator')),
  password_hash text NOT NULL CHECK (length(password_hash) > 0),
  UNIQUE (id,role)
);
-- migration-step
CREATE UNIQUE INDEX users_username_unique ON public.users (lower(username));
-- migration-step
CREATE UNIQUE INDEX users_single_admin ON public.users (role) WHERE role='admin';
-- migration-step
CREATE TABLE public.paper_sessions (
  id uuid PRIMARY KEY,
  sort_order integer NOT NULL CHECK (sort_order >= 0),
  code text NOT NULL,
  title text NOT NULL,
  venue text NOT NULL,
  session_date date NOT NULL,
  start_time time NOT NULL,
  end_time time NOT NULL CHECK (end_time > start_time)
);
-- migration-step
CREATE UNIQUE INDEX paper_sessions_code_unique ON public.paper_sessions (lower(code));
-- migration-step
CREATE INDEX paper_sessions_schedule ON public.paper_sessions (session_date,start_time);
-- migration-step
CREATE TABLE public.papers (
  id uuid PRIMARY KEY,
  sort_order integer NOT NULL CHECK (sort_order >= 0),
  code text NOT NULL,
  title text NOT NULL,
  session_id uuid REFERENCES public.paper_sessions(id)
);
-- migration-step
CREATE UNIQUE INDEX papers_code_unique ON public.papers (lower(code));
-- migration-step
CREATE INDEX papers_session_idx ON public.papers (session_id);
-- migration-step
CREATE TABLE public.posters (
  id uuid PRIMARY KEY,
  sort_order integer NOT NULL CHECK (sort_order >= 0),
  code text NOT NULL,
  title text NOT NULL
);
-- migration-step
CREATE UNIQUE INDEX posters_code_unique ON public.posters (lower(code));
-- migration-step
CREATE TABLE public.session_handlers (
  session_id uuid NOT NULL REFERENCES public.paper_sessions(id),
  user_id uuid NOT NULL,
  sort_order integer NOT NULL CHECK (sort_order >= 0),
  required_role text GENERATED ALWAYS AS ('session_handler') STORED,
  PRIMARY KEY (session_id, user_id),
  FOREIGN KEY (user_id,required_role) REFERENCES public.users(id,role)
);
-- migration-step
CREATE INDEX session_handlers_user_idx ON public.session_handlers (user_id);
-- migration-step
CREATE TABLE public.paper_assignments (
  paper_id uuid NOT NULL REFERENCES public.papers(id),
  user_id uuid NOT NULL,
  sort_order integer NOT NULL CHECK (sort_order >= 0),
  required_role text GENERATED ALWAYS AS ('session_handler') STORED,
  PRIMARY KEY (paper_id, user_id),
  FOREIGN KEY (user_id,required_role) REFERENCES public.users(id,role)
);
-- migration-step
CREATE INDEX paper_assignments_user_idx ON public.paper_assignments (user_id);
-- migration-step
CREATE TABLE public.poster_assignments (
  poster_id uuid NOT NULL REFERENCES public.posters(id),
  user_id uuid NOT NULL,
  sort_order integer NOT NULL CHECK (sort_order >= 0),
  required_role text GENERATED ALWAYS AS ('poster_evaluator') STORED,
  PRIMARY KEY (poster_id, user_id),
  FOREIGN KEY (user_id,required_role) REFERENCES public.users(id,role)
);
-- migration-step
CREATE INDEX poster_assignments_user_idx ON public.poster_assignments (user_id);
-- migration-step
CREATE TABLE public.rubrics (
  stream text NOT NULL CHECK (stream IN ('paper','poster')),
  position integer NOT NULL CHECK (position BETWEEN 0 AND 14),
  name text NOT NULL,
  maximum numeric(7,2) NOT NULL CHECK (maximum > 0 AND maximum <= 1000),
  descriptions text[] CHECK (descriptions IS NULL OR cardinality(descriptions) = 5),
  PRIMARY KEY (stream,position)
);
-- migration-step
CREATE UNIQUE INDEX rubric_name_unique ON public.rubrics (stream,lower(name));
-- migration-step
CREATE TABLE public.paper_evaluations (
  id uuid PRIMARY KEY,
  sort_order integer NOT NULL CHECK (sort_order >= 0),
  item_id uuid NOT NULL REFERENCES public.papers(id),
  user_id uuid NOT NULL,
  required_role text GENERATED ALWAYS AS ('session_handler') STORED,
  remarks text NOT NULL CHECK (length(remarks) <= 1500),
  submitted_at timestamptz NOT NULL,
  UNIQUE (item_id,user_id),
  FOREIGN KEY (user_id,required_role) REFERENCES public.users(id,role)
);
-- migration-step
CREATE INDEX paper_evaluations_user_idx ON public.paper_evaluations (user_id);
-- migration-step
CREATE TABLE public.paper_evaluation_marks (
  evaluation_id uuid NOT NULL REFERENCES public.paper_evaluations(id),
  criterion_position integer NOT NULL CHECK (criterion_position BETWEEN 0 AND 14),
  marks numeric(8,4) NOT NULL CHECK (marks >= 0 AND marks <= 1000),
  PRIMARY KEY (evaluation_id,criterion_position)
);
-- migration-step
CREATE TABLE public.poster_evaluations (
  id uuid PRIMARY KEY,
  sort_order integer NOT NULL CHECK (sort_order >= 0),
  item_id uuid NOT NULL REFERENCES public.posters(id),
  user_id uuid NOT NULL,
  required_role text GENERATED ALWAYS AS ('poster_evaluator') STORED,
  remarks text NOT NULL CHECK (length(remarks) <= 1500),
  submitted_at timestamptz NOT NULL,
  UNIQUE (item_id,user_id),
  FOREIGN KEY (user_id,required_role) REFERENCES public.users(id,role),
  FOREIGN KEY (item_id,user_id) REFERENCES public.poster_assignments(poster_id,user_id)
);
-- migration-step
CREATE INDEX poster_evaluations_user_idx ON public.poster_evaluations (user_id);
-- migration-step
CREATE TABLE public.poster_evaluation_marks (
  evaluation_id uuid NOT NULL REFERENCES public.poster_evaluations(id),
  criterion_position integer NOT NULL CHECK (criterion_position BETWEEN 0 AND 14),
  marks numeric(8,4) NOT NULL CHECK (marks >= 0 AND marks <= 1000),
  PRIMARY KEY (evaluation_id,criterion_position)
);
-- migration-step
CREATE TABLE public.auth_sessions (
  hash text PRIMARY KEY CHECK (length(hash) = 64),
  user_id uuid NOT NULL REFERENCES public.users(id),
  csrf text NOT NULL,
  expires bigint NOT NULL
);
-- migration-step
CREATE INDEX auth_sessions_user_idx ON public.auth_sessions (user_id);
-- migration-step
CREATE INDEX auth_sessions_expiry_idx ON public.auth_sessions (expires);
-- migration-step
CREATE TABLE public.login_attempts (
  attempt_key text NOT NULL,
  attempt_time bigint NOT NULL,
  ordinal integer NOT NULL CHECK (ordinal >= 0),
  PRIMARY KEY (attempt_key,attempt_time,ordinal)
);
-- migration-step
CREATE INDEX login_attempts_time_idx ON public.login_attempts (attempt_time);
-- migration-step
DO $migration$
BEGIN
  IF (SELECT count(*) FROM public.imec_2027_state WHERE id=1) <> 1 THEN
    RAISE EXCEPTION 'Expected one legacy state row';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.imec_2027_state s
    CROSS JOIN LATERAL jsonb_array_elements(s.data->'scores') score
    WHERE score->>'kind' NOT IN ('paper','poster') OR score->>'kind' IS NULL
  ) THEN RAISE EXCEPTION 'Unexpected legacy evaluation stream'; END IF;
END $migration$;
-- migration-step
INSERT INTO public.settings (id,staff_accounts_active)
SELECT 1, COALESCE((data->>'staffAccountsActive')::boolean,false) FROM public.imec_2027_state;
-- migration-step
INSERT INTO public.users (id,sort_order,name,username,role,password_hash)
SELECT (v->>'id')::uuid,n-1,v->>'name',v->>'username',v->>'role',v->>'hash' FROM public.imec_2027_state s
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(s.data->'users','[]'::jsonb)) WITH ORDINALITY e(v,n);
-- migration-step
INSERT INTO public.paper_sessions (id,sort_order,code,title,venue,session_date,start_time,end_time)
SELECT (v->>'id')::uuid,n-1,v->>'code',v->>'title',v->>'venue',(v->>'date')::date,(v->>'startTime')::time,(v->>'endTime')::time FROM public.imec_2027_state s
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(s.data->'paperSessions','[]'::jsonb)) WITH ORDINALITY e(v,n);
-- migration-step
INSERT INTO public.papers (id,sort_order,code,title,session_id)
SELECT (v->>'id')::uuid,n-1,v->>'code',v->>'title',(v->>'sessionId')::uuid FROM public.imec_2027_state s
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(s.data->'papers','[]'::jsonb)) WITH ORDINALITY e(v,n);
-- migration-step
INSERT INTO public.posters (id,sort_order,code,title)
SELECT (v->>'id')::uuid,n-1,v->>'code',v->>'title' FROM public.imec_2027_state s
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(s.data->'posters','[]'::jsonb)) WITH ORDINALITY e(v,n);
-- migration-step
INSERT INTO public.session_handlers (session_id,user_id,sort_order)
SELECT (v->>'id')::uuid, u::uuid, n-1 FROM public.imec_2027_state s
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(s.data->'paperSessions','[]'::jsonb)) v
CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(v->'handlers','[]'::jsonb)) WITH ORDINALITY a(u,n);
-- migration-step
INSERT INTO public.paper_assignments (paper_id,user_id,sort_order)
SELECT (v->>'id')::uuid, u::uuid, n-1 FROM public.imec_2027_state s
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(s.data->'papers','[]'::jsonb)) v
CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(v->'chairs','[]'::jsonb)) WITH ORDINALITY a(u,n);
-- migration-step
INSERT INTO public.poster_assignments (poster_id,user_id,sort_order)
SELECT (v->>'id')::uuid, u::uuid, n-1 FROM public.imec_2027_state s
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(s.data->'posters','[]'::jsonb)) v
CROSS JOIN LATERAL jsonb_array_elements_text(COALESCE(v->'evaluators','[]'::jsonb)) WITH ORDINALITY a(u,n);
-- migration-step
INSERT INTO public.rubrics (stream,position,name,maximum,descriptions)
SELECT stream,n-1,v->>'name',(v->>'max')::numeric,
  CASE WHEN v ? 'descriptions' THEN ARRAY(SELECT jsonb_array_elements_text(v->'descriptions')) END
FROM public.imec_2027_state s
CROSS JOIN (VALUES ('paper'),('poster')) k(stream)
CROSS JOIN LATERAL jsonb_array_elements(s.data->'rubrics'->stream) WITH ORDINALITY e(v,n);
-- migration-step
INSERT INTO public.paper_evaluations (id,sort_order,item_id,user_id,remarks,submitted_at)
SELECT (v->>'id')::uuid,n-1,(v->>'item_id')::uuid,(v->>'user_id')::uuid,COALESCE(v->>'remarks',''),(v->>'submitted_at')::timestamptz
FROM public.imec_2027_state s
CROSS JOIN LATERAL jsonb_array_elements(s.data->'scores') WITH ORDINALITY e(v,n)
WHERE v->>'kind'='paper';
-- migration-step
INSERT INTO public.paper_evaluation_marks (evaluation_id,criterion_position,marks)
SELECT (v->>'id')::uuid,n-1,m::numeric
FROM public.imec_2027_state s
CROSS JOIN LATERAL jsonb_array_elements(s.data->'scores') v
CROSS JOIN LATERAL jsonb_array_elements_text(v->'marks') WITH ORDINALITY a(m,n)
WHERE v->>'kind'='paper';
-- migration-step
INSERT INTO public.poster_evaluations (id,sort_order,item_id,user_id,remarks,submitted_at)
SELECT (v->>'id')::uuid,n-1,(v->>'item_id')::uuid,(v->>'user_id')::uuid,COALESCE(v->>'remarks',''),(v->>'submitted_at')::timestamptz
FROM public.imec_2027_state s
CROSS JOIN LATERAL jsonb_array_elements(s.data->'scores') WITH ORDINALITY e(v,n)
WHERE v->>'kind'='poster';
-- migration-step
INSERT INTO public.poster_evaluation_marks (evaluation_id,criterion_position,marks)
SELECT (v->>'id')::uuid,n-1,m::numeric
FROM public.imec_2027_state s
CROSS JOIN LATERAL jsonb_array_elements(s.data->'scores') v
CROSS JOIN LATERAL jsonb_array_elements_text(v->'marks') WITH ORDINALITY a(m,n)
WHERE v->>'kind'='poster';
-- migration-step
INSERT INTO public.auth_sessions (hash,user_id,csrf,expires)
SELECT v->>'hash',(v->>'uid')::uuid,v->>'csrf',(v->>'expires')::bigint FROM public.imec_2027_state s
CROSS JOIN LATERAL jsonb_array_elements(COALESCE(s.data->'sessions','[]'::jsonb)) WITH ORDINALITY e(v,n);
-- migration-step
INSERT INTO public.login_attempts (attempt_key,attempt_time,ordinal)
SELECT v->>'key',(v->>'time')::bigint,row_number() OVER (PARTITION BY v->>'key',v->>'time' ORDER BY n)-1
FROM public.imec_2027_state s
CROSS JOIN LATERAL jsonb_array_elements(s.data->'attempts') WITH ORDINALITY e(v,n);
-- migration-step
CREATE SCHEMA imec_archive;
-- migration-step
REVOKE ALL ON SCHEMA imec_archive FROM PUBLIC;
-- migration-step
ALTER TABLE public.imec_2027_state SET SCHEMA imec_archive;
-- migration-step
CREATE VIEW public.imec_2027_state AS
SELECT 1 AS id, jsonb_build_object(
 'staffAccountsActive',(SELECT staff_accounts_active FROM public.settings WHERE id=1),
 'users',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name,'username',username,'role',role,'hash',password_hash) ORDER BY sort_order,id) FROM public.users),'[]'::jsonb),
 'paperSessions',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',s.id,'code',s.code,'title',s.title,'venue',s.venue,'date',to_char(s.session_date,'YYYY-MM-DD'),'startTime',to_char(s.start_time,'HH24:MI'),'endTime',to_char(s.end_time,'HH24:MI'),'handlers',COALESCE((SELECT jsonb_agg(user_id ORDER BY sort_order,user_id) FROM public.session_handlers h WHERE h.session_id=s.id),'[]'::jsonb)) ORDER BY s.sort_order,s.id) FROM public.paper_sessions s),'[]'::jsonb),
 'papers',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'code',p.code,'title',p.title,'chairs',COALESCE((SELECT jsonb_agg(user_id ORDER BY sort_order,user_id) FROM public.paper_assignments a WHERE a.paper_id=p.id),'[]'::jsonb)) || CASE WHEN p.session_id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('sessionId',p.session_id) END ORDER BY p.sort_order,p.id) FROM public.papers p),'[]'::jsonb),
 'posters',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'code',p.code,'title',p.title,'evaluators',COALESCE((SELECT jsonb_agg(user_id ORDER BY sort_order,user_id) FROM public.poster_assignments a WHERE a.poster_id=p.id),'[]'::jsonb)) ORDER BY p.sort_order,p.id) FROM public.posters p),'[]'::jsonb),
 'rubrics',(SELECT jsonb_object_agg(stream,criteria) FROM (SELECT stream,jsonb_agg(jsonb_build_object('name',name,'max',maximum) || CASE WHEN descriptions IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('descriptions',descriptions) END ORDER BY position) criteria FROM public.rubrics GROUP BY stream) r),
 'scores',COALESCE((SELECT jsonb_agg(score ORDER BY sort_order,id) FROM (
  SELECT e.id,e.sort_order,jsonb_build_object('id',e.id,'kind','paper','item_id',e.item_id,'user_id',e.user_id,'marks',(SELECT jsonb_agg(marks ORDER BY criterion_position) FROM public.paper_evaluation_marks m WHERE m.evaluation_id=e.id),'remarks',e.remarks,'submitted_at',to_char(e.submitted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) score FROM public.paper_evaluations e
  UNION ALL
  SELECT e.id,e.sort_order,jsonb_build_object('id',e.id,'kind','poster','item_id',e.item_id,'user_id',e.user_id,'marks',(SELECT jsonb_agg(marks ORDER BY criterion_position) FROM public.poster_evaluation_marks m WHERE m.evaluation_id=e.id),'remarks',e.remarks,'submitted_at',to_char(e.submitted_at AT TIME ZONE 'UTC','YYYY-MM-DD"T"HH24:MI:SS.MS"Z"')) score FROM public.poster_evaluations e
 ) all_scores),'[]'::jsonb),
 'sessions',COALESCE((SELECT jsonb_agg(jsonb_build_object('hash',hash,'uid',user_id,'csrf',csrf,'expires',expires) ORDER BY hash) FROM public.auth_sessions),'[]'::jsonb),
 'attempts',COALESCE((SELECT jsonb_agg(jsonb_build_object('key',attempt_key,'time',attempt_time) ORDER BY attempt_time,attempt_key,ordinal) FROM public.login_attempts),'[]'::jsonb)
) AS data;
-- migration-step
REVOKE ALL ON public.imec_2027_state FROM PUBLIC;
-- migration-step
DO $verify$
DECLARE old_data jsonb; new_data jsonb; field text;
BEGIN
  SELECT data INTO old_data FROM imec_archive.imec_2027_state WHERE id=1;
  SELECT data INTO new_data FROM public.imec_2027_state WHERE id=1;
  FOREACH field IN ARRAY ARRAY['users','paperSessions','papers','posters','scores','sessions','attempts'] LOOP
    IF jsonb_array_length(COALESCE(old_data->field,'[]'::jsonb)) <> jsonb_array_length(new_data->field)
      OR NOT (COALESCE(old_data->field,'[]'::jsonb) @> (new_data->field) AND (new_data->field) @> COALESCE(old_data->field,'[]'::jsonb)) THEN
      RAISE EXCEPTION 'Migration verification failed for %', field;
    END IF;
  END LOOP;
  IF ((old_data->'rubrics')->'paper') IS DISTINCT FROM ((new_data->'rubrics')->'paper') OR ((old_data->'rubrics')->'poster') IS DISTINCT FROM ((new_data->'rubrics')->'poster') OR COALESCE(old_data->'staffAccountsActive','false'::jsonb) IS DISTINCT FROM (new_data->'staffAccountsActive') THEN
    RAISE EXCEPTION 'Migration rubric or settings verification failed';
  END IF;
END $verify$;
-- migration-step
INSERT INTO public.imec_schema_migrations (version) VALUES (1);
