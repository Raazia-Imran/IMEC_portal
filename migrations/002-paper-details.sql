-- Additive migration; existing papers, scores and assignments remain unchanged.
ALTER TABLE public.papers
  ADD COLUMN authors text NOT NULL DEFAULT '' CHECK (length(authors) <= 500),
  ADD COLUMN presenter_name text NOT NULL DEFAULT '' CHECK (length(presenter_name) <= 150),
  ADD COLUMN affiliation text NOT NULL DEFAULT '' CHECK (length(affiliation) <= 300),
  ADD COLUMN contact_phone text NOT NULL DEFAULT '' CHECK (contact_phone = '' OR contact_phone ~ '^\+[1-9][0-9]{7,14}$'),
  ADD COLUMN contact_email text NOT NULL DEFAULT '' CHECK (length(contact_email) <= 254);
-- migration-step
CREATE OR REPLACE VIEW public.imec_2027_state AS
SELECT 1 AS id, jsonb_build_object(
 'staffAccountsActive',(SELECT staff_accounts_active FROM public.settings WHERE id=1),
 'users',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',id,'name',name,'username',username,'role',role,'hash',password_hash) ORDER BY sort_order,id) FROM public.users),'[]'::jsonb),
 'paperSessions',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',s.id,'code',s.code,'title',s.title,'venue',s.venue,'date',to_char(s.session_date,'YYYY-MM-DD'),'startTime',to_char(s.start_time,'HH24:MI'),'endTime',to_char(s.end_time,'HH24:MI'),'handlers',COALESCE((SELECT jsonb_agg(user_id ORDER BY sort_order,user_id) FROM public.session_handlers h WHERE h.session_id=s.id),'[]'::jsonb)) ORDER BY s.sort_order,s.id) FROM public.paper_sessions s),'[]'::jsonb),
 'papers',COALESCE((SELECT jsonb_agg(jsonb_build_object('id',p.id,'code',p.code,'title',p.title,'authors',p.authors,'presenter_name',p.presenter_name,'affiliation',p.affiliation,'contact_phone',p.contact_phone,'contact_email',p.contact_email,'chairs',COALESCE((SELECT jsonb_agg(user_id ORDER BY sort_order,user_id) FROM public.paper_assignments a WHERE a.paper_id=p.id),'[]'::jsonb)) || CASE WHEN p.session_id IS NULL THEN '{}'::jsonb ELSE jsonb_build_object('sessionId',p.session_id) END ORDER BY p.sort_order,p.id) FROM public.papers p),'[]'::jsonb),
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
INSERT INTO public.imec_schema_migrations (version) VALUES (2);
