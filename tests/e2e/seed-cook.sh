P="psql -h localhost -p 54329 -U postgres -d sorted_dev -At -v ON_ERROR_STOP=1"
$P -q -c "set sorted.allow_purge='on'; delete from public.households; delete from public.cooks; delete from private.join_attempts;"
HH=$($P -c "select set_config('request.jwt.claims','{\"sub\":\"11111111-1111-1111-1111-111111111111\",\"role\":\"authenticated\"}',false); select public.create_household('Mehta ghar','Anita',4)->>'household_id';" | tail -1)
CODE=$($P -c "select house_code from households where id='$HH'")
$P -q -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.cook_request_join('+919800000001','$CODE','Sunita');"
$P -q -c "update links set status='active', slot_start='10:00', slot_end='11:30';"
$P -q -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.bot_apply_changes((select id from cooks), '$HH', '[{\"item\":\"tomato\",\"set_count\":0,\"to_list\":true},{\"item\":\"atta\",\"set_gauge\":20},{\"item\":\"rice\",\"set_gauge\":85},{\"item\":\"onion\",\"set_count\":6},{\"item\":\"jeera\",\"set_gauge\":50}]'::jsonb);"
$P -q -c "insert into meal_plans (household_id, date, meal, recipe_id, eaters, status, picked_by_kind) select '$HH', (now() at time zone 'Asia/Kolkata')::date, m.meal, r.id, 4, 'sent_to_cook', 'family' from (values ('lunch','dal_tadka'),('dinner','aloo_gobi')) m(meal,dish) join recipes r on r.dish_id=m.dish and r.label is null;"
$P -q -c "insert into meal_plan_dishes (meal_plan_id, household_id, recipe_id) select id, household_id, recipe_id from meal_plans where household_id='$HH';"
$P -c "select set_config('request.jwt.claims','{\"role\":\"service_role\"}',false); select public.bot_issue_login((select id from cooks));" | tail -1
