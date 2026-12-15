#!/bin/sh
# Writes the finished food tables (after the USDA import) to data/sqldiet-food-data.sql.gz,
# so other machines can load them with `npm run load-data` instead of running the whole import.
#
# Usage (Docker setup, from the project folder):  npm run export-data
#
# Data only (the schema comes from sql/01_schema.sql). The flags keep the file loadable inside one transaction:
#   --skip-add-locks / --skip-disable-keys  no LOCK TABLES or ALTER TABLE, which would commit the transaction
#   --complete-insert                       column names in every INSERT, so a changed column order still loads
set -e
cd "$(dirname "$0")/.."
mkdir -p data
OUT=data/sqldiet-food-data.sql.gz

docker compose exec -T db sh -c 'exec mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" \
  --single-transaction --no-create-info --complete-insert \
  --skip-add-locks --skip-disable-keys --skip-triggers --no-tablespaces --set-gtid-purged=OFF \
  "$MYSQL_DATABASE" brand category food food_nutrient food_tag' | gzip -9 > "$OUT.tmp"

mv "$OUT.tmp" "$OUT"
ls -lh "$OUT"
