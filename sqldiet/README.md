# SQLdiet

אפליקציית תזונה אישית מעל מסד נתונים MySQL. המשתמש עונה על שאלון קצר ומקבל יעד יומי של קלוריות וחלבון, שמחושב ב-SQL מתוך הנתונים שלו.

## מה צריך
- Node.js 18 ומעלה
- MySQL 8 (גרסה 8.0.18 ומעלה, בשביל `EXPLAIN ANALYZE`)

## התקנה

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
4. התקנה והרצה:
   ```bash
   npm install
   npm start
   ```
   האתר עולה ב-http://localhost:3000
5. טעינת נתוני המוצרים מ-USDA FoodData Central (קבצי ה-CSV של ה-Full Download):
   ```sql
   SET GLOBAL local_infile = 1;   -- פעם אחת, כמשתמש root
   ```
   ```bash
   npm run import -- /path/to/FoodData_Central_csv_2026-10-29
   ```
   הסקריפט טוען את הקבצים לטבלאות זמניות, ומשם כל הניקוי וההמרה נעשים ב-SQL
   (`sql/04_import_staging.sql`, `sql/05_import_transform.sql`). צריך להריץ אותו על מסד ריק.

## הרצה עם Docker (לפיתוח)

```bash
cp .env.example .env        # לעדכן סיסמאות
docker compose up -d --build
```
עולים MySQL 8.4 (עם `local_infile` פעיל) והאתר ב-http://localhost:3000.
בהפעלה הראשונה נוצרים הטבלאות, נתוני העזר וה-VIEWs. ייבוא נתוני USDA רץ מהמחשב עצמו עם `npm run import`.
איפוס מלא של המסד: `docker compose down -v`.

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
scripts/                  סקריפט הייבוא מ-USDA
```

## API

| מתודה | נתיב | מה עושה |
|---|---|---|
| POST | `/api/auth/register` | הרשמה. שומר משתמש, תגיות, מזונות לא אהובים ושקילה ראשונה בטרנזקציה אחת |
| POST | `/api/auth/login` | התחברות |
| POST | `/api/auth/logout` | יציאה |
| GET | `/api/me` | פרופיל ויעד יומי, מתוך ה-VIEW `user_daily_target` |
| GET | `/api/lookups/goals` | רשימת המטרות מהטבלה `goal` |
| GET | `/api/lookups/tags` | רשימת התגיות (אלרגיות וסגנון תזונה) מהטבלה `tag` |
| GET | `/api/lookups/nutrients` | 9 הרכיבים התזונתיים והגבול היומי של כל אחד |
| GET | `/api/foods/search?q=` | חיפוש מוצרים (FULLTEXT), בלי מוצרים עם תגיות שהמשתמש נמנע מהן או מזונות שלא אהב |
| GET | `/api/meals?date=` | יומן של יום אחד: הפריטים, קלוריות לכל ארוחה, וצריכה מול יעד לכל רכיב תזונתי |
| POST | `/api/meals` | הוספת מוצר ליומן (`foodId`, `grams`, `mealType`, `date`) |
| DELETE | `/api/meals/:logId` | הסרת פריט מהיומן |
