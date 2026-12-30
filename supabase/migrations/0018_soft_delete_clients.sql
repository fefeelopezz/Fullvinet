alter table public.profiles add column deleted_at timestamptz;

alter table public.profiles drop constraint profiles_phone_key;
create unique index profiles_phone_key on public.profiles (phone) where deleted_at is null;

create or replace function public.create_monthly_invoices() returns int
language sql security definer set search_path = '' as $$
  with ins as (
    insert into public.invoices (user_id, period, amount)
    select pr.id, date_trunc('month', now())::date, pl.price
    from public.profiles pr join public.plans pl on pl.id = pr.plan_id
    where pr.role = 'user' and pr.deleted_at is null and pr.payment_method is distinct from 'sin_cargo'
    on conflict (user_id, period) do nothing
    returning 1
  ) select count(*)::int from ins;
$$;
