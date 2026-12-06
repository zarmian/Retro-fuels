-- Evaluate the role checks once per query, not once per row (Supabase performance advice).
alter policy "users read their own profile, the owner reads all" on public.user_profiles
  using (user_id = (select auth.uid()) or (select app.has_role('owner')));
alter policy "owner adds profiles" on public.user_profiles
  with check ((select app.has_role('owner')));
alter policy "owner changes profiles" on public.user_profiles
  using ((select app.has_role('owner'))) with check ((select app.has_role('owner')));
alter policy "owner reads the audit log" on public.audit_log
  using ((select app.has_role('owner')));

-- public.list_users() is callable by any signed-in user on purpose: it refuses everyone but the owner.
comment on function public.list_users() is 'Owner only: checks app.has_role(''owner'') and raises otherwise.';
