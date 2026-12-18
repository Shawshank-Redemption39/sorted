-- Say out loud who may read which table.
--
-- Supabase used to let the app's signed-in role reach every new table in `public`, and left it to
-- the row rules to decide which rows. Since 30 October 2026 it no longer does: a new table can't be
-- reached at all until a migration grants it. Our migrations never said so, so on the live project
-- the app was refused at its very first read ("permission denied for table members").
--
-- What this grants, and no more:
--   - signed-in people (`authenticated`) may READ these tables. The row rules still decide which
--     rows: a person sees only their own home. Every write still goes through a checked function.
--   - `cooks` is left out on purpose: signed-in people may read only its id and phone columns,
--     granted in 20261220000900.
--   - the server (`service_role`) may read and write, as it always could.
--   - people who are not signed in (`anon`) get nothing.
grant select on
  public.households, public.members, public.links,
  public.items, public.dishes, public.recipes, public.recipe_ingredients,
  public.home_dishes, public.meals, public.meal_dishes, public.shopping_items,
  public.home_events, public.messages, public.cook_payments,
  public.dish_changes, public.dish_feedback, public.suggestions, public.suggestion_comments,
  public.week_approvals, public.meal_notes, public.cook_thanks,
  public.zepto_orders, public.zepto_cart_lines
  to authenticated;

grant select, insert, update, delete on all tables in schema public to service_role;
grant usage, select on all sequences in schema public to service_role;

revoke all on all tables in schema public from anon;
