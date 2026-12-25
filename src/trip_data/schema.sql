CREATE TABLE IF NOT EXISTS source (
    id serial PRIMARY KEY,
    city text NOT NULL,
    url text NOT NULL,
    requested_url text,
    domain text NOT NULL,
    title text NOT NULL,
    published_on date,
    fetched_at timestamptz NOT NULL DEFAULT now(),
    sponsored boolean NOT NULL DEFAULT false,
    shingles bigint[] NOT NULL DEFAULT '{}',
    UNIQUE (city, url)  -- one article can cover several cities
);

CREATE TABLE IF NOT EXISTS place (
    id serial PRIMARY KEY,
    city text NOT NULL,
    name text NOT NULL,
    norm_name text NOT NULL,
    address text,
    street_key text,
    kind text NOT NULL CHECK (kind IN ('food', 'cafe', 'sight', 'activity')),
    indoor boolean,
    opening_hours text,
    phone text,
    lat double precision,
    lng double precision,
    google_place_id text UNIQUE,
    verdict text NOT NULL DEFAULT 'unreviewed'
        CHECK (verdict IN ('unreviewed', 'normal', 'suspect', 'seeded')),
    verdict_note text,
    access_ok boolean,
    access_note text,
    risky boolean,
    licence_ok boolean
);
CREATE INDEX IF NOT EXISTS place_city_norm_name ON place (city, norm_name);

CREATE TABLE IF NOT EXISTS mention (
    place_id integer NOT NULL REFERENCES place ON DELETE CASCADE,
    source_id integer NOT NULL REFERENCES source ON DELETE CASCADE,
    own_business boolean NOT NULL DEFAULT false,
    quote text NOT NULL CHECK (length(quote) <= 200),
    PRIMARY KEY (place_id, source_id)
);

CREATE TABLE IF NOT EXISTS price (
    id serial PRIMARY KEY,
    place_id integer NOT NULL REFERENCES place ON DELETE CASCADE,
    item text NOT NULL,
    low integer NOT NULL,
    high integer NOT NULL,
    unit text NOT NULL CHECK (unit IN ('person', 'item', 'group', 'night', 'day')),
    day_type text NOT NULL CHECK (day_type IN ('weekday', 'weekend', 'holiday', 'unknown')),
    origin text NOT NULL CHECK (origin IN ('blog', 'phone', 'trip')),
    source_id integer REFERENCES source ON DELETE CASCADE,
    observed_on date,
    CHECK (low > 0 AND high >= low),
    CHECK ((origin = 'blog') = (source_id IS NOT NULL))
);

CREATE TABLE IF NOT EXISTS phone_check (
    id serial PRIMARY KEY,
    place_id integer NOT NULL REFERENCES place ON DELETE CASCADE,
    called_on date NOT NULL,
    reached boolean NOT NULL,
    still_open boolean,
    note text
);

CREATE TABLE IF NOT EXISTS crowd (
    place_id integer NOT NULL REFERENCES place ON DELETE CASCADE,
    daypart text NOT NULL CHECK (daypart IN ('morning', 'noon', 'afternoon', 'evening')),
    day_type text NOT NULL CHECK (day_type IN ('weekday', 'weekend', 'holiday', 'unknown')),
    level text NOT NULL CHECK (level IN ('quiet', 'medium', 'busy', 'unknown')),
    PRIMARY KEY (place_id, daypart, day_type)
);

CREATE TABLE IF NOT EXISTS merge_queue (
    id serial PRIMARY KEY,
    source_id integer NOT NULL REFERENCES source ON DELETE CASCADE,
    fact jsonb NOT NULL,
    candidate_ids integer[] NOT NULL,
    resolved boolean NOT NULL DEFAULT false
);

-- Reviewer answers, kept so later crawls do not ask again.
CREATE TABLE IF NOT EXISTS merge_decision (
    source_id integer NOT NULL REFERENCES source ON DELETE CASCADE,
    norm_name text NOT NULL,
    street_key text NOT NULL,
    place_id integer NOT NULL REFERENCES place ON DELETE CASCADE,
    PRIMARY KEY (source_id, norm_name, street_key)
);

-- Article text, private: never exported. A new row is added when the text changes.
CREATE TABLE IF NOT EXISTS raw_page (
    id serial PRIMARY KEY,
    source_id integer NOT NULL REFERENCES source ON DELETE CASCADE,
    title text NOT NULL,
    text text NOT NULL,
    content_hash text NOT NULL,
    etag text,
    last_modified text,
    fetched_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS raw_page_source ON raw_page (source_id, id);

-- LLM answers before checking, kept so the same text is never paid for twice.
CREATE TABLE IF NOT EXISTS extraction (
    id serial PRIMARY KEY,
    raw_page_id integer NOT NULL REFERENCES raw_page ON DELETE CASCADE,
    prompt_version text NOT NULL,
    model text NOT NULL,
    answer jsonb NOT NULL,
    dropped text[] NOT NULL DEFAULT '{}',
    tokens_in integer,
    tokens_out integer,
    created_at timestamptz NOT NULL DEFAULT now(),
    UNIQUE (raw_page_id, prompt_version, model)
);

-- What each article says. source_id is null for values older than this table.
CREATE TABLE IF NOT EXISTS fact (
    id serial PRIMARY KEY,
    place_id integer NOT NULL REFERENCES place ON DELETE CASCADE,
    source_id integer REFERENCES source ON DELETE CASCADE,
    field text NOT NULL CHECK (field IN ('address', 'opening_hours', 'indoor')),
    value jsonb NOT NULL,
    UNIQUE NULLS NOT DISTINCT (place_id, source_id, field)
);

-- What a person decided. Rows are only added: the latest one per field is in force, and a null value cancels it.
CREATE TABLE IF NOT EXISTS decision (
    id serial PRIMARY KEY,
    place_id integer NOT NULL REFERENCES place ON DELETE CASCADE,
    field text NOT NULL CHECK (field IN (
        'address', 'opening_hours', 'indoor', 'phone', 'verdict', 'access_ok', 'risky', 'licence_ok', 'recommended', 'hidden')),
    value jsonb,
    basis text NOT NULL CHECK (basis IN ('phone', 'visit', 'official', 'research', 'legacy')),
    note text,
    decided_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS decision_place_field ON decision (place_id, field, id);

-- One-time data changes that already ran.
CREATE TABLE IF NOT EXISTS data_migration (
    name text PRIMARY KEY,
    ran_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE IF NOT EXISTS google_candidate (
    google_place_id text PRIMARY KEY,
    status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'added', 'ignored'))
);
