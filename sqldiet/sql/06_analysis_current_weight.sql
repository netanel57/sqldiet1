-- Performance analysis: two ways to get each user's current (latest) weight.
-- Not part of the install. Run by hand after there is data in weight_log:
--   mysql -u root -p sqldiet < sql/06_analysis_current_weight.sql
-- The view user_current_weight (03_views.sql) uses formulation A.
USE sqldiet;

-- A. Correlated subquery: for every row, find the MAX(log_date) of the same user.
--    Uses the PK (user_id, log_date), so the inner MAX is a single index lookup.
EXPLAIN ANALYZE
SELECT w.user_id, w.weight_kg, w.log_date
FROM weight_log w
WHERE w.log_date = (SELECT MAX(w2.log_date)
                    FROM weight_log w2
                    WHERE w2.user_id = w.user_id);

-- B. Window function: number each user's weigh-ins from newest to oldest and keep number 1.
--    One pass over weight_log, but it materializes and sorts the whole table.
EXPLAIN ANALYZE
SELECT r.user_id, r.weight_kg, r.log_date
FROM (
  SELECT w.user_id, w.weight_kg, w.log_date,
         ROW_NUMBER() OVER (PARTITION BY w.user_id ORDER BY w.log_date DESC) AS rn
  FROM weight_log w
) AS r
WHERE r.rn = 1;

-- The same two formulations for a single user, the way the dashboard calls it (user_id = 1).
-- In B, MySQL 8.0.22+ can push user_id = 1 into the derived table because it is the PARTITION BY column.
EXPLAIN ANALYZE
SELECT w.user_id, w.weight_kg, w.log_date
FROM weight_log w
WHERE w.user_id = 1
  AND w.log_date = (SELECT MAX(w2.log_date) FROM weight_log w2 WHERE w2.user_id = w.user_id);

EXPLAIN ANALYZE
SELECT r.user_id, r.weight_kg, r.log_date
FROM (
  SELECT w.user_id, w.weight_kg, w.log_date,
         ROW_NUMBER() OVER (PARTITION BY w.user_id ORDER BY w.log_date DESC) AS rn
  FROM weight_log w
) AS r
WHERE r.user_id = 1 AND r.rn = 1;
