-- A dish's ingredients now include its garnish and its masalas that run out (ginger garlic paste,
-- whole spices, mint, sambar powder...), each with its role. Before, only the main ingredients
-- were listed, so the dish page didn't show them and nobody checked them before cooking
-- (feedback, 21 Dec: "This needs other things like ginger garlic paste too"). Everyday masalas
-- that are always at home (salt, turmeric, oil...: items.assumed_present) still stay out of the
-- check and the shopping list. Garnish and masalas are named without an amount. Every caller (the family's facts, the cook's facts, the check and
-- the list) reads this one function, so they all change together.

create or replace function private.dish_ingredients(p_dish text, p_home_dish uuid)
returns jsonb language sql stable security definer set search_path = ''
as $$
  select case when p_dish is not null then
    coalesce((
      select jsonb_agg(jsonb_build_object('item_id', i.id, 'name', i.name, 'names', to_jsonb(i.names),
               'shelf', i.shelf, 'role', ri.role,
               -- Amounts only for the main ingredients: "a little dhaniya", not "50 g".
               'grams4', case when ri.role <> 'main' then null
                              else case ri.amount_kind when 'lot' then i.grams_lot when 'little' then i.grams_little
                                                       when 'count' then ri.amount_count * i.grams_piece end end,
               'piece_g', i.grams_piece,
               'counted', i.tracked_as = 'count')
             order by case ri.role when 'main' then 0 when 'garnish' then 1 else 2 end, i.shelf, i.name)
      from public.recipes r
      join public.recipe_ingredients ri on ri.recipe_id = r.id
      join public.items i on i.id = ri.item_id and not i.assumed_present
      where r.catalog_key = p_dish), '[]')
  else
    coalesce((
      select jsonb_agg(jsonb_build_object('item_id', x ->> 'item_id', 'name', x ->> 'name',
               'names', coalesce((select to_jsonb(i.names) from public.items i where i.id = x ->> 'item_id'), '[]'::jsonb)) order by ord)
      from public.home_dishes hd, jsonb_array_elements(hd.ingredients) with ordinality as e(x, ord)
      where hd.id = p_home_dish), '[]')
  end;
$$;
revoke execute on function private.dish_ingredients(text, uuid) from public, anon, authenticated;

-- Two catalog names had a comma inside brackets and were cut short ("Whole spices (elaichi").
update public.items set name = 'Whole spices (elaichi, laung, dalchini)' where id = 'whole_spices';
update public.items set name = 'Moong dal (green, split)' where id = 'chilka_moong';
