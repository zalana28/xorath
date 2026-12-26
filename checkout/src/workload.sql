SELECT pg_current_xact_id();
-- Recompute one search score for each product by aggregating 16 text variants.
INSERT INTO ranking
SELECT i, sum(ts_rank_cd(to_tsvector('english',
  repeat('Waterproof day pack for long journeys, chest strap, fleece pocket, spare rain cover, reinforced base and two secure bottle holders. ',3)
  || (i*17+j)::text), to_tsquery('english','waterproof & pack'))*10000)::int
FROM generate_series(1,20000) AS i CROSS JOIN generate_series(1,16) AS j GROUP BY i;
