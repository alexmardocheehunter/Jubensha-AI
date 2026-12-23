-- ============================================================================
-- Jubensha IA — 0003 : temps réel (Broadcast privé déclenché depuis Postgres)
-- La base décide, le temps réel prévient (section 15).
-- ============================================================================

-- Politiques sur realtime.messages (la RLS y est déjà active sur Supabase :
-- ne PAS exécuter « alter table realtime.messages enable row level security »).
create policy "members read game channel"
on realtime.messages for select to authenticated
using (
  realtime.messages.extension in ('broadcast', 'presence')
  and (select realtime.topic()) like 'game:%'
  and private.is_game_member(split_part((select realtime.topic()), ':', 2)::uuid)
);

create policy "player reads own channel"
on realtime.messages for select to authenticated
using (
  realtime.messages.extension = 'broadcast'
  and (select realtime.topic()) like 'player:%'
  and private.owns_game_player(split_part((select realtime.topic()), ':', 2)::uuid)
);

-- Seul envoi autorisé côté client : publier sa présence.
create policy "members track presence"
on realtime.messages for insert to authenticated
with check (
  realtime.messages.extension = 'presence'
  and (select realtime.topic()) like 'game:%'
  and private.is_game_member(split_part((select realtime.topic()), ':', 2)::uuid)
);

-- Trigger d'envoi : charge utile nettoyée, jamais de secret dans le canal public.
-- Un événement privé ne diffuse qu'un signal « private_update » sur le canal du joueur.
create or replace function private.broadcast_game_event()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if new.visibility = 'public' then
    perform realtime.send(
      jsonb_build_object(
        'seq', new.seq,
        'type', new.type,
        'revision', new.revision,
        'payload', new.public_payload
      ),
      new.type,
      'game:' || new.game_id::text,
      true
    );
  else
    perform realtime.send(
      jsonb_build_object('seq', new.seq, 'type', 'private_update'),
      'private_update',
      'player:' || new.target_player_id::text,
      true
    );
  end if;
  return null;
end;
$$;

drop trigger if exists game_events_broadcast on public.game_events;
create trigger game_events_broadcast
after insert on public.game_events
for each row execute function private.broadcast_game_event();
