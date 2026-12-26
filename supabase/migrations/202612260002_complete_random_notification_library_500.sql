-- Complete the Kinetic Crew random notification library to 500 active entries.
insert into public.crew_promotion_content(content_key,content_type,body) values
('motivation_251','motivation','Find one detail to improve today, then give it your full attention.'),
('motivation_252','motivation','A crew becomes unforgettable when everyone brings their own spark.'),
('motivation_253','motivation','Keep the joy in the movement and the discipline in the practice.')
on conflict (content_key) do update set content_type=excluded.content_type,body=excluded.body,active=true;
