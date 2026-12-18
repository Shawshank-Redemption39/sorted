-- Food estimates for the family: what an amount of each catalog item weighs and gives
-- (calories, protein, carbs, fat), so the dish screen can show grams for the people eating
-- and a plate's calories and cost, the "What we ate" screen can add up a week, and Money can
-- show a weekly food budget. All of it is shown as an estimate. The cook never sees any of it:
-- cook_facts() is not touched, and the budget lives on the home's own row.
--
-- The numbers come from catalog/nutrition.yaml (IFCT 2017, rounded); `pnpm catalog:seed`
-- writes the same updates into seed.sql for local and test databases.

alter table public.items
  add column kcal_100g numeric check (kcal_100g is null or kcal_100g >= 0),
  add column protein_100g numeric check (protein_100g is null or protein_100g >= 0),
  add column carbs_100g numeric check (carbs_100g is null or carbs_100g >= 0),
  add column fat_100g numeric check (fat_100g is null or fat_100g >= 0),
  add column grams_lot numeric check (grams_lot is null or grams_lot > 0),
  add column grams_little numeric check (grams_little is null or grams_little > 0),
  add column grams_piece numeric check (grams_piece is null or grams_piece > 0),
  add column grams_pack numeric check (grams_pack is null or grams_pack > 0),
  add column grams_masala numeric check (grams_masala is null or grams_masala > 0);
comment on column public.items.kcal_100g is 'Calories in 100 g edible portion (IFCT 2017, rounded). For estimates only.';
comment on column public.items.grams_lot is 'Grams of "a lot" of it in a recipe for 4 people.';

-- A home's weekly food budget, in rupees. Members read it with the rest of their home's row.
alter table public.households
  add column food_budget_week_inr int check (food_budget_week_inr is null or food_budget_week_inr between 100 and 500000);

create or replace function public.set_food_budget(p_household uuid, p_inr int)
returns void language plpgsql volatile security definer set search_path = ''
as $$
begin
  perform private.require_admin(p_household);
  if p_inr is not null and (p_inr < 100 or p_inr > 500000) then
    raise exception 'Enter a weekly amount between ₹100 and ₹5,00,000' using errcode = 'check_violation';
  end if;
  update public.households set food_budget_week_inr = p_inr where id = p_household;
end;
$$;
revoke execute on function public.set_food_budget(uuid, int) from public, anon;
grant execute on function public.set_food_budget(uuid, int) to authenticated, service_role;

-- The numbers.
update public.items set kcal_100g = 600, protein_100g = 20.8, carbs_100g = 19.7, fat_100g = 52, grams_lot = 100, grams_little = 25, grams_piece = null, grams_pack = 250, grams_masala = null where id = 'almonds';
update public.items set kcal_100g = 60, protein_100g = 0.3, carbs_100g = 13.9, fat_100g = 0.2, grams_lot = null, grams_little = null, grams_piece = 150, grams_pack = null, grams_masala = null where id = 'apple';
update public.items set kcal_100g = 340, protein_100g = 12.1, carbs_100g = 69.4, fat_100g = 1.7, grams_lot = 400, grams_little = 100, grams_piece = null, grams_pack = null, grams_masala = null where id = 'atta';
update public.items set kcal_100g = 360, protein_100g = 10.9, carbs_100g = 61.8, fat_100g = 5.4, grams_lot = 300, grams_little = 80, grams_piece = null, grams_pack = null, grams_masala = null where id = 'bajra_atta';
update public.items set kcal_100g = 0, protein_100g = 0, carbs_100g = 0, fat_100g = 0, grams_lot = null, grams_little = null, grams_piece = null, grams_pack = null, grams_masala = 1 where id = 'baking_soda';
update public.items set kcal_100g = 110, protein_100g = 1.2, carbs_100g = 27.2, fat_100g = 0.3, grams_lot = null, grams_little = null, grams_piece = 100, grams_pack = null, grams_masala = null where id = 'banana';
update public.items set kcal_100g = 45, protein_100g = 1.7, carbs_100g = 8.8, fat_100g = 0.1, grams_lot = 400, grams_little = 100, grams_piece = 150, grams_pack = null, grams_masala = null where id = 'beetroot';
update public.items set kcal_100g = 380, protein_100g = 20.8, carbs_100g = 57.8, fat_100g = 5.6, grams_lot = 200, grams_little = 50, grams_piece = null, grams_pack = null, grams_masala = null where id = 'besan';
update public.items set kcal_100g = 30, protein_100g = 1.4, carbs_100g = 4, fat_100g = 0.3, grams_lot = null, grams_little = null, grams_piece = 400, grams_pack = null, grams_masala = null where id = 'big_brinjal';
update public.items set kcal_100g = 25, protein_100g = 1.6, carbs_100g = 4.2, fat_100g = 0.2, grams_lot = 400, grams_little = 100, grams_piece = 100, grams_pack = null, grams_masala = null where id = 'bitter_gourd';
update public.items set kcal_100g = 15, protein_100g = 0.2, carbs_100g = 2.5, fat_100g = 0.1, grams_lot = 700, grams_little = 200, grams_piece = 700, grams_pack = null, grams_masala = null where id = 'bottle_gourd';
update public.items set kcal_100g = 265, protein_100g = 9, carbs_100g = 49, fat_100g = 3.2, grams_lot = null, grams_little = null, grams_piece = 400, grams_pack = 400, grams_masala = null where id = 'bread';
update public.items set kcal_100g = 30, protein_100g = 1.4, carbs_100g = 4, fat_100g = 0.3, grams_lot = 500, grams_little = 150, grams_piece = 80, grams_pack = null, grams_masala = null where id = 'brinjal';
update public.items set kcal_100g = 730, protein_100g = 0.5, carbs_100g = 0, fat_100g = 81, grams_lot = 50, grams_little = 15, grams_piece = null, grams_pack = 100, grams_masala = 15 where id = 'butter';
update public.items set kcal_100g = 15, protein_100g = 0.8, carbs_100g = 1.5, fat_100g = 0.6, grams_lot = 800, grams_little = 200, grams_piece = null, grams_pack = 200, grams_masala = null where id = 'buttermilk';
update public.items set kcal_100g = 25, protein_100g = 1.8, carbs_100g = 4.6, fat_100g = 0.1, grams_lot = 500, grams_little = 150, grams_piece = 500, grams_pack = null, grams_masala = null where id = 'cabbage';
update public.items set kcal_100g = 25, protein_100g = 1.3, carbs_100g = 4.3, fat_100g = 0.3, grams_lot = 300, grams_little = 100, grams_piece = 120, grams_pack = null, grams_masala = null where id = 'capsicum';
update public.items set kcal_100g = 40, protein_100g = 0.9, carbs_100g = 9, fat_100g = 0.2, grams_lot = 400, grams_little = 100, grams_piece = 80, grams_pack = null, grams_masala = null where id = 'carrot';
update public.items set kcal_100g = 590, protein_100g = 18.2, carbs_100g = 30.2, fat_100g = 46.9, grams_lot = 100, grams_little = 25, grams_piece = null, grams_pack = 250, grams_masala = null where id = 'cashew';
update public.items set kcal_100g = 30, protein_100g = 2.6, carbs_100g = 4, fat_100g = 0.4, grams_lot = 500, grams_little = 150, grams_piece = 500, grams_pack = null, grams_masala = null where id = 'cauliflower';
update public.items set kcal_100g = 360, protein_100g = 21, carbs_100g = 60, fat_100g = 5.3, grams_lot = 200, grams_little = 40, grams_piece = null, grams_pack = null, grams_masala = null where id = 'chana_dal';
update public.items set kcal_100g = 320, protein_100g = 20, carbs_100g = 4, fat_100g = 26, grams_lot = 100, grams_little = 40, grams_piece = null, grams_pack = 200, grams_masala = null where id = 'cheese';
update public.items set kcal_100g = 150, protein_100g = 19, carbs_100g = 0, fat_100g = 8, grams_lot = 750, grams_little = 250, grams_piece = null, grams_pack = null, grams_masala = null where id = 'chicken';
update public.items set kcal_100g = 335, protein_100g = 23.5, carbs_100g = 57, fat_100g = 1.3, grams_lot = 200, grams_little = 50, grams_piece = null, grams_pack = null, grams_masala = null where id = 'chilka_moong';
update public.items set kcal_100g = 40, protein_100g = 3.2, carbs_100g = 10.8, fat_100g = 0.4, grams_lot = 400, grams_little = 100, grams_piece = null, grams_pack = null, grams_masala = null where id = 'cluster_beans';
update public.items set kcal_100g = 400, protein_100g = 3.7, carbs_100g = 13, fat_100g = 40, grams_lot = 200, grams_little = 50, grams_piece = 150, grams_pack = null, grams_masala = null where id = 'coconut';
update public.items set kcal_100g = 900, protein_100g = 0, carbs_100g = 0, fat_100g = 100, grams_lot = 60, grams_little = 20, grams_piece = null, grams_pack = 460, grams_masala = 20 where id = 'coconut_oil';
update public.items set kcal_100g = 0, protein_100g = 0, carbs_100g = 0, fat_100g = 0, grams_lot = null, grams_little = null, grams_piece = null, grams_pack = null, grams_masala = 3 where id = 'coffee';
update public.items set kcal_100g = 100, protein_100g = 3, carbs_100g = 21.1, fat_100g = 0.1, grams_lot = 400, grams_little = 100, grams_piece = null, grams_pack = null, grams_masala = null where id = 'colocasia';
update public.items set kcal_100g = 900, protein_100g = 0, carbs_100g = 0, fat_100g = 100, grams_lot = 60, grams_little = 20, grams_piece = null, grams_pack = 920, grams_masala = 20 where id = 'cooking_oil';
update public.items set kcal_100g = 30, protein_100g = 3.3, carbs_100g = 4, fat_100g = 0.6, grams_lot = 50, grams_little = 15, grams_piece = null, grams_pack = 100, grams_masala = 10 where id = 'coriander_leaves';
update public.items set kcal_100g = 95, protein_100g = 3.4, carbs_100g = 20, fat_100g = 1.4, grams_lot = 250, grams_little = 80, grams_piece = null, grams_pack = 250, grams_masala = null where id = 'corn';
update public.items set kcal_100g = 15, protein_100g = 0.4, carbs_100g = 2.5, fat_100g = 0.1, grams_lot = 400, grams_little = 100, grams_piece = 200, grams_pack = null, grams_masala = null where id = 'cucumber';
update public.items set kcal_100g = 60, protein_100g = 3.1, carbs_100g = 4, fat_100g = 3.5, grams_lot = 400, grams_little = 100, grams_piece = null, grams_pack = 400, grams_masala = null where id = 'curd';
update public.items set kcal_100g = 100, protein_100g = 6.1, carbs_100g = 18.7, fat_100g = 1, grams_lot = 10, grams_little = 3, grams_piece = null, grams_pack = 30, grams_masala = 3 where id = 'curry_leaves';
update public.items set kcal_100g = 340, protein_100g = 11.8, carbs_100g = 69.4, fat_100g = 1.5, grams_lot = 200, grams_little = 50, grams_piece = null, grams_pack = null, grams_masala = null where id = 'dalia';
update public.items set kcal_100g = 660, protein_100g = 6.9, carbs_100g = 23.7, fat_100g = 64.5, grams_lot = 100, grams_little = 25, grams_piece = null, grams_pack = 200, grams_masala = 15 where id = 'desiccated_coconut';
update public.items set kcal_100g = 40, protein_100g = 3.5, carbs_100g = 7, fat_100g = 1, grams_lot = 150, grams_little = 30, grams_piece = null, grams_pack = 100, grams_masala = null where id = 'dill_leaves';
update public.items set kcal_100g = 150, protein_100g = 4, carbs_100g = 30, fat_100g = 0.8, grams_lot = 800, grams_little = 300, grams_piece = null, grams_pack = 1000, grams_masala = null where id = 'dosa_batter';
update public.items set kcal_100g = 40, protein_100g = 2.5, carbs_100g = 3.7, fat_100g = 0.1, grams_lot = null, grams_little = null, grams_piece = 60, grams_pack = null, grams_masala = null where id = 'drumstick';
update public.items set kcal_100g = 140, protein_100g = 12.5, carbs_100g = 0.8, fat_100g = 10, grams_lot = null, grams_little = null, grams_piece = 50, grams_pack = null, grams_masala = null where id = 'egg';
update public.items set kcal_100g = 45, protein_100g = 4.4, carbs_100g = 6, fat_100g = 0.9, grams_lot = 300, grams_little = 50, grams_piece = null, grams_pack = 200, grams_masala = null where id = 'fenugreek_leaves';
update public.items set kcal_100g = 110, protein_100g = 19, carbs_100g = 0, fat_100g = 3.5, grams_lot = 600, grams_little = 200, grams_piece = null, grams_pack = null, grams_masala = null where id = 'fish';
update public.items set kcal_100g = 30, protein_100g = 1.7, carbs_100g = 4.5, fat_100g = 0.1, grams_lot = 400, grams_little = 100, grams_piece = null, grams_pack = null, grams_masala = null where id = 'french_beans';
update public.items set kcal_100g = 200, protein_100g = 2, carbs_100g = 3.5, fat_100g = 20, grams_lot = 100, grams_little = 50, grams_piece = null, grams_pack = 250, grams_masala = null where id = 'fresh_cream';
update public.items set kcal_100g = 80, protein_100g = 5.4, carbs_100g = 14, fat_100g = 0.4, grams_lot = 250, grams_little = 80, grams_piece = null, grams_pack = 500, grams_masala = null where id = 'frozen_peas';
update public.items set kcal_100g = 145, protein_100g = 6.3, carbs_100g = 29.8, fat_100g = 0.1, grams_lot = 30, grams_little = 10, grams_piece = null, grams_pack = 100, grams_masala = 10 where id = 'garlic';
update public.items set kcal_100g = 900, protein_100g = 0, carbs_100g = 0, fat_100g = 100, grams_lot = 60, grams_little = 15, grams_piece = null, grams_pack = 455, grams_masala = 15 where id = 'ghee';
update public.items set kcal_100g = 60, protein_100g = 1.9, carbs_100g = 12.3, fat_100g = 0.7, grams_lot = 30, grams_little = 10, grams_piece = null, grams_pack = 100, grams_masala = 10 where id = 'ginger';
update public.items set kcal_100g = 100, protein_100g = 4, carbs_100g = 18, fat_100g = 1, grams_lot = 40, grams_little = 15, grams_piece = null, grams_pack = 200, grams_masala = 15 where id = 'ginger_garlic_paste';
update public.items set kcal_100g = 70, protein_100g = 0.7, carbs_100g = 16, fat_100g = 0.2, grams_lot = null, grams_little = null, grams_piece = null, grams_pack = 500, grams_masala = null where id = 'grapes';
update public.items set kcal_100g = 30, protein_100g = 2.9, carbs_100g = 3, fat_100g = 0.6, grams_lot = 20, grams_little = 6, grams_piece = null, grams_pack = 100, grams_masala = 6 where id = 'green_chilli';
update public.items set kcal_100g = 90, protein_100g = 7.2, carbs_100g = 14.4, fat_100g = 0.1, grams_lot = 250, grams_little = 80, grams_piece = null, grams_pack = null, grams_masala = null where id = 'green_peas';
update public.items set kcal_100g = 900, protein_100g = 0, carbs_100g = 0, fat_100g = 100, grams_lot = 60, grams_little = 20, grams_piece = null, grams_pack = 920, grams_masala = 20 where id = 'groundnut_oil';
update public.items set kcal_100g = 50, protein_100g = 2.5, carbs_100g = 11.2, fat_100g = 0.3, grams_lot = null, grams_little = null, grams_piece = 150, grams_pack = null, grams_masala = null where id = 'guava';
update public.items set kcal_100g = 300, protein_100g = 0.3, carbs_100g = 82, fat_100g = 0, grams_lot = null, grams_little = 20, grams_piece = null, grams_pack = 500, grams_masala = null where id = 'honey';
update public.items set kcal_100g = 345, protein_100g = 7, carbs_100g = 78.2, fat_100g = 0.5, grams_lot = 300, grams_little = 60, grams_piece = null, grams_pack = null, grams_masala = null where id = 'idli_rice';
update public.items set kcal_100g = 380, protein_100g = 0.4, carbs_100g = 95, fat_100g = 0.1, grams_lot = 60, grams_little = 15, grams_piece = null, grams_pack = null, grams_masala = 10 where id = 'jaggery';
update public.items set kcal_100g = 330, protein_100g = 10, carbs_100g = 67.7, fat_100g = 1.7, grams_lot = 300, grams_little = 80, grams_piece = null, grams_pack = null, grams_masala = null where id = 'jowar_atta';
update public.items set kcal_100g = 360, protein_100g = 19, carbs_100g = 61, fat_100g = 6, grams_lot = 250, grams_little = 60, grams_piece = null, grams_pack = null, grams_masala = null where id = 'kabuli_chana';
update public.items set kcal_100g = 340, protein_100g = 18, carbs_100g = 61, fat_100g = 5, grams_lot = 250, grams_little = 60, grams_piece = null, grams_pack = null, grams_masala = null where id = 'kala_chana';
update public.items set kcal_100g = 60, protein_100g = 1, carbs_100g = 14, fat_100g = 0.5, grams_lot = null, grams_little = 10, grams_piece = null, grams_pack = 100, grams_masala = 5 where id = 'kokum';
update public.items set kcal_100g = 55, protein_100g = 1, carbs_100g = 11.1, fat_100g = 0.9, grams_lot = null, grams_little = 20, grams_piece = 40, grams_pack = null, grams_masala = null where id = 'lemon';
update public.items set kcal_100g = 330, protein_100g = 22, carbs_100g = 55, fat_100g = 1.5, grams_lot = 200, grams_little = 50, grams_piece = null, grams_pack = null, grams_masala = null where id = 'lobia';
update public.items set kcal_100g = 350, protein_100g = 11, carbs_100g = 74.1, fat_100g = 0.9, grams_lot = 300, grams_little = 60, grams_piece = null, grams_pack = null, grams_masala = null where id = 'maida';
update public.items set kcal_100g = 340, protein_100g = 24.4, carbs_100g = 59, fat_100g = 0.7, grams_lot = 200, grams_little = 50, grams_piece = null, grams_pack = null, grams_masala = null where id = 'masoor_dal';
update public.items set kcal_100g = 330, protein_100g = 23, carbs_100g = 56, fat_100g = 1.1, grams_lot = 200, grams_little = 50, grams_piece = null, grams_pack = null, grams_masala = null where id = 'matki';
update public.items set kcal_100g = 58, protein_100g = 3.1, carbs_100g = 4.6, fat_100g = 3, grams_lot = 1000, grams_little = 200, grams_piece = 500, grams_pack = 500, grams_masala = null where id = 'milk';
update public.items set kcal_100g = 45, protein_100g = 4.8, carbs_100g = 5.8, fat_100g = 0.6, grams_lot = 40, grams_little = 10, grams_piece = null, grams_pack = 50, grams_masala = 10 where id = 'mint';
update public.items set kcal_100g = 340, protein_100g = 24, carbs_100g = 59, fat_100g = 1.2, grams_lot = 200, grams_little = 50, grams_piece = null, grams_pack = null, grams_masala = null where id = 'moong_dal';
update public.items set kcal_100g = 25, protein_100g = 3.1, carbs_100g = 4.3, fat_100g = 0.3, grams_lot = 400, grams_little = 100, grams_piece = null, grams_pack = 200, grams_masala = null where id = 'mushroom';
update public.items set kcal_100g = 30, protein_100g = 3, carbs_100g = 3.5, fat_100g = 0.6, grams_lot = 500, grams_little = 100, grams_piece = null, grams_pack = 250, grams_masala = null where id = 'mustard_greens';
update public.items set kcal_100g = 900, protein_100g = 0, carbs_100g = 0, fat_100g = 100, grams_lot = 60, grams_little = 20, grams_piece = null, grams_pack = 920, grams_masala = 20 where id = 'mustard_oil';
update public.items set kcal_100g = 190, protein_100g = 18.5, carbs_100g = 0, fat_100g = 13, grams_lot = 750, grams_little = 250, grams_piece = null, grams_pack = null, grams_masala = null where id = 'mutton';
update public.items set kcal_100g = 450, protein_100g = 9, carbs_100g = 60, fat_100g = 19, grams_lot = 280, grams_little = 70, grams_piece = 70, grams_pack = null, grams_masala = null where id = 'noodles';
update public.items set kcal_100g = 380, protein_100g = 13, carbs_100g = 66, fat_100g = 7, grams_lot = 160, grams_little = 40, grams_piece = null, grams_pack = null, grams_masala = null where id = 'oats';
update public.items set kcal_100g = 35, protein_100g = 1.9, carbs_100g = 6.4, fat_100g = 0.2, grams_lot = 500, grams_little = 150, grams_piece = null, grams_pack = null, grams_masala = null where id = 'okra';
update public.items set kcal_100g = 50, protein_100g = 1.2, carbs_100g = 11.1, fat_100g = 0.1, grams_lot = 300, grams_little = 50, grams_piece = 100, grams_pack = null, grams_masala = null where id = 'onion';
update public.items set kcal_100g = 45, protein_100g = 0.7, carbs_100g = 10, fat_100g = 0.2, grams_lot = null, grams_little = null, grams_piece = 150, grams_pack = null, grams_masala = null where id = 'orange';
update public.items set kcal_100g = 260, protein_100g = 18.3, carbs_100g = 6, fat_100g = 20, grams_lot = 250, grams_little = 100, grams_piece = null, grams_pack = 200, grams_masala = null where id = 'paneer';
update public.items set kcal_100g = 370, protein_100g = 25, carbs_100g = 60, fat_100g = 3, grams_lot = 60, grams_little = 20, grams_piece = null, grams_pack = 200, grams_masala = null where id = 'papad';
update public.items set kcal_100g = 35, protein_100g = 0.6, carbs_100g = 7.2, fat_100g = 0.1, grams_lot = null, grams_little = null, grams_piece = 1000, grams_pack = null, grams_masala = null where id = 'papaya';
update public.items set kcal_100g = 20, protein_100g = 2, carbs_100g = 2.2, fat_100g = 0.3, grams_lot = 400, grams_little = 100, grams_piece = null, grams_pack = null, grams_masala = null where id = 'parwal';
update public.items set kcal_100g = 360, protein_100g = 12.5, carbs_100g = 73, fat_100g = 1.5, grams_lot = 300, grams_little = 80, grams_piece = null, grams_pack = null, grams_masala = null where id = 'pasta';
update public.items set kcal_100g = 280, protein_100g = 8, carbs_100g = 52, fat_100g = 4, grams_lot = null, grams_little = null, grams_piece = 240, grams_pack = 240, grams_masala = null where id = 'pav';
update public.items set kcal_100g = 570, protein_100g = 25.3, carbs_100g = 16.1, fat_100g = 48, grams_lot = 100, grams_little = 30, grams_piece = null, grams_pack = 500, grams_masala = null where id = 'peanuts';
update public.items set kcal_100g = 200, protein_100g = 1.5, carbs_100g = 8, fat_100g = 18, grams_lot = null, grams_little = 20, grams_piece = null, grams_pack = 400, grams_masala = null where id = 'pickle';
update public.items set kcal_100g = 350, protein_100g = 6.6, carbs_100g = 77.3, fat_100g = 1.2, grams_lot = 250, grams_little = 60, grams_piece = null, grams_pack = null, grams_masala = null where id = 'poha';
update public.items set kcal_100g = 75, protein_100g = 1.6, carbs_100g = 14.5, fat_100g = 0.1, grams_lot = null, grams_little = null, grams_piece = 250, grams_pack = null, grams_masala = null where id = 'pomegranate';
update public.items set kcal_100g = 525, protein_100g = 18, carbs_100g = 28.1, fat_100g = 42, grams_lot = 60, grams_little = 10, grams_piece = null, grams_pack = 50, grams_masala = 5 where id = 'poppy_seeds';
update public.items set kcal_100g = 80, protein_100g = 1.6, carbs_100g = 17, fat_100g = 0.1, grams_lot = 600, grams_little = 150, grams_piece = 150, grams_pack = null, grams_masala = null where id = 'potato';
update public.items set kcal_100g = 90, protein_100g = 19, carbs_100g = 0.5, fat_100g = 1, grams_lot = 400, grams_little = 150, grams_piece = null, grams_pack = null, grams_masala = null where id = 'prawns';
update public.items set kcal_100g = 25, protein_100g = 1.4, carbs_100g = 4.6, fat_100g = 0.1, grams_lot = 500, grams_little = 150, grams_piece = null, grams_pack = null, grams_masala = null where id = 'pumpkin';
update public.items set kcal_100g = 20, protein_100g = 0.7, carbs_100g = 3.4, fat_100g = 0.1, grams_lot = 400, grams_little = 100, grams_piece = 200, grams_pack = null, grams_masala = null where id = 'radish';
update public.items set kcal_100g = 320, protein_100g = 7.2, carbs_100g = 66.8, fat_100g = 1.9, grams_lot = 250, grams_little = 60, grams_piece = null, grams_pack = null, grams_masala = null where id = 'ragi_flour';
update public.items set kcal_100g = 300, protein_100g = 3.1, carbs_100g = 74, fat_100g = 0.3, grams_lot = 60, grams_little = 20, grams_piece = null, grams_pack = 250, grams_masala = null where id = 'raisins';
update public.items set kcal_100g = 330, protein_100g = 22, carbs_100g = 57, fat_100g = 1.5, grams_lot = 200, grams_little = 50, grams_piece = null, grams_pack = null, grams_masala = null where id = 'rajma';
update public.items set kcal_100g = 85, protein_100g = 1.4, carbs_100g = 14, fat_100g = 0.2, grams_lot = null, grams_little = null, grams_piece = 150, grams_pack = null, grams_masala = null where id = 'raw_banana';
update public.items set kcal_100g = 60, protein_100g = 0.7, carbs_100g = 14, fat_100g = 0.4, grams_lot = null, grams_little = 50, grams_piece = 200, grams_pack = null, grams_masala = null where id = 'raw_mango';
update public.items set kcal_100g = 345, protein_100g = 7, carbs_100g = 78.2, fat_100g = 0.5, grams_lot = 300, grams_little = 60, grams_piece = null, grams_pack = null, grams_masala = null where id = 'rice';
update public.items set kcal_100g = 360, protein_100g = 6, carbs_100g = 80, fat_100g = 0.5, grams_lot = 200, grams_little = 50, grams_piece = null, grams_pack = null, grams_masala = null where id = 'rice_flour';
update public.items set kcal_100g = 20, protein_100g = 0.5, carbs_100g = 3.4, fat_100g = 0.1, grams_lot = 500, grams_little = 150, grams_piece = null, grams_pack = null, grams_masala = null where id = 'ridge_gourd';
update public.items set kcal_100g = 350, protein_100g = 0.2, carbs_100g = 87.1, fat_100g = 0.2, grams_lot = 250, grams_little = 60, grams_piece = null, grams_pack = null, grams_masala = null where id = 'sabudana';
update public.items set kcal_100g = 0, protein_100g = 0, carbs_100g = 0, fat_100g = 0, grams_lot = null, grams_little = null, grams_piece = null, grams_pack = null, grams_masala = 8 where id = 'salt';
update public.items set kcal_100g = 560, protein_100g = 18.3, carbs_100g = 25, fat_100g = 43.3, grams_lot = 50, grams_little = 10, grams_piece = null, grams_pack = 100, grams_masala = 5 where id = 'sesame';
update public.items set kcal_100g = 550, protein_100g = 12, carbs_100g = 45, fat_100g = 36, grams_lot = 150, grams_little = 40, grams_piece = null, grams_pack = 200, grams_masala = null where id = 'sev';
update public.items set kcal_100g = 55, protein_100g = 8.1, carbs_100g = 4.9, fat_100g = 0.1, grams_lot = null, grams_little = 15, grams_piece = null, grams_pack = 200, grams_masala = 10 where id = 'soy_sauce';
update public.items set kcal_100g = 345, protein_100g = 52, carbs_100g = 33, fat_100g = 0.5, grams_lot = 100, grams_little = 30, grams_piece = null, grams_pack = 200, grams_masala = null where id = 'soya_chunks';
update public.items set kcal_100g = 25, protein_100g = 2, carbs_100g = 2.9, fat_100g = 0.7, grams_lot = 500, grams_little = 100, grams_piece = null, grams_pack = 250, grams_masala = null where id = 'spinach';
update public.items set kcal_100g = 30, protein_100g = 1.8, carbs_100g = 7.3, fat_100g = 0.2, grams_lot = 100, grams_little = 30, grams_piece = null, grams_pack = 100, grams_masala = null where id = 'spring_onion';
update public.items set kcal_100g = 400, protein_100g = 0, carbs_100g = 99.9, fat_100g = 0, grams_lot = 100, grams_little = 15, grams_piece = null, grams_pack = null, grams_masala = 10 where id = 'sugar';
update public.items set kcal_100g = 350, protein_100g = 10.4, carbs_100g = 74.8, fat_100g = 0.8, grams_lot = 200, grams_little = 60, grams_piece = null, grams_pack = null, grams_masala = null where id = 'suji';
update public.items set kcal_100g = 45, protein_100g = 0.8, carbs_100g = 9.3, fat_100g = 0.3, grams_lot = null, grams_little = null, grams_piece = 150, grams_pack = null, grams_masala = null where id = 'sweet_lime';
update public.items set kcal_100g = 110, protein_100g = 1.2, carbs_100g = 28.2, fat_100g = 0.3, grams_lot = 400, grams_little = 100, grams_piece = 200, grams_pack = null, grams_masala = null where id = 'sweet_potato';
update public.items set kcal_100g = 270, protein_100g = 3.1, carbs_100g = 67.4, fat_100g = 0.6, grams_lot = 50, grams_little = 20, grams_piece = null, grams_pack = 200, grams_masala = 15 where id = 'tamarind';
update public.items set kcal_100g = 0, protein_100g = 0, carbs_100g = 0, fat_100g = 0, grams_lot = null, grams_little = null, grams_piece = null, grams_pack = null, grams_masala = 3 where id = 'tea';
update public.items set kcal_100g = 20, protein_100g = 1.2, carbs_100g = 3.1, fat_100g = 0.1, grams_lot = 400, grams_little = 100, grams_piece = null, grams_pack = null, grams_masala = null where id = 'tindora';
update public.items set kcal_100g = 75, protein_100g = 8.1, carbs_100g = 1.9, fat_100g = 4.2, grams_lot = 250, grams_little = 100, grams_piece = null, grams_pack = 200, grams_masala = null where id = 'tofu';
update public.items set kcal_100g = 20, protein_100g = 0.9, carbs_100g = 3.6, fat_100g = 0.2, grams_lot = 400, grams_little = 50, grams_piece = 90, grams_pack = null, grams_masala = null where id = 'tomato';
update public.items set kcal_100g = 100, protein_100g = 1.2, carbs_100g = 25, fat_100g = 0.1, grams_lot = null, grams_little = 30, grams_piece = null, grams_pack = 1000, grams_masala = null where id = 'tomato_ketchup';
update public.items set kcal_100g = 335, protein_100g = 21.7, carbs_100g = 57.6, fat_100g = 1.5, grams_lot = 200, grams_little = 50, grams_piece = null, grams_pack = null, grams_masala = null where id = 'toor_dal';
update public.items set kcal_100g = 340, protein_100g = 24, carbs_100g = 59.6, fat_100g = 1.6, grams_lot = 200, grams_little = 50, grams_piece = null, grams_pack = null, grams_masala = null where id = 'urad_dal';
update public.items set kcal_100g = 350, protein_100g = 10, carbs_100g = 75, fat_100g = 1, grams_lot = 200, grams_little = 50, grams_piece = null, grams_pack = null, grams_masala = null where id = 'vermicelli';
update public.items set kcal_100g = 335, protein_100g = 24, carbs_100g = 57, fat_100g = 0.8, grams_lot = 200, grams_little = 50, grams_piece = null, grams_pack = null, grams_masala = null where id = 'whole_masoor';
update public.items set kcal_100g = 330, protein_100g = 23, carbs_100g = 56, fat_100g = 1.3, grams_lot = 200, grams_little = 50, grams_piece = null, grams_pack = null, grams_masala = null where id = 'whole_moong';
update public.items set kcal_100g = 335, protein_100g = 23.6, carbs_100g = 57, fat_100g = 1.6, grams_lot = 200, grams_little = 50, grams_piece = null, grams_pack = null, grams_masala = null where id = 'whole_urad';
update public.items set kcal_100g = 80, protein_100g = 1.2, carbs_100g = 18.4, fat_100g = 0.1, grams_lot = 400, grams_little = 150, grams_piece = null, grams_pack = null, grams_masala = null where id = 'yam';
