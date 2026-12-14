# Database

- `migrations/` creates the 17 tables and their privacy rules, one small file per change, run in order.
  Never change a migration that has already run on the real database; add a new one.
- `seed.sql` is generated from `catalog/*.yaml` by `pnpm catalog:seed`. Do not edit it by hand.
- `functions/` (from step 2) holds the server functions: the app's actions, the WhatsApp webhook,
  the queue worker and the 5-minute scheduler.

## Tables

| Group | Tables |
| --- | --- |
| People | households, members, cooks, links |
| Catalog | items, dishes, recipes, recipe_ingredients |
| Kitchen | current_stock, stock_changes |
| Meals and taste | meal_plans, suggestions_shown, taste_profile |
| Cook conversation | messages |
| Shopping and money | shopping_items, spend |
| Behind the scenes | due_tasks |

One small internal table, `private.join_attempts`, counts wrong house codes for the
"5 wrong tries an hour" limit. It is not reachable from the apps.

## Actions (the writes that need checks)

| Function | Who can call it |
| --- | --- |
| `create_household(name, username, eaters)` | anyone signed in; they become the admin |
| `request_join(code, username)` | anyone signed in; new usernames wait for approval, approved ones sign straight in (PoC) |
| `approve_member`, `remove_member`, `make_admin`, `reset_house_code` | the home's admin |
| `set_cook_link_status(link, active/paused/removed)` | the home's admin |
| `cook_request_join(phone, code, name)` | the WhatsApp bot only (server) |
| `cook_homes()` | a cook, from her web view: her active homes by name only |
| `record_stock_change(...)` | family members, active cooks allowed to edit stock, the server |
| `undo_stock_change(change)` | family members |
