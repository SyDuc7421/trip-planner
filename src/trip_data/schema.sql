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
    UNIQUE (city, url)  -- một bài có thể nói về nhiều thành phố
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

-- Câu trả lời của người duyệt, giữ lại để lần crawl sau không hỏi lại.
CREATE TABLE IF NOT EXISTS merge_decision (
    source_id integer NOT NULL REFERENCES source ON DELETE CASCADE,
    norm_name text NOT NULL,
    street_key text NOT NULL,
    place_id integer NOT NULL REFERENCES place ON DELETE CASCADE,
    PRIMARY KEY (source_id, norm_name, street_key)
);

CREATE TABLE IF NOT EXISTS google_candidate (
    google_place_id text PRIMARY KEY,
    status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'added', 'ignored'))
);
