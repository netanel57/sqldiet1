# SQLdiet

אפליקציית תזונה אישית מעל מסד נתונים MySQL. המשתמש עונה על שאלון קצר ומקבל יעד יומי של קלוריות וחלבון, שמחושב ב-SQL מתוך הנתונים שלו.

## מה צריך
- Node.js 18 ומעלה
- MySQL 8 (גרסה 8.0.18 ומעלה, בשביל `EXPLAIN ANALYZE`)

## הרצה מהירה עם Docker (מומלץ)

```bash
cp .env.example .env        # לעדכן סיסמאות
docker compose up -d --build
```
האתר עולה ב-http://localhost:3000, כבר עם כל המוצרים.

בהפעלה הראשונה:
1. MySQL 8.4 יוצר את הטבלאות, נתוני העזר וה-VIEWs.
2. האפליקציה רואה שהטבלאות ריקות, מורידה לתיקייה `data/` את שני קובצי הנתונים המוכנים וטוענת אותם:
   המוצרים (47MB, מ-`DATA_URL`) ואנשי הסקר (מ-`SURVEY_DATA_URL`). המוצרים לוקחים כחצי דקה.
   אפשר לעקוב עם `docker compose logs -f app`.
3. בהפעלות הבאות הנתונים כבר שם, והאתר עולה מיד.

איפוס מלא של המסד (מוחק גם את המשתמשים): `docker compose down -v`.

## הנתונים

המוצרים מגיעים מ-[USDA FoodData Central](https://fdc.nal.usda.gov/download-datasets), Branded Foods,
גרסת אוקטובר 2026 (`FoodData_Central_csv_2026-10-29`). הנתונים של USDA הם נחלת הכלל (CC0).
קבצי ה-CSV עצמם (כ-3GB) לא נמצאים ב-git. יש שתי דרכים למלא את המסד:

| דרך | פקודה | זמן | מתי |
|---|---|---|---|
| קובץ מוכן | `npm run load-data` | כחצי דקה | התקנה רגילה. קורה לבד ב-Docker |
| בנייה מחדש מ-USDA | `npm run import -- <תיקיית ה-CSV>` | כ-4 דקות | כשמשנים את כללי הניקוי או התגיות |

- **קובץ מוכן:** `data/sqldiet-food-data.sql.gz` מכיל רק את טבלאות המזון (`brand`, `category`, `food`,
  `food_nutrient`, `food_tag`) אחרי הניקוי. אם הקובץ לא קיים, `load-data` מוריד אותו מ-`DATA_URL`.
  במחשב בלי אינטרנט (למשל ה-VM של הקורס) מעתיקים את הקובץ ידנית ומריצים
  `npm run load-data -- path/to/sqldiet-food-data.sql.gz`, ואותו דבר עם `sqldiet-survey-data.sql.gz`. הטעינה רצה בטרנזקציה אחת: אם היא נעצרת באמצע, הטבלאות נשארות ריקות.
- **בנייה מחדש:** מורידים את ה-Full Download (CSV) מהקישור למעלה ומחלצים. הסקריפט טוען 4 קבצים לטבלאות זמניות,
  ומשם כל הניקוי וההמרה נעשים ב-SQL (`sql/04_import_staging.sql`, `sql/05_import_transform.sql`).
  צריך `SET GLOBAL local_infile = 1;` (פעם אחת, כמשתמש root) ומסד ריק.
- **עדכון הקובץ המוכן** אחרי בנייה מחדש: `npm run export-data -- food`, ואז מעלים את הקובץ ל-Release חדש ב-GitHub
  ומעדכנים את `DATA_URL`.

### אנשי הסקר ("אתה מול אנשים כמוך")

הנתונים מגיעים מסקר [NHANES 2021-2023](https://wwwn.cdc.gov/nchs/nhanes/continuousnhanes/default.aspx?Cycle=2021-2023) של ה-CDC:
גיל, מין, מידות גוף וכל מה שכל אדם אכל ביום אחד. ההתקנה הרגילה טוענת אותם מהקובץ המוכן
`data/sqldiet-survey-data.sql.gz`, יחד עם המוצרים ובאותה פקודה (`npm run load-data`).

**יצירת הקובץ המוכן** (פעם אחת, אצל מי שיש לו את הנתונים המקוריים):

1. אם הסקר עוד לא במסד: מורידים מה-CDC את `DEMO_L.xpt`, `BMX_L.xpt` ו-`DR1IFF_L.xpt` לתיקייה אחת, ומריצים
   (צריך Python עם `pandas`, ו-`local_infile` פעיל ב-MySQL):
   ```bash
   python scripts/nhanes_to_csv.py <תיקיית ה-xpt> <תיקיית ה-CSV של USDA> <תיקיית פלט>
   npm run import-nhanes -- <תיקיית הפלט>
   ```
2. בדיקת החישוב מול ה-CDC: מוסיפים את `DR1TOT_L.xpt` לתיקיית ה-xpt לפני הרצת `nhanes_to_csv.py`, ואז
   ```bash
   npm run check-nhanes -- <תיקיית הפלט>
   ```
   הבדיקה משווה לכל אדם את הסכום היומי שלנו לסכום שפרסם ה-CDC, ומדפיסה כמה מתאימים ומי לא. היא לא משנה כלום במסד.
3. ייצוא: `npm run export-data -- survey`
4. מעלים את `data/sqldiet-survey-data.sql.gz` ל-Release חדש ב-GitHub עם התג `data-nhanes-2021-2023`.
   בתג אחר צריך לעדכן את `SURVEY_DATA_URL` ב-`.env.example` וב-`src/config.js`.

## שדרוג מסד קיים

מסד שנוצר לפני שנוספו טבלאות הסקר לא מקבל אותן לבד. הקובץ `sql/08_upgrade_survey.sql` מוסיף רק את
הטבלאות וה-VIEWs החדשים, ולא נוגע במשתמשים, ביומן או במוצרים. **לא להריץ את `01_schema.sql` על מסד קיים, כי הוא מוחק הכול.**

עם Docker:
```bash
docker compose up -d --build
docker compose exec -T db sh -c 'exec mysql -uroot -p"$MYSQL_ROOT_PASSWORD"' < sql/08_upgrade_survey.sql
docker compose exec app node scripts/load-data.js
```
בלי Docker:
```bash
mysql -u root -p < sql/08_upgrade_survey.sql
npm run load-data
```
`load-data` מדלג על המוצרים שכבר במסד וטוען רק את אנשי הסקר.

## התקנה בלי Docker (למשל ב-VM של הקורס)

צריך Node.js 18 ומעלה ו-MySQL 8 (8.0.18 ומעלה, בשביל `EXPLAIN ANALYZE`).

1. יצירת המסד, הטבלאות, נתוני העזר וה-VIEWs:
   ```bash
   mysql -u root -p < sql/01_schema.sql
   mysql -u root -p < sql/02_lookups.sql
   mysql -u root -p < sql/03_views.sql
   ```
2. יצירת משתמש למסד:
   ```sql
   CREATE USER 'sqldiet'@'localhost' IDENTIFIED BY 'your-password';
   GRANT ALL ON sqldiet.* TO 'sqldiet'@'localhost';
   ```
3. העתקת `.env.example` ל-`.env` ועדכון הסיסמה.
4. התקנה, טעינת הנתונים והרצה:
   ```bash
   npm install
   npm run load-data
   npm start
   ```
   האתר עולה ב-http://localhost:3000
5. מומלץ להגדיל את ה-buffer pool של MySQL ל-1GB לפחות (`innodb_buffer_pool_size = 1G` ב-`my.cnf`).
   ברירת המחדל (128MB) קטנה מטבלאות המזון, ואז ההצעות לארוחה איטיות פי 4.

## מבנה הקוד

```
server.js                 נקודת הכניסה: Express, סשנים ונתיבים
src/db.js                 מאגר חיבורים ופונקציה לטרנזקציות
src/repositories/         כל שאילתות ה-SQL
src/services/             הלוגיקה: בדיקת קלט, הרשמה, התחברות
src/routes/               נקודות הקצה של ה-API
src/middleware/           בדיקת התחברות וטיפול בשגיאות
public/                   דפי HTML, עיצוב וקוד צד לקוח
sql/                      סכמה, נתוני עזר, VIEWs וייבוא הנתונים
scripts/                  ייבוא מ-USDA, טעינה ויצוא של קובץ הנתונים המוכן
```

## API

| מתודה | נתיב | מה עושה |
|---|---|---|
| POST | `/api/auth/register` | הרשמה. שומר משתמש, תגיות, מזונות לא אהובים ושקילה ראשונה בטרנזקציה אחת |
| POST | `/api/auth/login` | התחברות |
| POST | `/api/auth/logout` | יציאה |
| GET | `/api/me` | פרופיל ויעד יומי, מתוך ה-VIEW `user_daily_target` |
| GET | `/api/lookups/goals` | רשימת המטרות מהטבלה `goal` |
| GET | `/api/lookups/stats` | מספר המוצרים, הרכיבים והמטרות לדף הבית |
| GET | `/api/lookups/tags` | רשימת התגיות (אלרגיות וסגנון תזונה) מהטבלה `tag` |
| GET | `/api/lookups/nutrients` | 9 הרכיבים התזונתיים והגבול היומי של כל אחד |
| GET | `/api/foods/search?q=` | חיפוש מוצרים (FULLTEXT), בלי מוצרים עם תגיות שהמשתמש נמנע מהן או מזונות שלא אהב |
| GET | `/api/meals?date=` | יומן של יום אחד: הפריטים, קלוריות לכל ארוחה, וצריכה מול יעד לכל רכיב תזונתי |
| POST | `/api/meals` | הוספת מוצר ליומן (`foodId`, `grams`, `mealType`, `date`) |
| DELETE | `/api/meals/:logId` | הסרת פריט מהיומן |
| GET | `/api/meals/suggestions?date=&meal=` | "מה לאכול?": הצעות לארוחה לפי מה שנשאר מהיעד, אחת מכל קטגוריה קודם |
| PUT / DELETE | `/api/me/avoided-tags/:tag` | הפעלה או כיבוי של תגית שנמנעים ממנה |
| POST / DELETE | `/api/me/dislikes` | הוספה או הסרה של מזון לא אהוב |
