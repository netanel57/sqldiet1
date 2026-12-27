#!/bin/sh
# Writes the finished tables to two files, so other machines can load them with `npm run load-data`
# instead of running the whole import:
#   data/sqldiet-food-data.sql.gz    the food tables (after the USDA import)
#   data/sqldiet-survey-data.sql.gz  the survey tables (after the NHANES import)
#
# Usage (Docker setup, from the project folder):
#   npm run export-data             both files
#   npm run export-data -- food     only the food tables
#   npm run export-data -- survey   only the survey tables
#
# Data only (the schema comes from sql/01_schema.sql). The flags keep the file loadable inside one transaction:
#   --skip-add-locks / --skip-disable-keys  no LOCK TABLES or ALTER TABLE, which would commit the transaction
#   --complete-insert                       column names in every INSERT, so a changed column order still loads
set -e
cd "$(dirname "$0")/.."
mkdir -p data

# export_tables <output file> <tables, parents before children>
export_tables() {
  OUT=$1
  TABLES=$2
  # No pipe into gzip here: a failed mysqldump must stop the script, not leave a cut-off file
  docker compose exec -T db sh -c 'exec mysqldump -uroot -p"$MYSQL_ROOT_PASSWORD" \
    --single-transaction --no-create-info --complete-insert \
    --skip-add-locks --skip-disable-keys --skip-triggers --no-tablespaces --set-gtid-purged=OFF \
    "$MYSQL_DATABASE" '"$TABLES" > "$OUT.sql.tmp"
  if ! grep -q '^INSERT INTO' "$OUT.sql.tmp"; then
    rm "$OUT.sql.tmp"
    echo "$OUT was not written: the tables are empty ($TABLES)" >&2
    return 1
  fi
  gzip -9 < "$OUT.sql.tmp" > "$OUT.tmp"
  rm "$OUT.sql.tmp"
  mv "$OUT.tmp" "$OUT"
  ls -lh "$OUT"
}

food()   { export_tables data/sqldiet-food-data.sql.gz "brand category food food_nutrient food_tag"; }
survey() { export_tables data/sqldiet-survey-data.sql.gz "survey_food survey_food_nutrient person person_intake"; }

case "${1:-all}" in
  food)   food ;;
  survey) survey ;;
  all)    food; survey ;;
  *)      echo "Usage: npm run export-data -- [food|survey]" >&2; exit 1 ;;
esac
