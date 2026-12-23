CREATE TABLE note (id text, created_at timestamptz NOT NULL DEFAULT now(), CHECK (id <> ''));
