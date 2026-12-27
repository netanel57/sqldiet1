# Turns the NHANES 2021-2023 files (SAS .xpt) and the FNDDS part of the USDA download into 4 small CSV files
# that scripts/import-nhanes.js loads into MySQL.
# A fifth file, survey_total.csv, is only for scripts/check-nhanes.js. It needs DR1TOT_L.xpt and is skipped without it.
#
# Usage:
#   python scripts/nhanes_to_csv.py <folder with DEMO_L.xpt, BMX_L.xpt, DR1IFF_L.xpt, DR1TOT_L.xpt> <FoodData_Central_csv folder> <output folder>
#
# Output:
#   person.csv                person_id, gender, age, weight_kg, height_cm, bmi       (one row per survey participant)
#   person_intake.csv         person_id, line_no, food_code, grams                     (everything they ate on day 1)
#   survey_food.csv           food_code, description                                   (the FNDDS foods)
#   survey_food_nutrient.csv  food_code, nutrient_id, amount_per_100g                  (only our 9 nutrients)
#   survey_total.csv          person_id, nutrient_id, amount                           (the day's totals as the CDC computed them)
import csv
import os
import sys

import pandas as pd

# Our 9 nutrients (the same ids as the nutrient table)
NUTRIENTS = {'1008', '1003', '1004', '1005', '2000', '1093', '1079', '1258', '1253'}

# Which DR1TOT_L column holds the day's total of each nutrient
TOTAL_COLUMNS = {
    'DR1TKCAL': 1008, 'DR1TPROT': 1003, 'DR1TTFAT': 1004, 'DR1TCARB': 1005, 'DR1TSUGR': 2000,
    'DR1TSODI': 1093, 'DR1TFIBE': 1079, 'DR1TSFAT': 1258, 'DR1TCHOL': 1253,
}


def read_xpt(folder, name):
    return pd.read_sas(os.path.join(folder, name + '.xpt'), format='xport')


def write_csv(df, out_dir, name):
    # \N is how LOAD DATA writes NULL
    df.to_csv(os.path.join(out_dir, name), index=False, na_rep='\\N', lineterminator='\n')
    print(f'{name}: {len(df):,} rows')


def people(xpt_dir, out_dir):
    demo = read_xpt(xpt_dir, 'DEMO_L')[['SEQN', 'RIAGENDR', 'RIDAGEYR']]
    body = read_xpt(xpt_dir, 'BMX_L')[['SEQN', 'BMXWT', 'BMXHT', 'BMXBMI']]

    # LEFT join: everyone in the survey, body measures only where they were taken
    p = demo.merge(body, on='SEQN', how='left')
    p = pd.DataFrame({
        'person_id': p['SEQN'].astype(int),
        'gender': p['RIAGENDR'].map({1: 'male', 2: 'female'}),
        'age': p['RIDAGEYR'].astype(int),
        'weight_kg': p['BMXWT'].round(1),
        'height_cm': p['BMXHT'].round(1),
        'bmi': p['BMXBMI'].round(1),
    })
    write_csv(p, out_dir, 'person.csv')


def intake(xpt_dir, out_dir):
    d = read_xpt(xpt_dir, 'DR1IFF_L')[['SEQN', 'DR1ILINE', 'DR1IFDCD', 'DR1IGRMS', 'DR1DRSTZ']]
    # DR1DRSTZ = 1: the day-1 recall is complete and reliable. Grams 0 (after rounding to 0.1 g) = nothing eaten, e.g. plain water.
    d = d[(d['DR1DRSTZ'] == 1) & (d['DR1IGRMS'].round(1) > 0)]
    d = pd.DataFrame({
        'person_id': d['SEQN'].astype(int),
        'line_no': d['DR1ILINE'].astype(int),
        'food_code': d['DR1IFDCD'].astype(int),
        'grams': d['DR1IGRMS'].round(1),
    })
    write_csv(d, out_dir, 'person_intake.csv')


def survey_totals(xpt_dir, out_dir):
    if not os.path.exists(os.path.join(xpt_dir, 'DR1TOT_L.xpt')):
        print('survey_total.csv: skipped, there is no DR1TOT_L.xpt (needed only for npm run check-nhanes)')
        return
    t = read_xpt(xpt_dir, 'DR1TOT_L')
    t = t[t['DR1DRSTZ'] == 1]    # the same people as in person_intake.csv
    t = t[['SEQN', *TOTAL_COLUMNS]].rename(columns=TOTAL_COLUMNS)
    t = t.melt(id_vars='SEQN', var_name='nutrient_id', value_name='amount').dropna(subset=['amount'])
    write_csv(pd.DataFrame({
        'person_id': t['SEQN'].astype(int),
        'nutrient_id': t['nutrient_id'].astype(int),
        'amount': t['amount'].round(3),
    }), out_dir, 'survey_total.csv')


def survey_foods(fdc_dir, out_dir):
    # survey_fndds_food.csv links the USDA id (fdc_id) to the FNDDS food code that NHANES uses
    code_of = {}
    with open(os.path.join(fdc_dir, 'survey_fndds_food.csv'), newline='', encoding='utf-8') as f:
        for row in csv.DictReader(f):
            code_of[row['fdc_id']] = row['food_code']

    # names from food.csv
    with open(os.path.join(fdc_dir, 'food.csv'), newline='', encoding='utf-8') as f, \
         open(os.path.join(out_dir, 'survey_food.csv'), 'w', newline='', encoding='utf-8') as out:
        w = csv.writer(out, lineterminator='\n')
        w.writerow(['food_code', 'description'])
        n = 0
        for row in csv.DictReader(f):
            if row['fdc_id'] in code_of:
                w.writerow([code_of[row['fdc_id']], row['description'][:255]])
                n += 1
    print(f'survey_food.csv: {n:,} rows')

    # our 9 nutrients per 100 g, from the big food_nutrient.csv (27 million rows, read line by line)
    with open(os.path.join(fdc_dir, 'food_nutrient.csv'), newline='', encoding='utf-8') as f, \
         open(os.path.join(out_dir, 'survey_food_nutrient.csv'), 'w', newline='', encoding='utf-8') as out:
        w = csv.writer(out, lineterminator='\n')
        w.writerow(['food_code', 'nutrient_id', 'amount_per_100g'])
        n = 0
        for row in csv.DictReader(f):
            if row['fdc_id'] in code_of and row['nutrient_id'] in NUTRIENTS:
                w.writerow([code_of[row['fdc_id']], row['nutrient_id'], row['amount']])
                n += 1
    print(f'survey_food_nutrient.csv: {n:,} rows')


if __name__ == '__main__':
    if len(sys.argv) != 4:
        sys.exit('Usage: python scripts/nhanes_to_csv.py <xpt folder> <FoodData_Central_csv folder> <output folder>')
    xpt_dir, fdc_dir, out_dir = sys.argv[1:]
    os.makedirs(out_dir, exist_ok=True)
    people(xpt_dir, out_dir)
    intake(xpt_dir, out_dir)
    survey_foods(fdc_dir, out_dir)
    survey_totals(xpt_dir, out_dir)
