-- =============================================================================
-- Örnek Depo — Supabase (PostgreSQL) şeması
-- Supabase SQL Editor'de bir kez çalıştırın; ardından isterseniz seed.sql.
-- Kurallar docs/MIMARI_KARARLAR.md "Onaylanmış Mimari Kararlar" ile birebir aynıdır.
-- Stok yalnızca apply_stock_movement() üzerinden değişir (TS karşılığı:
-- src/lib/domain/movements.ts → applyMovement). Birini değiştiren diğerini de
-- değiştirmelidir.
-- =============================================================================

create extension if not exists pgcrypto;

-- -----------------------------------------------------------------------------
-- Lokasyonlar — 4 başlangıç lokasyonu; Yönetici create_location() ile yenisini ekler.
-- Lokasyon silinmez (hareket geçmişi bağlıdır).
-- -----------------------------------------------------------------------------
create table if not exists public.locations (
  id          uuid primary key default gen_random_uuid(),
  code        text not null unique,
  name        text not null,
  short_name  text not null,
  description text,
  sort_order  int  not null default 0
);

insert into public.locations (code, name, short_name, description, sort_order) values
  ('MRK', 'Merkez Dolap', 'Merkez Dolap', 'Kilitli merkez dolap; hızlı erişim yedekleri ve sarf malzeme', 1),
  ('D1',  'Depo 1',       'Depo 1',      'Harici depo', 2),
  ('D2',  'Depo 2',       'Depo 2',      'Harici depo', 3),
  ('D3',  'Depo 3',       'Depo 3',      'Harici depo', 4)
on conflict (code) do nothing;

alter table public.locations drop constraint if exists locations_code_format;
alter table public.locations add constraint locations_code_format check (code ~ '^[A-Z0-9][A-Z0-9-]{1,11}$');
create unique index if not exists locations_name_unique on public.locations (lower(name));

-- -----------------------------------------------------------------------------
-- Personel ve roller
-- admin: Yönetici · warehouse: Depo Sorumlusu · viewer: Görüntüleyici
-- Giriş Supabase Auth ile yapılır: auth_user_id → auth.users. Bağlantısı olmayan kayıt giriş yapamaz.
-- Silinen kullanıcı (deleted_at) listelerden kalkar; hareket/sayım kayıtlarında adı korunur.
-- -----------------------------------------------------------------------------
create table if not exists public.personnel (
  id         uuid primary key default gen_random_uuid(),
  full_name  text not null check (length(trim(full_name)) >= 2),
  title      text,
  email      text,
  role       text not null default 'viewer' check (role in ('admin', 'warehouse', 'viewer')),
  active     boolean not null default true,
  created_at timestamptz not null default now()
);

-- Önceki şema sürümünden yükseltme de bu satırlarla yapılır.
alter table public.personnel add column if not exists username     text;
alter table public.personnel add column if not exists auth_user_id uuid unique references auth.users (id) on delete set null;
alter table public.personnel add column if not exists deleted_at   timestamptz;
alter table public.personnel drop constraint if exists personnel_username_format;
alter table public.personnel add constraint personnel_username_format
  check (username is null or username ~ '^[a-z0-9][a-z0-9._-]{2,31}$');
create unique index if not exists personnel_username_live on public.personnel (username)
  where deleted_at is null and username is not null;
create unique index if not exists personnel_email_live on public.personnel (lower(email))
  where deleted_at is null and email is not null;

-- Oturumdaki kullanıcının (auth.uid()) aktif personel kaydı; yoksa null.
create or replace function public.current_personnel_id() returns uuid
language sql stable security definer set search_path = public as $$
  select id from public.personnel
   where auth_user_id = auth.uid() and active and deleted_at is null
$$;

create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from public.personnel
     where auth_user_id = auth.uid() and active and deleted_at is null and role = 'admin'
  )
$$;

-- SQL Editor / psql gibi doğrudan veritabanı oturumları (seed.sql) güvenilir kabul edilir;
-- API üzerinden gelen her çağrıda işlemi yapan kişi oturumdaki kullanıcı olmalıdır.
create or replace function public.trusted_session() returns boolean
language sql stable as $$
  select session_user in ('postgres', 'supabase_admin')
$$;

create or replace function public.assert_actor(p_personnel_id uuid) returns public.personnel
language plpgsql stable security definer set search_path = public as $$
declare
  v_person public.personnel;
begin
  select * into v_person from public.personnel where id = p_personnel_id and deleted_at is null;
  if not found or not v_person.active then
    raise exception 'İşlemi yapan personel bulunamadı veya pasif.';
  end if;
  if not public.trusted_session() and (auth.uid() is null or v_person.auth_user_id is distinct from auth.uid()) then
    raise exception 'Oturum doğrulanamadı: işlem yalnızca giriş yapan kullanıcı adına kaydedilebilir.';
  end if;
  return v_person;
end $$;

-- -----------------------------------------------------------------------------
-- Etkinlik / erişim logu (değiştirilemez; yalnızca Yönetici okur)
-- Giriş, çıkış, başarısız giriş, kullanıcı ekleme/silme, rol/durum değişikliği,
-- lokasyon ekleme… TS karşılığı: src/lib/domain/activity.ts + accounts.ts + locations.ts
-- -----------------------------------------------------------------------------
create table if not exists public.activity_log (
  id           uuid primary key default gen_random_uuid(),
  created_at   timestamptz not null default now(),
  type         text not null check (type in (
                 'SETUP_COMPLETED', 'LOGIN', 'LOGOUT', 'LOGIN_FAILED', 'USER_CREATED', 'USER_UPDATED',
                 'USER_DELETED', 'ROLE_CHANGED', 'STATUS_CHANGED', 'PASSWORD_SET', 'PASSWORD_CHANGED',
                 'LOCATION_CREATED', 'CATEGORY_CREATED', 'DATA_RESET')),
  actor_id     uuid references public.personnel (id),
  actor_name   text,
  target_id    uuid,
  target_label text,
  detail       text
);
create index if not exists activity_log_created_at_idx on public.activity_log (created_at desc);
-- Önceki sürümle kurulmuş veritabanında olay türü listesini güncelle (yeniden çalıştırılabilir).
alter table public.activity_log drop constraint if exists activity_log_type_check;
alter table public.activity_log add constraint activity_log_type_check check (type in (
  'SETUP_COMPLETED', 'LOGIN', 'LOGOUT', 'LOGIN_FAILED', 'USER_CREATED', 'USER_UPDATED',
  'USER_DELETED', 'ROLE_CHANGED', 'STATUS_CHANGED', 'PASSWORD_SET', 'PASSWORD_CHANGED',
  'LOCATION_CREATED', 'CATEGORY_CREATED', 'DATA_RESET'));

create or replace function public.log_activity(
  p_type text, p_actor public.personnel, p_target_id uuid, p_target_label text, p_detail text
) returns void
language sql security definer set search_path = public as $$
  insert into public.activity_log (type, actor_id, actor_name, target_id, target_label, detail)
  values (p_type, p_actor.id, p_actor.full_name, p_target_id, p_target_label, p_detail)
$$;

create or replace function public.role_label(p_role text) returns text
language sql immutable as $$
  select case p_role when 'admin' then 'Yönetici' when 'warehouse' then 'Depo Sorumlusu' else 'Görüntüleyici' end
$$;

-- -----------------------------------------------------------------------------
-- Ürün kategorileri — 7 varsayılan kategori; Yönetici create_category() ile yenisini ekler.
-- TS karşılığı: src/lib/domain/categories.ts (DEFAULT_CATEGORIES: constants.ts). Kategori silinmez.
-- Sonradan eklenen kategorinin anahtarı 'cat_' || lower(sku_prefix) (TS customCategoryKey ile aynı).
-- -----------------------------------------------------------------------------
create table if not exists public.product_categories (
  key        text primary key,
  label      text not null check (length(trim(label)) between 2 and 40),
  sku_prefix text not null unique check (sku_prefix ~ '^[A-Z]{2,4}$'),
  sort_order int  not null default 0,
  is_system  boolean not null default false,
  created_at timestamptz default now()
);
create unique index if not exists product_categories_label_key on public.product_categories (lower(label));

insert into public.product_categories (key, label, sku_prefix, sort_order, is_system, created_at) values
  ('network',        'Ağ Ekipmanı',              'AG', 1, true, null),
  ('server_storage', 'Sunucu & Depolama',        'SV', 2, true, null),
  ('power',          'Güç & UPS',                'GU', 3, true, null),
  ('cabling',        'Kablo & Bağlantı',         'KB', 4, true, null),
  ('end_user',       'Son Kullanıcı Donanımı',   'SK', 5, true, null),
  ('field',          'Saha / Kurulum Malzemesi', 'SH', 6, true, null),
  ('consumable',     'Sarf Malzeme',             'SR', 7, true, null)
on conflict (key) do nothing;

-- -----------------------------------------------------------------------------
-- Ürün kartları
-- -----------------------------------------------------------------------------
create table if not exists public.products (
  id                 uuid primary key default gen_random_uuid(),
  sku                text not null unique check (sku ~ '^[A-Z0-9][A-Z0-9-]{2,31}$'),
  name               text not null check (length(trim(name)) >= 2),
  brand              text,
  model              text,
  category           text not null references public.product_categories (key),
  unit               text not null default 'adet' check (unit in ('adet', 'metre', 'kutu', 'makara')),
  -- null: kritik stok uyarısı kapalı · açıkken en az 1
  critical_threshold int  check (critical_threshold is null or critical_threshold >= 1),
  unit_cost          numeric(14, 2) check (unit_cost is null or unit_cost >= 0),
  is_serialized      boolean not null default false,
  description        text,
  active             boolean not null default true,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now(),
  check (not is_serialized or unit = 'adet')
);

-- Önceki sürümde eşik zorunluydu (0 = uyarı yok). Şimdi null = uyarı kapalı, açıkken en az 1.
alter table public.products alter column critical_threshold drop not null;
alter table public.products alter column critical_threshold drop default;
alter table public.products drop constraint if exists products_critical_threshold_check;
update public.products set critical_threshold = null where critical_threshold = 0;
alter table public.products add constraint products_critical_threshold_check
  check (critical_threshold is null or critical_threshold >= 1);

-- Önceki sürümün sabit kategori kısıtı yerine kategori tablosuna bağ (yeniden çalıştırılabilir).
alter table public.products drop constraint if exists products_category_check;
do $$
begin
  if not exists (select 1 from pg_constraint where conname = 'products_category_fkey') then
    alter table public.products add constraint products_category_fkey
      foreign key (category) references public.product_categories (key);
  end if;
end $$;

-- Adet bazlı ürünlerin lokasyon stoğu
create table if not exists public.stock_levels (
  product_id  uuid not null references public.products (id),
  location_id uuid not null references public.locations (id),
  quantity    int  not null default 0 check (quantity >= 0),
  primary key (product_id, location_id)
);

-- Seri numaralı cihazlar (stokta: lokasyon dolu · çıkışı yapılmış: lokasyon boş)
create table if not exists public.serial_items (
  id            uuid primary key default gen_random_uuid(),
  product_id    uuid not null references public.products (id),
  serial_number text not null check (length(trim(serial_number)) >= 2),
  location_id   uuid references public.locations (id),
  status        text not null check (status in ('in_stock', 'issued')),
  updated_at    timestamptz not null default now(),
  unique (product_id, serial_number),
  check ((status = 'in_stock') = (location_id is not null))
);

-- -----------------------------------------------------------------------------
-- Stok hareketleri (değiştirilemez denetim izi)
-- from_location_id azalır, to_location_id artar.
-- -----------------------------------------------------------------------------
create table if not exists public.stock_movements (
  id               uuid primary key default gen_random_uuid(),
  created_at       timestamptz not null default now(),
  type             text not null check (type in ('IN', 'OUT', 'TRANSFER', 'ADJUST')),
  product_id       uuid not null references public.products (id),
  quantity         int  not null check (quantity > 0),
  from_location_id uuid references public.locations (id),
  to_location_id   uuid references public.locations (id),
  serial_numbers   text[] not null default '{}',
  personnel_id     uuid not null references public.personnel (id),
  personnel_name   text not null,
  reference        text,
  note             text,
  check (
    (type = 'IN'       and from_location_id is null     and to_location_id is not null) or
    (type = 'OUT'      and from_location_id is not null and to_location_id is null) or
    (type = 'TRANSFER' and from_location_id is not null and to_location_id is not null
                       and from_location_id <> to_location_id) or
    (type = 'ADJUST'   and (from_location_id is null) <> (to_location_id is null))
  )
);

create index if not exists stock_movements_created_at_idx on public.stock_movements (created_at desc);
create index if not exists stock_movements_product_idx    on public.stock_movements (product_id, created_at desc);
create index if not exists serial_items_location_idx      on public.serial_items (product_id, location_id);

-- Hareket kayıtları güncellenemez ve silinemez
create or replace function public.forbid_movement_mutation() returns trigger
language plpgsql as $$
begin
  raise exception 'Stok hareketleri, sayım ve etkinlik kayıtları değiştirilemez veya silinemez. Düzeltme için ters hareket kaydedin.';
end $$;

drop trigger if exists activity_log_immutable on public.activity_log;
create trigger activity_log_immutable
  before update or delete on public.activity_log
  for each row execute function public.forbid_movement_mutation();

drop trigger if exists stock_movements_immutable on public.stock_movements;
create trigger stock_movements_immutable
  before update or delete on public.stock_movements
  for each row execute function public.forbid_movement_mutation();

-- Hareketi olan ürünün takip modeli (seri/adet) ve birimi değiştirilemez
create or replace function public.guard_product_update() returns trigger
language plpgsql as $$
begin
  if (old.is_serialized <> new.is_serialized or old.unit <> new.unit)
     and exists (select 1 from public.stock_movements where product_id = old.id) then
    raise exception 'Hareketi olan ürünün takip modeli veya birimi değiştirilemez.';
  end if;
  new.updated_at := now();
  return new;
end $$;

drop trigger if exists products_guard_update on public.products;
create trigger products_guard_update
  before update on public.products
  for each row execute function public.guard_product_update();

-- -----------------------------------------------------------------------------
-- Tek stok kapısı: apply_stock_movement
-- -----------------------------------------------------------------------------
create or replace function public.apply_stock_movement(
  p_type           text,
  p_product_id     uuid,
  p_quantity       int,
  p_from_location  uuid,
  p_to_location    uuid,
  p_serial_numbers text[],
  p_personnel_id   uuid,
  p_reference      text,
  p_note           text
) returns public.stock_movements
language plpgsql
security definer
set search_path = public
as $$
declare
  v_product   public.products;
  v_person    public.personnel;
  v_serials   text[];
  v_qty       int;
  v_available int;
  v_raw_count int;
  v_serial    text;
  v_item      public.serial_items;
  v_movement  public.stock_movements;
begin
  v_person := public.assert_actor(p_personnel_id);
  if v_person.role = 'viewer' then
    raise exception 'Görüntüleyici rolü stok işlemi yapamaz.';
  end if;

  select * into v_product from public.products where id = p_product_id for update;
  if not found then
    raise exception 'Ürün bulunamadı.';
  end if;
  if not v_product.active and p_type in ('IN', 'TRANSFER') then
    raise exception 'Pasif ürüne giriş veya transfer yapılamaz.';
  end if;

  if p_type not in ('IN', 'OUT', 'TRANSFER', 'ADJUST') then
    raise exception 'Geçersiz işlem türü: %', p_type;
  end if;
  if p_type = 'IN' and (p_to_location is null or p_from_location is not null) then
    raise exception 'Stok girişi için yalnızca hedef lokasyon seçilmelidir.';
  end if;
  if p_type = 'OUT' and (p_from_location is null or p_to_location is not null) then
    raise exception 'Stok çıkışı için yalnızca kaynak lokasyon seçilmelidir.';
  end if;
  if p_type = 'TRANSFER' and (p_from_location is null or p_to_location is null) then
    raise exception 'Transfer için kaynak ve hedef lokasyon seçilmelidir.';
  end if;
  if p_type = 'TRANSFER' and p_from_location = p_to_location then
    raise exception 'Kaynak ve hedef lokasyon aynı olamaz.';
  end if;
  if p_type = 'ADJUST' and ((p_from_location is null) = (p_to_location is null)) then
    raise exception 'Sayım düzeltmesi tek bir lokasyona uygulanır.';
  end if;
  if p_type in ('OUT', 'ADJUST') and coalesce(length(trim(p_note)), 0) < 3 then
    raise exception 'Bu işlem için açıklama zorunludur.';
  end if;

  if v_product.is_serialized then
    if p_type = 'ADJUST' then
      raise exception 'Seri numaralı ürünler sayım düzeltmesiyle değil, seri bazında giriş/çıkış ile düzeltilir.';
    end if;
    select coalesce(array_agg(distinct upper(trim(raw))) filter (where trim(raw) <> ''), '{}'),
           count(*) filter (where trim(raw) <> '')
      into v_serials, v_raw_count
      from unnest(coalesce(p_serial_numbers, '{}'::text[])) as t(raw);
    v_qty := coalesce(array_length(v_serials, 1), 0);
    if v_qty = 0 then
      raise exception 'En az bir seri numarası girilmelidir.';
    end if;
    if v_qty <> v_raw_count then
      raise exception 'Seri numaraları tekrarlanamaz.';
    end if;

    foreach v_serial in array v_serials loop
      select * into v_item from public.serial_items
       where product_id = p_product_id and serial_number = v_serial for update;

      if p_type = 'IN' then
        if found and v_item.status = 'in_stock' then
          raise exception 'Seri numarası zaten stokta: %', v_serial;
        elsif found then
          update public.serial_items
             set status = 'in_stock', location_id = p_to_location, updated_at = now()
           where id = v_item.id;
        else
          insert into public.serial_items (product_id, serial_number, location_id, status)
          values (p_product_id, v_serial, p_to_location, 'in_stock');
        end if;
      else
        if not found or v_item.status <> 'in_stock' or v_item.location_id <> p_from_location then
          raise exception 'Seri numarası kaynak lokasyonda stokta değil: %', v_serial;
        end if;
        if p_type = 'OUT' then
          update public.serial_items
             set status = 'issued', location_id = null, updated_at = now()
           where id = v_item.id;
        else
          update public.serial_items
             set location_id = p_to_location, updated_at = now()
           where id = v_item.id;
        end if;
      end if;
    end loop;
  else
    if coalesce(array_length(p_serial_numbers, 1), 0) > 0 then
      raise exception 'Adet bazlı üründe seri numarası girilmez.';
    end if;
    v_serials := '{}';
    v_qty := p_quantity;
    if v_qty is null or v_qty <= 0 then
      raise exception 'Miktar sıfırdan büyük olmalıdır.';
    end if;

    if p_from_location is not null then
      select quantity into v_available from public.stock_levels
       where product_id = p_product_id and location_id = p_from_location for update;
      if coalesce(v_available, 0) < v_qty then
        raise exception 'Yetersiz stok: kaynakta % adet var, % adet istendi.', coalesce(v_available, 0), v_qty;
      end if;
      update public.stock_levels set quantity = quantity - v_qty
       where product_id = p_product_id and location_id = p_from_location;
    end if;

    if p_to_location is not null then
      insert into public.stock_levels (product_id, location_id, quantity)
      values (p_product_id, p_to_location, v_qty)
      on conflict (product_id, location_id)
      do update set quantity = public.stock_levels.quantity + excluded.quantity;
    end if;
  end if;

  insert into public.stock_movements (
    type, product_id, quantity, from_location_id, to_location_id, serial_numbers,
    personnel_id, personnel_name, reference, note
  ) values (
    p_type, p_product_id, v_qty, p_from_location, p_to_location, v_serials,
    v_person.id, v_person.full_name, nullif(trim(p_reference), ''), nullif(trim(p_note), '')
  ) returning * into v_movement;

  return v_movement;
end $$;

-- -----------------------------------------------------------------------------
-- Sayım kayıtları (değiştirilemez) — her deponun "son sayım tarihi" buradan türetilir.
-- kind = 'location': tek depo fiili sayımı (farklar ADJUST hareketi olarak ayrıca yazılır).
-- kind = 'general' : Genel Sayım Onayı — stoğa dokunmaz, her depo için birer kayıt (yalnızca Yönetici).
-- TS karşılığı: src/lib/domain/counts.ts (confirmCount / confirmGeneralCount).
-- -----------------------------------------------------------------------------
create table if not exists public.stock_counts (
  id             uuid primary key default gen_random_uuid(),
  created_at     timestamptz not null default now(),
  location_id    uuid not null references public.locations (id),
  kind           text not null check (kind in ('location', 'general')),
  personnel_id   uuid not null references public.personnel (id),
  personnel_name text not null,
  counted_lines  int  not null default 0 check (counted_lines >= 0),
  adjusted_lines int  not null default 0 check (adjusted_lines >= 0),
  note           text
);

create index if not exists stock_counts_location_idx on public.stock_counts (location_id, created_at desc);

drop trigger if exists stock_counts_immutable on public.stock_counts;
create trigger stock_counts_immutable
  before update or delete on public.stock_counts
  for each row execute function public.forbid_movement_mutation();

-- Tek depo sayımı: tüm düzeltmeler ve sayım kaydı tek transaction'da (biri reddedilirse hiçbiri yazılmaz).
-- p_adjustments: [{ product_id, quantity, from_location_id, to_location_id, reference, note }]
create or replace function public.confirm_stock_count(
  p_location_id   uuid,
  p_personnel_id  uuid,
  p_note          text,
  p_counted_lines int,
  p_adjustments   jsonb default '[]'::jsonb
) returns public.stock_counts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_person public.personnel;
  v_adj    jsonb;
  v_from   uuid;
  v_to     uuid;
  v_count  public.stock_counts;
begin
  v_person := public.assert_actor(p_personnel_id);
  if v_person.role not in ('admin', 'warehouse') then
    raise exception 'Sayım onayı yalnızca Yönetici ve Depo Sorumlusu rollerindedir.';
  end if;
  if not exists (select 1 from public.locations where id = p_location_id) then
    raise exception 'Lokasyon bulunamadı.';
  end if;
  if length(trim(coalesce(p_note, ''))) < 3 then
    raise exception 'Sayım açıklaması zorunludur (en az 3 karakter).';
  end if;
  if coalesce(p_counted_lines, 0) <= 0 then
    raise exception 'Sayımı onaylamak için en az bir kalemin fiili adedini girin.';
  end if;

  for v_adj in select * from jsonb_array_elements(coalesce(p_adjustments, '[]'::jsonb)) loop
    v_from := nullif(v_adj ->> 'from_location_id', '')::uuid;
    v_to   := nullif(v_adj ->> 'to_location_id', '')::uuid;
    if coalesce(v_from, v_to) is distinct from p_location_id then
      raise exception 'Sayım yalnızca seçili lokasyona ait Sayım Düzeltmesi içerebilir.';
    end if;
    perform public.apply_stock_movement(
      'ADJUST', (v_adj ->> 'product_id')::uuid, (v_adj ->> 'quantity')::int, v_from, v_to,
      '{}'::text[], p_personnel_id, coalesce(v_adj ->> 'reference', ''), coalesce(v_adj ->> 'note', '')
    );
  end loop;

  insert into public.stock_counts (location_id, kind, personnel_id, personnel_name, counted_lines, adjusted_lines, note)
  values (p_location_id, 'location', v_person.id, v_person.full_name, p_counted_lines,
          jsonb_array_length(coalesce(p_adjustments, '[]'::jsonb)), trim(p_note))
  returning * into v_count;
  return v_count;
end $$;

-- Genel Sayım Onayı: stok miktarlarını değiştirmez; her depo için bir sayım kaydı oluşturur.
create or replace function public.confirm_general_count(
  p_personnel_id uuid,
  p_note         text
) returns setof public.stock_counts
language plpgsql
security definer
set search_path = public
as $$
declare
  v_person public.personnel;
begin
  v_person := public.assert_actor(p_personnel_id);
  if v_person.role <> 'admin' then
    raise exception 'Genel Sayım Onayı yalnızca Yönetici rolündedir.';
  end if;
  if length(trim(coalesce(p_note, ''))) < 3 then
    raise exception 'Genel sayım onayı için açıklama zorunludur (en az 3 karakter).';
  end if;
  return query
    insert into public.stock_counts (location_id, kind, personnel_id, personnel_name, note)
    select l.id, 'general', v_person.id, v_person.full_name, trim(p_note)
    from public.locations l
    order by l.sort_order
    returning *;
end $$;

-- -----------------------------------------------------------------------------
-- Kimlik: ilk kurulum, giriş kayıtları, personel yönetimi, lokasyon ekleme
-- TS karşılığı: src/lib/domain/accounts.ts / locations.ts (aynı kurallar).
-- -----------------------------------------------------------------------------

-- Giriş yapabilen aktif Yönetici yoksa uygulama ilk kurulum ekranını gösterir.
create or replace function public.setup_required() returns boolean
language sql stable security definer set search_path = public as $$
  select not exists (
    select 1 from public.personnel
     where role = 'admin' and active and deleted_at is null and auth_user_id is not null
  )
$$;

-- İlk Yönetici: istemci önce auth.signUp ile hesabı açar, sonra bu fonksiyonla personel kaydına bağlar.
-- Yalnızca kurulum gerekiyorken ve son 15 dakikada açılmış bir Auth hesabıyla çalışır.
-- Başlangıç verisindeki (seed.sql) giriş hesabı olmayan Yönetici kaydı varsa o kayıt sahiplenilir.
create or replace function public.bootstrap_admin(
  p_auth_user_id uuid,
  p_full_name    text,
  p_username     text,
  p_title        text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_email    text;
  v_created  timestamptz;
  v_id       uuid;
  v_username text := lower(trim(coalesce(p_username, '')));
  v_person   public.personnel;
begin
  perform pg_advisory_xact_lock(hashtext('ornek-depo:bootstrap-admin'));
  if not public.setup_required() then
    raise exception 'İlk kurulum zaten tamamlanmış. Giriş ekranını kullanın.';
  end if;
  if auth.uid() is not null and auth.uid() <> p_auth_user_id then
    raise exception 'Kurulum hesabı oturumla eşleşmiyor.';
  end if;
  select email, created_at into v_email, v_created from auth.users where id = p_auth_user_id;
  if not found or v_created < now() - interval '15 minutes' then
    raise exception 'Kurulum hesabı bulunamadı veya süresi geçti. İlk kurulumu yeniden başlatın.';
  end if;
  if length(trim(coalesce(p_full_name, ''))) < 2 then
    raise exception 'Ad soyad en az 2 karakter olmalı.';
  end if;
  if exists (select 1 from public.personnel where deleted_at is null and (username = v_username or lower(email) = v_username)) then
    raise exception 'Bu kullanıcı adı zaten kullanılıyor: %', v_username;
  end if;

  select id into v_id from public.personnel
   where role = 'admin' and auth_user_id is null and deleted_at is null
   order by created_at limit 1 for update;
  if v_id is null then
    insert into public.personnel (full_name, title, email, username, role, active, auth_user_id)
    values (trim(p_full_name), coalesce(nullif(trim(p_title), ''), 'Yönetici'), lower(v_email), v_username, 'admin', true, p_auth_user_id)
    returning id into v_id;
  else
    update public.personnel
       set full_name = trim(p_full_name), title = coalesce(nullif(trim(p_title), ''), title, 'Yönetici'),
           email = lower(v_email), username = v_username, active = true, auth_user_id = p_auth_user_id
     where id = v_id;
  end if;
  select * into v_person from public.personnel where id = v_id;
  perform public.log_activity('SETUP_COMPLETED', v_person, v_id, v_person.full_name,
                              format('İlk Yönetici hesabı oluşturuldu (%s).', v_username));
  return v_id;
end $$;

-- Kullanıcı adıyla girişte Auth için e-posta çözülür (yalnızca aktif, giriş hesabı olan kayıtlar).
create or replace function public.login_email(p_identifier text) returns text
language sql stable security definer set search_path = public as $$
  select u.email from public.personnel p join auth.users u on u.id = p.auth_user_id
   where p.deleted_at is null and p.username = lower(trim(p_identifier))
   limit 1
$$;

-- Başarısız giriş kaydı (anonim çağrılır). Log taşmasın diye dakikada en fazla 30 kayıt.
create or replace function public.log_failed_login(p_identifier text, p_reason text default 'hatalı giriş') returns void
language plpgsql security definer set search_path = public as $$
declare
  v_key    text := left(lower(trim(coalesce(p_identifier, ''))), 120);
  v_target public.personnel;
begin
  if (select count(*) from public.activity_log
       where type = 'LOGIN_FAILED' and created_at > now() - interval '1 minute') >= 30 then
    return;
  end if;
  select * into v_target from public.personnel
   where deleted_at is null and (username = v_key or lower(email) = v_key) limit 1;
  insert into public.activity_log (type, target_id, target_label, detail)
  values ('LOGIN_FAILED', v_target.id, v_target.full_name,
          format('Giriş adı: %s · %s', v_key, left(coalesce(p_reason, 'hatalı giriş'), 80)));
end $$;

-- Oturum olayları: giriş, çıkış, kullanıcının kendi şifresini değiştirmesi.
create or replace function public.log_session_event(p_type text) returns void
language plpgsql security definer set search_path = public as $$
declare
  v_person public.personnel;
begin
  if p_type not in ('LOGIN', 'LOGOUT', 'PASSWORD_CHANGED') then
    raise exception 'Geçersiz oturum olayı: %', p_type;
  end if;
  select * into v_person from public.personnel where id = public.current_personnel_id();
  if not found then
    raise exception 'Oturumdaki kullanıcının aktif personel kaydı yok.';
  end if;
  perform public.log_activity(p_type, v_person,
    case when p_type = 'PASSWORD_CHANGED' then v_person.id end,
    case when p_type = 'PASSWORD_CHANGED' then v_person.full_name end,
    case when p_type = 'PASSWORD_CHANGED' then 'Kullanıcı kendi şifresini değiştirdi.' end);
end $$;

-- Personel ekleme/düzenleme (yalnızca Yönetici). Yeni kullanıcıda p_auth_user_id zorunludur
-- (istemci auth.signUp ile hesabı açar). Rol/durum/alan değişiklikleri ayrı etkinlik kaydıdır.
create or replace function public.save_personnel(
  p_id           uuid,
  p_full_name    text,
  p_title        text,
  p_email        text,
  p_username     text,
  p_role         text,
  p_active       boolean,
  p_auth_user_id uuid default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_actor    public.personnel;
  v_before   public.personnel;
  v_after    public.personnel;
  v_username text := nullif(lower(trim(coalesce(p_username, ''))), '');
  v_email    text := nullif(lower(trim(coalesce(p_email, ''))), '');
  v_id       uuid;
  v_changes  text[] := '{}';
begin
  select * into v_actor from public.personnel where id = public.current_personnel_id() and role = 'admin';
  if not found then
    raise exception 'Personel yönetimi yalnızca Yönetici rolündedir.';
  end if;
  if length(trim(coalesce(p_full_name, ''))) < 2 then
    raise exception 'Ad soyad en az 2 karakter olmalı.';
  end if;
  if p_role not in ('admin', 'warehouse', 'viewer') then
    raise exception 'Geçersiz rol: %', p_role;
  end if;
  if p_id is not null then
    select * into v_before from public.personnel where id = p_id and deleted_at is null for update;
    if not found then
      raise exception 'Personel bulunamadı.';
    end if;
  elsif p_auth_user_id is null then
    raise exception 'Yeni kullanıcı için şifre belirleyin.';
  end if;
  if p_auth_user_id is not null and v_before.auth_user_id is not null and v_before.auth_user_id <> p_auth_user_id then
    raise exception 'Bu kullanıcının giriş hesabı zaten var. Şifre sıfırlama Supabase panelinden yapılır.';
  end if;
  if p_auth_user_id is not null and not exists (select 1 from auth.users where id = p_auth_user_id) then
    raise exception 'Giriş hesabı bulunamadı.';
  end if;
  if (coalesce(v_before.auth_user_id, p_auth_user_id) is not null) and v_username is null then
    raise exception 'Giriş yapabilmesi için kullanıcı adı zorunludur.';
  end if;
  if exists (select 1 from public.personnel
              where deleted_at is null and id is distinct from p_id
                and ((v_username is not null and (username = v_username or lower(email) = v_username))
                  or (v_email is not null and (lower(email) = v_email or username = v_email)))) then
    raise exception 'Bu kullanıcı adı veya e-posta başka bir kullanıcıda kayıtlı.';
  end if;
  if v_before.id = v_actor.id and not p_active then
    raise exception 'Kendi hesabınızı pasife alamazsınız.';
  end if;
  if v_before.role = 'admin' and v_before.active and v_before.auth_user_id is not null
     and (p_role <> 'admin' or not p_active)
     and not exists (select 1 from public.personnel
                      where role = 'admin' and active and deleted_at is null and auth_user_id is not null and id <> v_before.id) then
    raise exception 'Sistemde giriş yapabilen en az bir aktif Yönetici kalmalıdır.';
  end if;

  if p_id is null then
    insert into public.personnel (full_name, title, email, username, role, active, auth_user_id)
    values (trim(p_full_name), nullif(trim(p_title), ''), v_email, v_username, p_role, p_active, p_auth_user_id)
    returning id into v_id;
    select * into v_after from public.personnel where id = v_id;
    perform public.log_activity('USER_CREATED', v_actor, v_id, v_after.full_name,
      format('%s · kullanıcı adı: %s%s', public.role_label(p_role), coalesce(v_username, '—'), case when p_active then '' else ' · pasif' end));
    return v_id;
  end if;

  update public.personnel
     set full_name = trim(p_full_name), title = nullif(trim(p_title), ''), email = v_email, username = v_username,
         role = p_role, active = p_active, auth_user_id = coalesce(auth_user_id, p_auth_user_id)
   where id = p_id
   returning * into v_after;

  if v_before.role <> v_after.role then
    perform public.log_activity('ROLE_CHANGED', v_actor, p_id, v_after.full_name,
      format('%s → %s', public.role_label(v_before.role), public.role_label(v_after.role)));
  end if;
  if v_before.active <> v_after.active then
    perform public.log_activity('STATUS_CHANGED', v_actor, p_id, v_after.full_name,
      case when v_after.active then 'Pasif → Aktif' else 'Aktif → Pasif' end);
  end if;
  if v_before.full_name <> v_after.full_name then
    v_changes := v_changes || format('ad: %s → %s', v_before.full_name, v_after.full_name);
  end if;
  if v_before.title is distinct from v_after.title then v_changes := v_changes || 'unvan'::text; end if;
  if v_before.email is distinct from v_after.email then
    v_changes := v_changes || format('e-posta: %s → %s', coalesce(v_before.email, '—'), coalesce(v_after.email, '—'));
  end if;
  if v_before.username is distinct from v_after.username then
    v_changes := v_changes || format('kullanıcı adı: %s → %s', coalesce(v_before.username, '—'), coalesce(v_after.username, '—'));
  end if;
  if cardinality(v_changes) > 0 then
    perform public.log_activity('USER_UPDATED', v_actor, p_id, v_after.full_name, array_to_string(v_changes, ' · '));
  end if;
  if v_before.auth_user_id is null and v_after.auth_user_id is not null then
    perform public.log_activity('PASSWORD_SET', v_actor, p_id, v_after.full_name, 'Giriş hesabı açıldı.');
  end if;
  return p_id;
end $$;

-- Kullanıcı silme (yalnızca Yönetici). Kayıt silinmiş işaretlenir, Auth hesabı kaldırılır;
-- hareket/sayım kayıtlarındaki adı değişmez. Kişi kendini ve son aktif Yöneticiyi silemez.
create or replace function public.delete_personnel(p_id uuid) returns void
language plpgsql security definer set search_path = public, auth as $$
declare
  v_actor  public.personnel;
  v_target public.personnel;
begin
  select * into v_actor from public.personnel where id = public.current_personnel_id() and role = 'admin';
  if not found then
    raise exception 'Kullanıcı silme yalnızca Yönetici rolündedir.';
  end if;
  select * into v_target from public.personnel where id = p_id and deleted_at is null for update;
  if not found then
    raise exception 'Personel bulunamadı.';
  end if;
  if v_target.id = v_actor.id then
    raise exception 'Kendi hesabınızı silemezsiniz.';
  end if;
  if v_target.role = 'admin' and v_target.active and v_target.auth_user_id is not null
     and not exists (select 1 from public.personnel
                      where role = 'admin' and active and deleted_at is null and auth_user_id is not null and id <> v_target.id) then
    raise exception 'Son aktif Yönetici silinemez.';
  end if;
  update public.personnel set deleted_at = now(), active = false, auth_user_id = null where id = p_id;
  if v_target.auth_user_id is not null then
    delete from auth.users where id = v_target.auth_user_id;
  end if;
  perform public.log_activity('USER_DELETED', v_actor, p_id, v_target.full_name,
    format('%s · kullanıcı adı: %s', public.role_label(v_target.role), coalesce(v_target.username, '—')));
end $$;

-- Yeni lokasyon (yalnızca Yönetici). Sıra numarası en sona eklenir.
create or replace function public.create_location(
  p_code        text,
  p_name        text,
  p_short_name  text default null,
  p_description text default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_actor public.personnel;
  v_code  text := upper(trim(coalesce(p_code, '')));
  v_name  text := trim(coalesce(p_name, ''));
  v_id    uuid;
begin
  select * into v_actor from public.personnel where id = public.current_personnel_id() and role = 'admin';
  if not found then
    raise exception 'Lokasyon ekleme yalnızca Yönetici rolündedir.';
  end if;
  if v_code !~ '^[A-Z0-9][A-Z0-9-]{1,11}$' then
    raise exception 'Lokasyon kodu 2-12 karakter olmalı; büyük harf, rakam ve tire içerebilir (ör. D27).';
  end if;
  if length(v_name) < 2 or length(v_name) > 60 then
    raise exception 'Lokasyon adı 2-60 karakter olmalı.';
  end if;
  if exists (select 1 from public.locations where code = v_code) then
    raise exception 'Bu lokasyon kodu zaten kullanılıyor: %', v_code;
  end if;
  if exists (select 1 from public.locations where lower(name) = lower(v_name)) then
    raise exception 'Bu adla bir lokasyon zaten var: %', v_name;
  end if;
  insert into public.locations (code, name, short_name, description, sort_order)
  values (v_code, v_name, coalesce(nullif(trim(p_short_name), ''), left(v_name, 24)), nullif(trim(p_description), ''),
          (select coalesce(max(sort_order), 0) + 1 from public.locations))
  returning id into v_id;
  perform public.log_activity('LOCATION_CREATED', v_actor, v_id, v_name, format('Kod: %s', v_code));
  return v_id;
end $$;

-- Yeni ürün kategorisi (yalnızca Yönetici). Önek boşsa uygulama addan önerip gönderir.
create or replace function public.create_category(p_label text, p_sku_prefix text) returns text
language plpgsql security definer set search_path = public as $$
declare
  v_actor  public.personnel;
  v_label  text := trim(coalesce(p_label, ''));
  v_prefix text := upper(trim(coalesce(p_sku_prefix, '')));
  v_key    text;
  v_owner  text;
begin
  select * into v_actor from public.personnel where id = public.current_personnel_id() and role = 'admin';
  if not found then
    raise exception 'Kategori ekleme yalnızca Yönetici rolündedir.';
  end if;
  if length(v_label) < 2 or length(v_label) > 40 then
    raise exception 'Kategori adı 2-40 karakter olmalı.';
  end if;
  if v_prefix !~ '^[A-Z]{2,4}$' then
    raise exception 'SKU öneki 2-4 büyük harf olmalı (A-Z, Türkçe karakter kullanmayın).';
  end if;
  if exists (select 1 from public.product_categories where lower(label) = lower(v_label)) then
    raise exception 'Bu adla bir kategori zaten var: %', v_label;
  end if;
  select label into v_owner from public.product_categories where sku_prefix = v_prefix;
  if found then
    raise exception 'Bu SKU öneki zaten "%" kategorisinde kullanılıyor: %', v_owner, v_prefix;
  end if;
  v_key := 'cat_' || lower(v_prefix);
  if exists (select 1 from public.product_categories where key = v_key) then
    raise exception 'Bu SKU öneki kullanılamaz: %', v_prefix;
  end if;
  insert into public.product_categories (key, label, sku_prefix, sort_order, is_system)
  values (v_key, v_label, v_prefix, (select coalesce(max(sort_order), 0) + 1 from public.product_categories), false);
  perform public.log_activity('CATEGORY_CREATED', v_actor, null, v_label, format('SKU öneki: %s', v_prefix));
  return v_key;
end $$;

-- Yeni ürün kartı + isteğe bağlı açılış stoğu (tek transaction; hareket reddedilirse kart da oluşmaz).
-- TS karşılığı: src/lib/domain/catalog.ts → saveProduct (yeni kart). Açılış girişi apply_stock_movement ile yazılır.
create or replace function public.create_product(
  p_personnel_id       uuid,
  p_sku                text,
  p_name               text,
  p_brand              text,
  p_model              text,
  p_category           text,
  p_unit               text,
  p_critical_threshold int,
  p_is_serialized      boolean,
  p_description        text,
  p_opening_location   uuid    default null,
  p_opening_quantity   int     default 0,
  p_opening_serials    text[]  default '{}',
  p_opening_reference  text    default null
) returns uuid
language plpgsql security definer set search_path = public as $$
declare
  v_actor public.personnel;
  v_sku   text := upper(trim(coalesce(p_sku, '')));
  v_id    uuid;
begin
  v_actor := public.assert_actor(p_personnel_id);
  if v_actor.role <> 'admin' then
    raise exception 'Ürün kartı yönetimi yalnızca Yönetici rolündedir.';
  end if;
  if not exists (select 1 from public.product_categories where key = p_category) then
    raise exception 'Kategori bulunamadı.';
  end if;
  if exists (select 1 from public.products where sku = v_sku) then
    raise exception 'Bu SKU zaten kullanılıyor: %', v_sku;
  end if;
  insert into public.products (sku, name, brand, model, category, unit, critical_threshold, is_serialized, description, active)
  values (v_sku, trim(p_name), nullif(trim(p_brand), ''), nullif(trim(p_model), ''), p_category, p_unit,
          p_critical_threshold, p_is_serialized, nullif(trim(p_description), ''), true)
  returning id into v_id;

  if p_opening_location is not null then
    if p_is_serialized and coalesce(array_length(p_opening_serials, 1), 0) = 0 then
      raise exception 'Açılış stoğu için en az bir seri numarası girin veya bölümü boş bırakın.';
    end if;
    if not p_is_serialized and coalesce(p_opening_quantity, 0) < 1 then
      raise exception 'Açılış miktarı en az 1 olmalı veya bölümü boş bırakın.';
    end if;
    perform public.apply_stock_movement(
      'IN', v_id, case when p_is_serialized then 0 else p_opening_quantity end, null, p_opening_location,
      case when p_is_serialized then p_opening_serials else '{}'::text[] end,
      p_personnel_id, nullif(trim(p_opening_reference), ''), 'Ürün kartı açılışında girilen başlangıç stoğu');
  end if;
  return v_id;
end $$;

-- -----------------------------------------------------------------------------
-- Erişim (RLS)
-- Okuma yalnızca giriş yapmış ve aktif personel kaydı olan kullanıcılara açıktır (anon hiçbir tabloyu okuyamaz).
-- Stok tabloları yalnızca apply_stock_movement, sayım kayıtları confirm_* ile değişir.
-- Ürün kartlarını yalnızca Yönetici yazar (yeni kart create_product ile); personel, lokasyon ve
-- kategori yalnızca RPC'lerle değişir.
-- Etkinlik logunu yalnızca Yönetici okur; kayıtlar yalnızca fonksiyonlarla eklenir.
-- -----------------------------------------------------------------------------
alter table public.locations       enable row level security;
alter table public.product_categories enable row level security;
alter table public.personnel       enable row level security;
alter table public.products        enable row level security;
alter table public.stock_levels    enable row level security;
alter table public.serial_items    enable row level security;
alter table public.stock_movements enable row level security;
alter table public.stock_counts    enable row level security;
alter table public.activity_log    enable row level security;

drop policy if exists "okuma" on public.locations;
drop policy if exists "okuma" on public.product_categories;
drop policy if exists "okuma" on public.personnel;
drop policy if exists "okuma" on public.products;
drop policy if exists "okuma" on public.stock_levels;
drop policy if exists "okuma" on public.serial_items;
drop policy if exists "okuma" on public.stock_movements;
drop policy if exists "okuma" on public.stock_counts;
drop policy if exists "okuma" on public.activity_log;
create policy "okuma" on public.locations       for select to authenticated using (public.current_personnel_id() is not null);
create policy "okuma" on public.product_categories for select to authenticated using (public.current_personnel_id() is not null);
create policy "okuma" on public.personnel       for select to authenticated using (public.current_personnel_id() is not null);
create policy "okuma" on public.products        for select to authenticated using (public.current_personnel_id() is not null);
create policy "okuma" on public.stock_levels    for select to authenticated using (public.current_personnel_id() is not null);
create policy "okuma" on public.serial_items    for select to authenticated using (public.current_personnel_id() is not null);
create policy "okuma" on public.stock_movements for select to authenticated using (public.current_personnel_id() is not null);
create policy "okuma" on public.stock_counts    for select to authenticated using (public.current_personnel_id() is not null);
create policy "okuma" on public.activity_log    for select to authenticated using (public.is_admin());

drop policy if exists "kart yazma" on public.products;
drop policy if exists "kart guncelleme" on public.products;
drop policy if exists "kart yazma" on public.personnel;
drop policy if exists "kart guncelleme" on public.personnel;
create policy "kart yazma"      on public.products for insert to authenticated with check (public.is_admin());
create policy "kart guncelleme" on public.products for update to authenticated using (public.is_admin()) with check (public.is_admin());

revoke insert, update, delete on public.stock_levels, public.serial_items, public.stock_movements, public.stock_counts, public.activity_log from anon, authenticated;
revoke insert, update, delete on public.personnel, public.locations, public.product_categories from anon, authenticated;
revoke delete on public.products from anon, authenticated;
revoke insert, update on public.products from anon;

revoke execute on function public.apply_stock_movement(text, uuid, int, uuid, uuid, text[], uuid, text, text) from public;
grant  execute on function public.apply_stock_movement(text, uuid, int, uuid, uuid, text[], uuid, text, text) to authenticated;
revoke execute on function public.confirm_stock_count(uuid, uuid, text, int, jsonb) from public;
grant  execute on function public.confirm_stock_count(uuid, uuid, text, int, jsonb) to authenticated;
revoke execute on function public.confirm_general_count(uuid, text) from public;
grant  execute on function public.confirm_general_count(uuid, text) to authenticated;

revoke execute on function public.assert_actor(uuid) from public;
revoke execute on function public.log_activity(text, public.personnel, uuid, text, text) from public;
revoke execute on function public.save_personnel(uuid, text, text, text, text, text, boolean, uuid) from public;
grant  execute on function public.save_personnel(uuid, text, text, text, text, text, boolean, uuid) to authenticated;
revoke execute on function public.delete_personnel(uuid) from public;
grant  execute on function public.delete_personnel(uuid) to authenticated;
revoke execute on function public.create_category(text, text) from public;
grant  execute on function public.create_category(text, text) to authenticated;
revoke execute on function public.create_product(uuid, text, text, text, text, text, text, int, boolean, text, uuid, int, text[], text) from public;
grant  execute on function public.create_product(uuid, text, text, text, text, text, text, int, boolean, text, uuid, int, text[], text) to authenticated;
revoke execute on function public.create_location(text, text, text, text) from public;
grant  execute on function public.create_location(text, text, text, text) to authenticated;
revoke execute on function public.log_session_event(text) from public;
grant  execute on function public.log_session_event(text) to authenticated;
-- Giriş öncesi (anon) çağrılabilenler:
revoke execute on function public.setup_required() from public;
grant  execute on function public.setup_required() to anon, authenticated;
revoke execute on function public.bootstrap_admin(uuid, text, text, text) from public;
grant  execute on function public.bootstrap_admin(uuid, text, text, text) to anon, authenticated;
revoke execute on function public.login_email(text) from public;
grant  execute on function public.login_email(text) to anon, authenticated;
revoke execute on function public.log_failed_login(text, text) from public;
grant  execute on function public.log_failed_login(text, text) to anon, authenticated;
