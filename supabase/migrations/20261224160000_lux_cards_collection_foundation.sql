-- LUX CARDS collection domain. Kept separate from the existing cosmetic items/cases.
create table public.lux_card_series (
  id text primary key check (id in ('royal_dynasty','legendary_symbols','shadow_elite','eternal_warriors')),
  name text not null,
  emblem text not null,
  sort smallint not null unique check (sort between 1 and 4)
);

insert into public.lux_card_series(id,name,emblem,sort) values
  ('royal_dynasty','ROYAL DYNASTY','crown',1),
  ('legendary_symbols','LEGENDARY SYMBOLS','crest',2),
  ('shadow_elite','SHADOW ELITE','mask',3),
  ('eternal_warriors','ETERNAL WARRIORS','sword_shield',4);

create table public.lux_card_rarities (
  id text primary key check (id in ('common','uncommon','rare','epic','legendary','mythic','divine')),
  sort smallint not null unique check (sort between 1 and 7),
  material text not null,
  color text not null
);

insert into public.lux_card_rarities(id,sort,material,color) values
  ('common',1,'matte silver and graphite','#8b929a'),
  ('uncommon',2,'silver and emerald enamel','#41a77d'),
  ('rare',3,'rhodium and sapphire','#5287d7'),
  ('epic',4,'dark platinum and amethyst','#9a70c7'),
  ('legendary',5,'18K gold','#d6ad55'),
  ('mythic',6,'black titanium, pink platinum and mother of pearl','#cc77a7'),
  ('divine',7,'white gold and champagne platinum','#e8d9b7');

create table public.lux_card_catalog (
  id text primary key check (id ~ '^[a-z0-9_]{3,48}$'),
  series_id text not null references public.lux_card_series(id),
  rarity_id text not null references public.lux_card_rarities(id),
  title text not null check (length(btrim(title)) between 3 and 100),
  subtitle text not null check (length(btrim(subtitle)) between 3 and 100),
  art_key text not null unique check (length(btrim(art_key)) between 3 and 120),
  active boolean not null default true,
  created_at timestamptz not null default now(),
  unique(series_id,rarity_id,title)
);
create index lux_card_catalog_series on public.lux_card_catalog(series_id,rarity_id,id) where active;

-- One row is the protected original for this player/card, and holds its level and XP.
create table public.lux_card_collection (
  id bigint generated always as identity primary key,
  player_id uuid not null references public.players(id) on delete cascade,
  card_id text not null references public.lux_card_catalog(id),
  level smallint not null default 1 check (level between 1 and 50),
  card_xp integer not null default 0 check (card_xp >= 0),
  acquired_at timestamptz not null default now(),
  source text not null check (source in ('case','quest','event','admin')),
  source_id text,
  unique(player_id,card_id),
  unique(id,player_id,card_id),
  unique(id,player_id)
);
create index lux_card_collection_player on public.lux_card_collection(player_id,card_id);

-- Every extra copy is a separate spendable instance. Originals never live here.
create table public.lux_card_duplicates (
  id bigint generated always as identity primary key,
  collection_id bigint not null,
  player_id uuid not null,
  card_id text not null,
  acquired_at timestamptz not null default now(),
  source text not null check (source in ('case','quest','event','admin')),
  source_id text,
  foreign key(collection_id,player_id,card_id)
    references public.lux_card_collection(id,player_id,card_id) on delete cascade
);
create index lux_card_duplicates_player_card on public.lux_card_duplicates(player_id,card_id,id);

create table public.lux_card_fragment_wallet (
  player_id uuid primary key references public.players(id) on delete cascade,
  balance bigint not null default 0 check (balance >= 0),
  updated_at timestamptz not null default now()
);
create table public.lux_card_fragment_ledger (
  id bigint generated always as identity primary key,
  player_id uuid not null references public.players(id) on delete cascade,
  amount bigint not null check (amount <> 0),
  balance_before bigint not null check (balance_before >= 0),
  balance_after bigint not null check (balance_after >= 0),
  reason text not null check (reason in ('duplicate_exchange','fragment_case','quest','achievement','event','admin')),
  request_id uuid not null,
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique(player_id,request_id),
  check (balance_after = balance_before + amount)
);
create index lux_card_fragment_ledger_player on public.lux_card_fragment_ledger(player_id,id desc);

create table public.lux_card_pity (
  player_id uuid primary key references public.players(id) on delete cascade,
  consecutive_card_cases integer not null default 0 check (consecutive_card_cases between 0 and 200),
  guaranteed_case_ready boolean not null default false,
  updated_at timestamptz not null default now()
);

create table public.lux_card_cases (
  id text primary key check (id in ('standard','premium','rare','epic','legendary','daily','seasonal','mythic_divine','fragments')),
  name text not null,
  price integer not null check (price >= 0),
  case_kind text not null check (case_kind in ('card','guaranteed_card','fragments')),
  active boolean not null default false,
  starts_at timestamptz,
  ends_at timestamptz,
  sort smallint not null unique,
  check ((starts_at is null) = (ends_at is null)),
  check (ends_at is null or ends_at > starts_at)
);

create table public.lux_card_case_odds (
  case_id text not null references public.lux_card_cases(id),
  rarity_id text not null references public.lux_card_rarities(id),
  weight integer not null check (weight between 0 and 10000),
  primary key(case_id,rarity_id)
);

create table public.lux_card_openings (
  id bigint generated always as identity primary key,
  player_id uuid not null references public.players(id) on delete cascade,
  request_id uuid not null,
  case_id text not null references public.lux_card_cases(id),
  result_kind text not null check (result_kind in ('card','duplicate','fragments')),
  card_id text references public.lux_card_catalog(id),
  rarity_id text references public.lux_card_rarities(id),
  fragments bigint check (fragments is null or fragments > 0),
  pity_before integer not null check (pity_before between 0 and 200),
  pity_after integer not null check (pity_after between 0 and 200),
  price integer not null check (price >= 0),
  created_at timestamptz not null default now(),
  unique(player_id,request_id),
  check ((result_kind in ('card','duplicate') and card_id is not null and rarity_id is not null and fragments is null)
      or (result_kind = 'fragments' and card_id is null and rarity_id is null and fragments is not null))
);
create index lux_card_openings_player on public.lux_card_openings(player_id,id desc);
create unique index lux_card_daily_once on public.lux_card_openings(player_id,case_id,((created_at at time zone 'Europe/Moscow')::date)) where case_id='daily';

create table public.lux_card_operations (
  id bigint generated always as identity primary key,
  player_id uuid not null references public.players(id) on delete cascade,
  request_id uuid not null,
  operation text not null check (operation in ('xp','upgrade','duplicate_exchange','pin','case_open','fragment_case')),
  details jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  unique(player_id,request_id)
);
create index lux_card_operations_player on public.lux_card_operations(player_id,id desc);

create table public.lux_card_xp_ledger (
  id bigint generated always as identity primary key,
  player_id uuid not null,
  collection_id bigint not null,
  amount integer not null check (amount > 0),
  source text not null check (source in ('minigame','pvp_win','pvp_loss','pve','quest_easy','quest_medium','quest_hard','quest_special','admin')),
  source_event text not null,
  request_id uuid not null,
  created_at timestamptz not null default now(),
  foreign key(collection_id,player_id) references public.lux_card_collection(id,player_id) on delete cascade,
  unique(player_id,request_id),
  unique(player_id,source,source_event)
);
create index lux_card_xp_player on public.lux_card_xp_ledger(player_id,id desc);

create table public.lux_card_upgrade_history (
  id bigint generated always as identity primary key,
  player_id uuid not null,
  collection_id bigint not null,
  card_id text not null,
  from_level smallint not null check (from_level between 1 and 49),
  to_level smallint not null check (to_level = from_level + 1),
  payment_method text not null check (payment_method in ('duplicates','fragments')),
  duplicates_spent integer not null default 0 check (duplicates_spent >= 0),
  fragments_spent integer not null default 0 check (fragments_spent >= 0),
  request_id uuid not null,
  created_at timestamptz not null default now(),
  foreign key(collection_id,player_id,card_id) references public.lux_card_collection(id,player_id,card_id) on delete cascade,
  unique(player_id,request_id),
  check ((payment_method='duplicates' and duplicates_spent>0 and fragments_spent=0)
      or (payment_method='fragments' and fragments_spent>0 and duplicates_spent=0))
);

create table public.lux_card_profile_pins (
  player_id uuid not null references public.players(id) on delete cascade,
  slot smallint not null check (slot in (1,2)),
  collection_id bigint not null,
  primary key(player_id,slot),
  unique(player_id,collection_id),
  foreign key(collection_id,player_id) references public.lux_card_collection(id,player_id) on delete cascade
);

-- Odds and progression values are configuration, versioned separately from existing LUXURY systems.
insert into public.lux_card_cases(id,name,price,case_kind,sort) values
 ('standard','Standard Card Case',100,'card',1),('premium','Premium Card Case',300,'card',2),
 ('rare','Rare Card Case',600,'card',3),('epic','Epic Card Case',1000,'card',4),
 ('legendary','Legendary Card Case',1800,'card',5),('daily','Daily Card Case',0,'card',6),
 ('seasonal','Seasonal Card Case',800,'card',7),('mythic_divine','Mythic & Divine Case',0,'guaranteed_card',8),
 ('fragments','LUX FRAGMENTS CASE',600,'fragments',9);

create table public.lux_card_config (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
insert into public.lux_card_config(key,value) values
 ('levels','{"max":50,"xp_base":100,"xp_step":20}'),
 ('duplicate_exchange','{"common":5,"uncommon":10,"rare":15,"epic":25,"legendary":40,"mythic":60,"divine":90}'),
 ('upgrade_costs','{"common":[[1,10],[2,15],[2,20],[3,25],[3,30]],"uncommon":[[1,15],[2,23],[2,30],[3,38],[3,45]],"rare":[[1,20],[2,30],[2,40],[3,50],[3,60]],"epic":[[2,30],[3,45],[4,60],[5,75],[6,90]],"legendary":[[2,40],[3,60],[4,80],[5,100],[6,120]],"mythic":[[3,55],[5,83],[6,110],[8,138],[9,165]],"divine":[[4,75],[6,113],[8,150],[10,188],[12,225]]}'),
 ('fragment_case','{"price":600,"outcomes":[[5,2000],[10,1700],[15,1400],[20,1100],[25,900],[30,700],[40,600],[45,400],[50,350],[60,280],[70,200],[80,150],[90,120],[100,100]]}'),
 ('pity','{"threshold":200,"mythic":8500,"divine":1500}'),
 ('card_case_odds','{"standard":[5500,2500,1400,500,90,9,1],"premium":[3500,3000,2200,1000,250,45,5],"rare":[2000,2500,3000,1700,600,180,20],"epic":[1000,2000,3500,2200,1000,250,50],"legendary":[0,1000,3000,3000,1800,900,300],"daily":[6000,2500,1000,400,80,18,2],"seasonal":[3000,2500,2200,1400,600,250,50]}');

alter table public.lux_card_series enable row level security;
alter table public.lux_card_rarities enable row level security;
alter table public.lux_card_catalog enable row level security;
alter table public.lux_card_collection enable row level security;
alter table public.lux_card_duplicates enable row level security;
alter table public.lux_card_fragment_wallet enable row level security;
alter table public.lux_card_fragment_ledger enable row level security;
alter table public.lux_card_pity enable row level security;
alter table public.lux_card_cases enable row level security;
alter table public.lux_card_case_odds enable row level security;
alter table public.lux_card_openings enable row level security;
alter table public.lux_card_operations enable row level security;
alter table public.lux_card_xp_ledger enable row level security;
alter table public.lux_card_upgrade_history enable row level security;
alter table public.lux_card_profile_pins enable row level security;
alter table public.lux_card_config enable row level security;
revoke all on public.lux_card_series,public.lux_card_rarities,public.lux_card_catalog,
 public.lux_card_collection,public.lux_card_duplicates,public.lux_card_fragment_wallet,
 public.lux_card_fragment_ledger,public.lux_card_pity,public.lux_card_cases,
 public.lux_card_case_odds,public.lux_card_openings,public.lux_card_operations,
 public.lux_card_xp_ledger,public.lux_card_upgrade_history,public.lux_card_profile_pins,
 public.lux_card_config from anon,authenticated;
