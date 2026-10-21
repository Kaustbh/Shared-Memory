begin;

alter table public.users
  drop column if exists password_hash,
  drop column if exists auth_provider,
  drop column if exists auth_provider_user_id;

drop table if exists public.user_sessions cascade;

create or replace function public.handle_new_auth_user()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public
as $$
begin
  insert into public.users (id, email, plan, created_at, updated_at)
  values (new.id, new.email, 'free', now(), now())
  on conflict (id) do update
    set email = excluded.email,
        updated_at = now();
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert or update on auth.users
  for each row execute function public.handle_new_auth_user();

alter table public.users enable row level security;
drop policy if exists users_select_own on public.users;
drop policy if exists users_insert_own on public.users;
drop policy if exists users_update_own on public.users;
drop policy if exists users_delete_own on public.users;
create policy users_select_own on public.users for select using (id = auth.uid());
create policy users_insert_own on public.users for insert with check (id = auth.uid());
create policy users_update_own on public.users for update using (id = auth.uid()) with check (id = auth.uid());
create policy users_delete_own on public.users for delete using (id = auth.uid());

alter table public.memory_threads enable row level security;
drop policy if exists memory_threads_select_own on public.memory_threads;
drop policy if exists memory_threads_insert_own on public.memory_threads;
drop policy if exists memory_threads_update_own on public.memory_threads;
drop policy if exists memory_threads_delete_own on public.memory_threads;
create policy memory_threads_select_own on public.memory_threads
  for select using (user_id = auth.uid());
create policy memory_threads_insert_own on public.memory_threads
  for insert with check (user_id = auth.uid());
create policy memory_threads_update_own on public.memory_threads
  for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy memory_threads_delete_own on public.memory_threads
  for delete using (user_id = auth.uid());

alter table public.thread_source_links enable row level security;
drop policy if exists thread_source_links_select_own on public.thread_source_links;
drop policy if exists thread_source_links_insert_own on public.thread_source_links;
drop policy if exists thread_source_links_update_own on public.thread_source_links;
drop policy if exists thread_source_links_delete_own on public.thread_source_links;
create policy thread_source_links_select_own on public.thread_source_links
  for select using (
    exists (
      select 1
      from public.memory_threads mt
      where mt.id = thread_id
        and mt.user_id = auth.uid()
    )
  );
create policy thread_source_links_insert_own on public.thread_source_links
  for insert with check (
    exists (
      select 1
      from public.memory_threads mt
      where mt.id = thread_id
        and mt.user_id = auth.uid()
    )
  );
create policy thread_source_links_update_own on public.thread_source_links
  for update using (
    exists (
      select 1
      from public.memory_threads mt
      where mt.id = thread_id
        and mt.user_id = auth.uid()
    )
  ) with check (
    exists (
      select 1
      from public.memory_threads mt
      where mt.id = thread_id
        and mt.user_id = auth.uid()
    )
  );
create policy thread_source_links_delete_own on public.thread_source_links
  for delete using (
    exists (
      select 1
      from public.memory_threads mt
      where mt.id = thread_id
        and mt.user_id = auth.uid()
    )
  );

alter table public.chat_turns enable row level security;
drop policy if exists chat_turns_select_own on public.chat_turns;
drop policy if exists chat_turns_insert_own on public.chat_turns;
drop policy if exists chat_turns_update_own on public.chat_turns;
drop policy if exists chat_turns_delete_own on public.chat_turns;
create policy chat_turns_select_own on public.chat_turns for select to authenticated using (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.memory_threads mt
    where mt.id = thread_id and mt.user_id = (select auth.uid())
  )
);
create policy chat_turns_insert_own on public.chat_turns for insert to authenticated with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.memory_threads mt
    where mt.id = thread_id and mt.user_id = (select auth.uid())
  )
);
create policy chat_turns_update_own on public.chat_turns for update to authenticated using (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.memory_threads mt
    where mt.id = thread_id and mt.user_id = (select auth.uid())
  )
) with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.memory_threads mt
    where mt.id = thread_id and mt.user_id = (select auth.uid())
  )
);
create policy chat_turns_delete_own on public.chat_turns for delete to authenticated using (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.memory_threads mt
    where mt.id = thread_id and mt.user_id = (select auth.uid())
  )
);

alter table public.thread_summaries enable row level security;
drop policy if exists thread_summaries_select_own on public.thread_summaries;
drop policy if exists thread_summaries_insert_own on public.thread_summaries;
drop policy if exists thread_summaries_update_own on public.thread_summaries;
drop policy if exists thread_summaries_delete_own on public.thread_summaries;
create policy thread_summaries_select_own on public.thread_summaries
  for select using (
    exists (
      select 1
      from public.memory_threads mt
      where mt.id = thread_id
        and mt.user_id = auth.uid()
    )
  );
create policy thread_summaries_insert_own on public.thread_summaries
  for insert with check (
    exists (
      select 1
      from public.memory_threads mt
      where mt.id = thread_id
        and mt.user_id = auth.uid()
    )
  );
create policy thread_summaries_update_own on public.thread_summaries
  for update using (
    exists (
      select 1
      from public.memory_threads mt
      where mt.id = thread_id
        and mt.user_id = auth.uid()
    )
  ) with check (
    exists (
      select 1
      from public.memory_threads mt
      where mt.id = thread_id
        and mt.user_id = auth.uid()
    )
  );
create policy thread_summaries_delete_own on public.thread_summaries
  for delete using (
    exists (
      select 1
      from public.memory_threads mt
      where mt.id = thread_id
        and mt.user_id = auth.uid()
    )
  );

alter table public.manual_selections enable row level security;
drop policy if exists manual_selections_select_own on public.manual_selections;
drop policy if exists manual_selections_insert_own on public.manual_selections;
drop policy if exists manual_selections_update_own on public.manual_selections;
drop policy if exists manual_selections_delete_own on public.manual_selections;
create policy manual_selections_select_own on public.manual_selections for select to authenticated using (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.memory_threads mt
    where mt.id = thread_id and mt.user_id = (select auth.uid())
  )
);
create policy manual_selections_insert_own on public.manual_selections for insert to authenticated with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.memory_threads mt
    where mt.id = thread_id and mt.user_id = (select auth.uid())
  )
);
create policy manual_selections_update_own on public.manual_selections for update to authenticated using (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.memory_threads mt
    where mt.id = thread_id and mt.user_id = (select auth.uid())
  )
) with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.memory_threads mt
    where mt.id = thread_id and mt.user_id = (select auth.uid())
  )
);
create policy manual_selections_delete_own on public.manual_selections for delete to authenticated using (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.memory_threads mt
    where mt.id = thread_id and mt.user_id = (select auth.uid())
  )
);

alter table public.atomic_memories enable row level security;
drop index if exists public.ix_atomic_memories_thread_last_updated_id;
create index if not exists ix_atomic_memories_thread_first_seen_id
  on public.atomic_memories (thread_id, first_seen_at desc, id desc);
drop policy if exists atomic_memories_select_own on public.atomic_memories;
drop policy if exists atomic_memories_insert_own on public.atomic_memories;
drop policy if exists atomic_memories_update_own on public.atomic_memories;
drop policy if exists atomic_memories_delete_own on public.atomic_memories;
create policy atomic_memories_select_own on public.atomic_memories for select to authenticated using (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.memory_threads mt
    where mt.id = thread_id and mt.user_id = (select auth.uid())
  )
);
create policy atomic_memories_insert_own on public.atomic_memories for insert to authenticated with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.memory_threads mt
    where mt.id = thread_id and mt.user_id = (select auth.uid())
  )
);
create policy atomic_memories_update_own on public.atomic_memories for update to authenticated using (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.memory_threads mt
    where mt.id = thread_id and mt.user_id = (select auth.uid())
  )
) with check (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.memory_threads mt
    where mt.id = thread_id and mt.user_id = (select auth.uid())
  )
);
create policy atomic_memories_delete_own on public.atomic_memories for delete to authenticated using (
  user_id = (select auth.uid())
  and exists (
    select 1 from public.memory_threads mt
    where mt.id = thread_id and mt.user_id = (select auth.uid())
  )
);

alter table public.memory_evidence enable row level security;
drop policy if exists memory_evidence_select_own on public.memory_evidence;
drop policy if exists memory_evidence_insert_own on public.memory_evidence;
drop policy if exists memory_evidence_update_own on public.memory_evidence;
drop policy if exists memory_evidence_delete_own on public.memory_evidence;
create policy memory_evidence_select_own on public.memory_evidence
  for select using (
    exists (
      select 1
      from public.atomic_memories am
      join public.memory_threads mt on mt.id = am.thread_id
      where am.id = memory_id
        and mt.user_id = auth.uid()
    )
  );
create policy memory_evidence_insert_own on public.memory_evidence
  for insert with check (
    exists (
      select 1
      from public.atomic_memories am
      join public.memory_threads mt on mt.id = am.thread_id
      where am.id = memory_id
        and mt.user_id = auth.uid()
    )
  );
create policy memory_evidence_update_own on public.memory_evidence
  for update using (
    exists (
      select 1
      from public.atomic_memories am
      join public.memory_threads mt on mt.id = am.thread_id
      where am.id = memory_id
        and mt.user_id = auth.uid()
    )
  ) with check (
    exists (
      select 1
      from public.atomic_memories am
      join public.memory_threads mt on mt.id = am.thread_id
      where am.id = memory_id
        and mt.user_id = auth.uid()
    )
  );
create policy memory_evidence_delete_own on public.memory_evidence
  for delete using (
    exists (
      select 1
      from public.atomic_memories am
      join public.memory_threads mt on mt.id = am.thread_id
      where am.id = memory_id
        and mt.user_id = auth.uid()
    )
  );

alter table public.memory_embeddings enable row level security;
drop policy if exists memory_embeddings_select_own on public.memory_embeddings;
drop policy if exists memory_embeddings_insert_own on public.memory_embeddings;
drop policy if exists memory_embeddings_update_own on public.memory_embeddings;
drop policy if exists memory_embeddings_delete_own on public.memory_embeddings;
create policy memory_embeddings_select_own on public.memory_embeddings
  for select using (
    exists (
      select 1
      from public.atomic_memories am
      join public.memory_threads mt on mt.id = am.thread_id
      where am.id = memory_id
        and mt.user_id = auth.uid()
    )
  );
create policy memory_embeddings_insert_own on public.memory_embeddings
  for insert with check (
    exists (
      select 1
      from public.atomic_memories am
      join public.memory_threads mt on mt.id = am.thread_id
      where am.id = memory_id
        and mt.user_id = auth.uid()
    )
  );
create policy memory_embeddings_update_own on public.memory_embeddings
  for update using (
    exists (
      select 1
      from public.atomic_memories am
      join public.memory_threads mt on mt.id = am.thread_id
      where am.id = memory_id
        and mt.user_id = auth.uid()
    )
  ) with check (
    exists (
      select 1
      from public.atomic_memories am
      join public.memory_threads mt on mt.id = am.thread_id
      where am.id = memory_id
        and mt.user_id = auth.uid()
    )
  );
create policy memory_embeddings_delete_own on public.memory_embeddings
  for delete using (
    exists (
      select 1
      from public.atomic_memories am
      join public.memory_threads mt on mt.id = am.thread_id
      where am.id = memory_id
        and mt.user_id = auth.uid()
    )
  );

alter table public.processing_jobs enable row level security;
drop policy if exists processing_jobs_select_own on public.processing_jobs;
drop policy if exists processing_jobs_insert_own on public.processing_jobs;
drop policy if exists processing_jobs_update_own on public.processing_jobs;
drop policy if exists processing_jobs_delete_own on public.processing_jobs;
create policy processing_jobs_select_own on public.processing_jobs
  for select using (
    exists (
      select 1
      from public.memory_threads mt
      where processing_jobs.entity_type = 'memory_thread'
        and mt.id = processing_jobs.entity_id
        and mt.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.chat_turns ct
      join public.memory_threads mt on mt.id = ct.thread_id
      where processing_jobs.entity_type = 'chat_turn'
        and ct.id = processing_jobs.entity_id
        and mt.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.manual_selections ms
      join public.memory_threads mt on mt.id = ms.thread_id
      where processing_jobs.entity_type = 'manual_selection'
        and ms.id = processing_jobs.entity_id
        and mt.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.atomic_memories am
      join public.memory_threads mt on mt.id = am.thread_id
      where processing_jobs.entity_type = 'atomic_memory'
        and am.id = processing_jobs.entity_id
        and mt.user_id = auth.uid()
    )
  );
create policy processing_jobs_insert_own on public.processing_jobs
  for insert with check (
    exists (
      select 1
      from public.memory_threads mt
      where processing_jobs.entity_type = 'memory_thread'
        and mt.id = processing_jobs.entity_id
        and mt.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.chat_turns ct
      join public.memory_threads mt on mt.id = ct.thread_id
      where processing_jobs.entity_type = 'chat_turn'
        and ct.id = processing_jobs.entity_id
        and mt.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.manual_selections ms
      join public.memory_threads mt on mt.id = ms.thread_id
      where processing_jobs.entity_type = 'manual_selection'
        and ms.id = processing_jobs.entity_id
        and mt.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.atomic_memories am
      join public.memory_threads mt on mt.id = am.thread_id
      where processing_jobs.entity_type = 'atomic_memory'
        and am.id = processing_jobs.entity_id
        and mt.user_id = auth.uid()
    )
  );
create policy processing_jobs_update_own on public.processing_jobs
  for update using (
    exists (
      select 1
      from public.memory_threads mt
      where processing_jobs.entity_type = 'memory_thread'
        and mt.id = processing_jobs.entity_id
        and mt.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.chat_turns ct
      join public.memory_threads mt on mt.id = ct.thread_id
      where processing_jobs.entity_type = 'chat_turn'
        and ct.id = processing_jobs.entity_id
        and mt.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.manual_selections ms
      join public.memory_threads mt on mt.id = ms.thread_id
      where processing_jobs.entity_type = 'manual_selection'
        and ms.id = processing_jobs.entity_id
        and mt.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.atomic_memories am
      join public.memory_threads mt on mt.id = am.thread_id
      where processing_jobs.entity_type = 'atomic_memory'
        and am.id = processing_jobs.entity_id
        and mt.user_id = auth.uid()
    )
  ) with check (
    exists (
      select 1
      from public.memory_threads mt
      where processing_jobs.entity_type = 'memory_thread'
        and mt.id = processing_jobs.entity_id
        and mt.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.chat_turns ct
      join public.memory_threads mt on mt.id = ct.thread_id
      where processing_jobs.entity_type = 'chat_turn'
        and ct.id = processing_jobs.entity_id
        and mt.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.manual_selections ms
      join public.memory_threads mt on mt.id = ms.thread_id
      where processing_jobs.entity_type = 'manual_selection'
        and ms.id = processing_jobs.entity_id
        and mt.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.atomic_memories am
      join public.memory_threads mt on mt.id = am.thread_id
      where processing_jobs.entity_type = 'atomic_memory'
        and am.id = processing_jobs.entity_id
        and mt.user_id = auth.uid()
    )
  );
create policy processing_jobs_delete_own on public.processing_jobs
  for delete using (
    exists (
      select 1
      from public.memory_threads mt
      where processing_jobs.entity_type = 'memory_thread'
        and mt.id = processing_jobs.entity_id
        and mt.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.chat_turns ct
      join public.memory_threads mt on mt.id = ct.thread_id
      where processing_jobs.entity_type = 'chat_turn'
        and ct.id = processing_jobs.entity_id
        and mt.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.manual_selections ms
      join public.memory_threads mt on mt.id = ms.thread_id
      where processing_jobs.entity_type = 'manual_selection'
        and ms.id = processing_jobs.entity_id
        and mt.user_id = auth.uid()
    )
    or exists (
      select 1
      from public.atomic_memories am
      join public.memory_threads mt on mt.id = am.thread_id
      where processing_jobs.entity_type = 'atomic_memory'
        and am.id = processing_jobs.entity_id
        and mt.user_id = auth.uid()
    )
  );

alter table public.audit_logs enable row level security;
drop policy if exists audit_logs_select_own on public.audit_logs;
drop policy if exists audit_logs_insert_own on public.audit_logs;
drop policy if exists audit_logs_update_own on public.audit_logs;
drop policy if exists audit_logs_delete_own on public.audit_logs;
create policy audit_logs_select_own on public.audit_logs for select using (user_id = auth.uid());
create policy audit_logs_insert_own on public.audit_logs for insert with check (user_id = auth.uid());
create policy audit_logs_update_own on public.audit_logs for update using (user_id = auth.uid()) with check (user_id = auth.uid());
create policy audit_logs_delete_own on public.audit_logs for delete using (user_id = auth.uid());

-- The extension accesses application data only through FastAPI. Prevent the
-- publishable key from becoming an alternate write path through the Data API.
revoke all privileges on table
  public.users,
  public.memory_threads,
  public.thread_source_links,
  public.chat_turns,
  public.thread_summaries,
  public.manual_selections,
  public.atomic_memories,
  public.memory_evidence,
  public.memory_embeddings,
  public.processing_jobs,
  public.audit_logs
from anon, authenticated;

revoke execute on function public.handle_new_auth_user() from public;

commit;
