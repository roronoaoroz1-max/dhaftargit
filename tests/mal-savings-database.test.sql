-- Isolated fixture only.
begin;
set local role authenticated;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000001',true);
do $$
declare d date:=(now() at time zone 'Indian/Maldives')::date; k uuid:=gen_random_uuid(); b uuid:=gen_random_uuid(); prior numeric; dad numeric; snap uuid:=gen_random_uuid(); v jsonb;
begin
 prior:=public.dhaftar_savings_balance_v1();
 dad:=public.dhaftar_dad_cash_snapshot_v2();
 perform public.dhaftar_save_bank_check_v2(snap,dad+prior,'before Mal deposit');
 perform public.dhaftar_record_mal_savings(k,d,'deposit',500,'fixture');
 perform public.dhaftar_record_mal_savings(k,d,'deposit',500,'fixture');
 if public.dhaftar_mal_balance()<>500 then raise exception 'Duplicate deposit';end if;
 begin perform public.dhaftar_record_mal_savings(k,d,'deposit',501,'fixture');raise exception 'Changed retry accepted';exception when sqlstate '22023' then null;end;
 begin perform public.dhaftar_record_mal_savings(gen_random_uuid(),d,'withdrawal',501,null);raise exception 'Excess withdrawal accepted';exception when check_violation then null;end;
 perform public.dhaftar_record_mal_savings(gen_random_uuid(),d,'withdrawal',100,null);
 if public.dhaftar_mal_balance()<>400 or public.dhaftar_savings_balance_v1()<>prior or public.dhaftar_dad_cash_snapshot_v2()<>dad then raise exception 'Balance isolation failed';end if;
 perform public.dhaftar_save_bank_check_v2(b,dad+prior+400,'matched');
 if not exists(select 1 from public.amanah_bank_checks_v2 where id=b and mal_savings=400 and expected=dad+prior+400 and difference=0) then raise exception 'Reconciliation failed';end if;
 if not exists(select 1 from public.amanah_bank_checks_v2 where id=snap and mal_savings=0 and expected=dad+prior) then raise exception 'Old snapshot changed';end if;
 v:=public.dhaftar_savings_dashboard_v2();
 if not exists(select 1 from jsonb_array_elements(v->'checks') x where x->>'id'=b::text and (x->>'mal_savings')::numeric=400) then raise exception 'Missing Mal savings in history';end if;
 raise notice 'PASS: Mal balance, retry, overdraw, independent balances and bank snapshots';
end $$;
select set_config('request.jwt.claim.sub','10000000-0000-4000-8000-000000000002',true);
do $$ begin
 if exists(select 1 from public.amanah_mal_savings_transactions) then raise exception 'Mal ledger exposed';end if;
 begin perform public.dhaftar_record_mal_savings(gen_random_uuid(),current_date,'deposit',10,null);raise exception 'Unauthorized deposit accepted';exception when insufficient_privilege then null;end;
end $$;
reset role;
rollback;
