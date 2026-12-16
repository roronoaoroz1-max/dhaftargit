-- Install before the 2.2.0 client. Existing receipts, void history and tables stay intact.
begin;
create function public.dhaftar_checked_stock_v2(
  p_id uuid, p_date date, p_lines jsonb, p_batch boolean, p_shop text,
  p_confirmed uuid[] default '{}'
) returns jsonb language plpgsql security invoker set search_path = '' as $$
declare
  existing boolean;
  ids uuid[];
  matches jsonb;
  receipt uuid;
  line record;
begin
  if auth.uid() is null or public.is_admin() is not true then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if p_id is null or p_date is null or p_batch is null or jsonb_typeof(p_lines) is distinct from 'array' then
    raise exception 'Invalid purchase request' using errcode='22023';
  end if;
  if jsonb_array_length(p_lines) not between 1 and 50 or
     (not p_batch and (jsonb_array_length(p_lines) <> 1 or p_shop is not null)) or
     (select count(distinct x.item_id) from jsonb_to_recordset(p_lines) as x(item_id uuid)) <> jsonb_array_length(p_lines) then
    raise exception 'Provide one line per item' using errcode='22023';
  end if;

  -- Same lock order as the existing bulk writer. Read committed queries below
  -- see any competing purchase that committed while we waited for its item.
  if p_batch then
    perform pg_catalog.pg_advisory_xact_lock(pg_catalog.hashtextextended('dhaftar-stock-batch:'||p_id::text,0));
  end if;
  perform 1 from public.stock_items i
    where i.id in (select item_id from jsonb_to_recordset(p_lines) as x(item_id uuid))
    order by i.id for update;
  if p_batch then
    existing := exists(select 1 from public.dhaftar_stock_batches_v4 where id=p_id);
  else
    existing := exists(select 1 from public.stock_purchases where id=p_id);
  end if;

  -- A retry must pass the original writer's owner and payload checks, even
  -- when that receipt is now voided. Never create a replacement on retry.
  if not existing then
    select array_agg(p.id order by p.id),
      jsonb_agg(jsonb_build_object('id',p.id,'stock_item_id',p.stock_item_id,
        'purchased_on',p.purchased_on,'quantity',p.quantity,'amount',p.amount,
        'created_at',p.created_at,'note',p.note,'shop',s.shop) order by p.id)
      into ids,matches
      from jsonb_to_recordset(p_lines) as x(item_id uuid,quantity numeric,amount numeric)
      join public.stock_purchases p on p.stock_item_id=x.item_id and p.purchased_on=p_date
        and p.quantity=x.quantity and p.amount=x.amount and p.voided_at is null
      left join public.dhaftar_stock_purchase_shops_v4 s on s.purchase_id=p.id;
    if ids is not null and ids is distinct from p_confirmed then
      return jsonb_build_object('matches',matches);
    end if;
    if ids is null and coalesce(cardinality(p_confirmed),0)>0 then
      raise exception 'Purchase history changed. Check it before saving again.' using errcode='22023';
    end if;
  end if;

  if p_batch then
    receipt := public.dhaftar_record_stock_batch_v4(p_id,p_date,p_shop,p_lines);
    select array_agg(md5(p_id::text||':'||item_id::text)::uuid order by item_id) into ids
      from jsonb_to_recordset(p_lines) as x(item_id uuid);
  else
    select * into line from jsonb_to_recordset(p_lines) as x(item_id uuid,quantity numeric,amount numeric,note text);
    receipt := public.dhaftar_record_stock_purchase_v1(p_id,line.item_id,p_date,line.quantity,line.amount,line.note);
    ids := array[receipt];
  end if;
  return jsonb_build_object('receipt',receipt,'purchases',ids);
end $$;

-- Only undo the selected row. When a matching row was shown as remaining,
-- require it to still exist, even if another device is also making corrections.
create function public.dhaftar_void_reviewed_stock_v2(
  p_id uuid, p_keep_id uuid, p_reason text
) returns boolean language plpgsql security invoker set search_path = '' as $$
declare
  item uuid;
  target public.stock_purchases%rowtype;
begin
  if auth.uid() is null or public.is_admin() is not true then
    raise exception 'Administrator access required' using errcode='42501';
  end if;
  if length(trim(coalesce(p_reason,''))) not between 3 and 500 then
    raise exception 'Enter a reason of 3 to 500 characters' using errcode='22023';
  end if;
  select stock_item_id into item from public.stock_purchases where id=p_id;
  perform 1 from public.stock_items where id=item for update;
  select * into target from public.stock_purchases where id=p_id and stock_item_id=item for update;
  if not found or target.voided_at is not null then return false; end if;
  if p_keep_id is not null then
    perform 1 from public.stock_purchases p where p.id=p_keep_id and p.id<>p_id
      and p.stock_item_id=item and p.purchased_on=target.purchased_on and p.voided_at is null
      and p.amount=target.amount and p.quantity=target.quantity for update;
    if not found then
      raise exception 'The matching purchase changed. Refresh stock and review again.' using errcode='22023';
    end if;
  end if;
  perform public.dhaftar_void_stock_purchase(p_id,trim(p_reason));
  return true;
end $$;

revoke all on function public.dhaftar_checked_stock_v2(uuid,date,jsonb,boolean,text,uuid[]),
  public.dhaftar_void_reviewed_stock_v2(uuid,uuid,text) from public,anon;
grant execute on function public.dhaftar_checked_stock_v2(uuid,date,jsonb,boolean,text,uuid[]),
  public.dhaftar_void_reviewed_stock_v2(uuid,uuid,text) to authenticated;
commit;
