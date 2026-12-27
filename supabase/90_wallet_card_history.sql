-- Keep wallet recharge codes available in the admin history after refresh.
-- Hashes remain the redemption lookup; encrypted codes are only returned by
-- SECURITY DEFINER functions to authenticated admins.
-- Run after 27_wallet_card_use_limits.sql.

create extension if not exists pgcrypto with schema extensions;

alter table public.wallet_recharge_cards
  add column if not exists code_ciphertext bytea;

comment on column public.wallet_recharge_cards.code_ciphertext is
  'Encrypted code for admin-only recharge card history; code_hash remains the redemption index.';
create index if not exists wallet_recharge_cards_history_idx
  on public.wallet_recharge_cards (created_at desc, id desc);

do $$
begin
  if not exists (
    select 1 from vault.secrets where name = 'eduhelp_wallet_card_encryption_key'
  ) then
    perform vault.create_secret(
      encode(extensions.gen_random_bytes(32), 'hex'),
      'eduhelp_wallet_card_encryption_key',
      'Encryption key for admin-only wallet recharge card history'
    );
  end if;
end;
$$;

drop function if exists public.admin_generate_wallet_cards(numeric, integer, integer);
create function public.admin_generate_wallet_cards(
  p_amount numeric,
  p_count integer,
  p_max_uses integer default 1
)
returns table(generated_code text, card_amount numeric, max_uses integer)
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_bytes bytea;
  v_number bigint;
  v_code text;
  v_index integer;
  v_card_index integer;
  v_key text;
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_amount is null or p_amount <= 0 or p_amount > 20000 or p_amount <> round(p_amount, 2) then
    raise exception 'bad amount' using errcode = '22023';
  end if;
  if p_count is null or p_count < 1 or p_count > 500 then
    raise exception 'bad count' using errcode = '22023';
  end if;
  if p_max_uses is null or p_max_uses < 1 or p_max_uses > 500 then
    raise exception 'bad max uses' using errcode = '22023';
  end if;

  select decrypted_secret into v_key
    from vault.decrypted_secrets
   where name = 'eduhelp_wallet_card_encryption_key'
   limit 1;
  if v_key is null or length(v_key) < 32 then
    raise exception 'wallet card encryption key unavailable' using errcode = '55000';
  end if;

  for v_card_index in 1..p_count loop
    loop
      v_bytes := extensions.gen_random_bytes(7);
      v_number := 0;
      for v_index in 0..6 loop
        v_number := v_number * 256 + get_byte(v_bytes, v_index);
      end loop;
      v_code := lpad((v_number % 100000000000)::text, 11, '0');

      insert into public.wallet_recharge_cards (code_hash, code_ciphertext, amount, max_uses, created_by)
      values (
        extensions.digest(v_code, 'sha256'),
        extensions.pgp_sym_encrypt(v_code, v_key, 'cipher-algo=aes256'),
        p_amount,
        p_max_uses,
        auth.uid()
      )
      on conflict (code_hash) do nothing;

      if found then
        generated_code := v_code;
        card_amount := p_amount;
        max_uses := p_max_uses;
        return next;
        exit;
      end if;
    end loop;
  end loop;
end;
$$;

create or replace function public.admin_list_wallet_cards(p_limit integer default 50, p_offset integer default 0)
returns table(
  card_id uuid,
  generated_code text,
  card_amount numeric,
  max_uses integer,
  used_count integer,
  created_at timestamptz
)
language plpgsql security definer set search_path = public, extensions, pg_temp as $$
declare
  v_key text;
begin
  if not public.is_admin() then
    raise exception 'not allowed' using errcode = '42501';
  end if;
  if p_limit is null or p_limit < 1 or p_limit > 100 or p_offset is null or p_offset < 0 then
    raise exception 'bad pagination' using errcode = '22023';
  end if;

  select decrypted_secret into v_key
    from vault.decrypted_secrets
   where name = 'eduhelp_wallet_card_encryption_key'
   limit 1;
  if v_key is null or length(v_key) < 32 then
    raise exception 'wallet card encryption key unavailable' using errcode = '55000';
  end if;

  return query
    select c.id,
           case when c.code_ciphertext is null then null
                else extensions.pgp_sym_decrypt(c.code_ciphertext, v_key) end,
           c.amount,
           c.max_uses,
           c.used_count,
           c.created_at
      from public.wallet_recharge_cards c
     order by c.created_at desc, c.id desc
     limit p_limit offset p_offset;
end;
$$;

revoke all on function public.admin_generate_wallet_cards(numeric, integer, integer) from public, anon;
revoke all on function public.admin_list_wallet_cards(integer, integer) from public, anon;
grant execute on function public.admin_generate_wallet_cards(numeric, integer, integer) to authenticated;
grant execute on function public.admin_list_wallet_cards(integer, integer) to authenticated;
