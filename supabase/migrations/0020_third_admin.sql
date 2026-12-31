alter table public.profiles drop constraint only_owner_is_admin;
alter table public.profiles add constraint only_owner_is_admin
  check (role <> 'admin' or email in ('canorigor10@gmail.com', 'orioncanor11@gmail.com', 'horiartz12355@gmail.com'));

insert into public.profiles (id, full_name, email, role)
select id, 'Felipe Lopez', email, 'admin' from auth.users where email = 'horiartz12355@gmail.com';
