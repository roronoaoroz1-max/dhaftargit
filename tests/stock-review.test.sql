-- Synthetic CI data only.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
do $$
declare
  a uuid:=gen_random_uuid(); b uuid:=gen_random_uuid();
  r1 uuid:=gen_random_uuid(); r2 uuid:=gen_random_uuid(); r3 uuid:=gen_random_uuid();
  r4 uuid:=gen_random_uuid(); batch uuid:=gen_random_uuid(); d date:=(now() at time zone 'Indian/Maldives')::date;
  one_line jsonb; two_lines jsonb; result jsonb; reviewed uuid[]; batch_line uuid;
begin
  insert into public.stock_items(id,name,unit) values(a,'Review A','kg'),(b,'Review B','pcs');
  one_line:=jsonb_build_array(jsonb_build_object('item_id',a,'quantity',1.250,'amount',20.50,'note','Fixture'));
  two_lines:=one_line||jsonb_build_array(jsonb_build_object('item_id',b,'quantity',1,'amount',8));
  result:=public.dhaftar_checked_stock_v2(r1,d,one_line,false,null);
  if result->>'receipt' is distinct from r1::text then raise exception 'Missing receipt';end if;
  result:=public.dhaftar_checked_stock_v2(r1,d,one_line,false,null);
  if result->>'receipt' is distinct from r1::text then raise exception 'Retry blocked';end if;
  begin
    perform public.dhaftar_checked_stock_v2(r1,d,jsonb_set(one_line,'{0,amount}','42'),false,null);
    raise exception 'Changed retry accepted';
  exception when sqlstate '22023' then null;end;
  result:=public.dhaftar_checked_stock_v2(r2,d,jsonb_set(one_line,'{0,note}','"Other"'),false,null);
  if result#>>'{matches,0,id}' is distinct from r1::text or exists(select from public.stock_purchases where id=r2)
    then raise exception 'Missing warning for same purchase with different note';end if;
  result:=public.dhaftar_checked_stock_v2(batch,d,two_lines,true,'Fixture store');
  if result#>>'{matches,0,id}' is distinct from r1::text or exists(select from public.stock_purchases where stock_item_id=b)
    or exists(select from public.dhaftar_stock_batches_v4 where id=batch) then raise exception 'Partial batch';end if;
  result:=public.dhaftar_checked_stock_v2(r2,d,one_line,false,null,array[r1]);
  if result->>'receipt' is distinct from r2::text then raise exception 'Explicit repeat blocked';end if;
  result:=public.dhaftar_checked_stock_v2(batch,d,two_lines,true,'Fixture store',array[r1]);
  if jsonb_array_length(result->'matches') is distinct from 2 then raise exception 'Stale confirmation accepted';end if;
  select array_agg((e->>'id')::uuid order by (e->>'id')::uuid) into reviewed from jsonb_array_elements(result->'matches') e;
  result:=public.dhaftar_checked_stock_v2(batch,d,two_lines,true,'Fixture store',reviewed);
  if result->>'receipt' is distinct from batch::text or jsonb_array_length(result->'purchases') is distinct from 2 then raise exception 'Batch confirmation failed';end if;
  perform public.dhaftar_checked_stock_v2(batch,d,two_lines,true,'Fixture store');
  if (select count(*) from public.stock_purchases where stock_item_id in (a,b))<>4 then raise exception 'Retried bulk write duplicated';end if;
  batch_line:=md5(batch::text||':'||a::text)::uuid;
  if not public.dhaftar_void_reviewed_stock_v2(batch_line,r1,'Duplicate purchase') then raise exception 'Correction missing';end if;
  if public.dhaftar_void_reviewed_stock_v2(batch_line,r1,'Duplicate purchase') then raise exception 'Replay voided twice';end if;
  if not exists(select from public.stock_purchases where id=batch_line and voided_at is not null and voided_by=auth.uid() and void_reason='Duplicate purchase') then raise exception 'Audit lost';end if;
  if not exists(select from public.stock_purchases where stock_item_id=b and voided_at is null) then raise exception 'Wrong line removed';end if;
  if not public.dhaftar_void_reviewed_stock_v2(r2,r1,'Accidental repeat') then raise exception 'Second correction failed';end if;
  begin
    perform public.dhaftar_void_reviewed_stock_v2(r1,r2,'Conflicting correction');
    raise exception 'Voided the last matching entry';
  exception when sqlstate '22023' then null;end;
  if not exists(select from public.stock_purchases where id=r1 and ended_on is null and voided_at is null) then raise exception 'Earlier cycle not restored';end if;
  result:=public.dhaftar_checked_stock_v2(r3,d,one_line,false,null);
  if jsonb_array_length(result->'matches') is distinct from 1 then raise exception 'Voided entry matched';end if;
  perform public.dhaftar_void_reviewed_stock_v2(r1,null,'Incorrect quantity');
  result:=public.dhaftar_checked_stock_v2(r3,d,one_line,false,null);
  if result->>'receipt' is distinct from r3::text then raise exception 'Voids block correct entry';end if;
  result:=public.dhaftar_checked_stock_v2(r4,d,jsonb_set(one_line,'{0,amount}','20.51'),false,null);
  if result->>'receipt' is distinct from r4::text then raise exception 'Different price blocked';end if;
  raise notice 'PASS: checked single and bulk purchases, exact repeats, stale confirmations, undo, cycle restoration and audit history';
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
do $$ begin
  begin perform public.dhaftar_checked_stock_v2(gen_random_uuid(),current_date,'[]',false,null);
    raise exception 'Non-admin access';exception when insufficient_privilege then null;end;
  begin perform public.dhaftar_void_reviewed_stock_v2(gen_random_uuid(),null,'Unauthorized');
    raise exception 'Non-admin undo';exception when insufficient_privilege then null;end;
end $$;
rollback;
