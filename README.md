# נמות ולא נתגייז

משחק ריצה אינסופי בתלת־ממד לאנדרואיד. תלמיד ישיבה תיכונית בורח מאיש הנהלה.
נבנה עם Three.js, Vite ו-Capacitor. מצב החשבונות והשמירה בענן יגיע עם Firebase בשלב 6.

## מצב הפרויקט
- [x] שלב 1: ליבה שאפשר לשחק בה (מסלול, 3 נתיבים, החלקות, אוטובוסים ורמפות, "סדר ערב", סטנדר, הגעת לתפילה, רודף, Game Over, מפת הישיבה)
- [x] שלב 2: כוחות ובוסטרים
- [x] מערכת עדכונים (עדכון חי + APK + התראות), ראו [docs/UPDATES.md](docs/UPDATES.md)
- [x] שלב 3: חנות, דמויות, סקייטבורדים ושדרוגים
- [x] שלב 4: שלוש המפות
- [ ] שלב 5: שפות ו-RTL
- [ ] שלב 6: Firebase (חשבונות ושמירה בענן)
- [ ] שלב 7: משימות, מילה יומית, תיבות הפתעה, פרסים, אירועים, טבלת שיאים

## להוריד APK לטלפון (הדרך הקלה)
1. בכל `push` לענף `main`, GitHub בונה APK לבד. ההגדרה נמצאת בקובץ `.github/workflows/build-apk.yml`.
2. בטלפון, פתח בדפדפן את דף הריפו, היכנס ל-**Releases** ובחר את ה-Build האחרון. הורד את קובץ ה-`.apk`.
   הריפו פרטי, ולכן צריך להיות מחובר ל-GitHub בדפדפן.
3. פתח את הקובץ. בפעם הראשונה אנדרואיד יבקש לאשר "התקנה ממקורות לא ידועים" לדפדפן. אשר.
4. גרסה חדשה תותקן מעל הישנה, והנתונים שלך יישמרו. זה עובד כי כל הגרסאות חתומות באותו מפתח.

## לבנות במחשב
צריך: Node 22, ‏JDK 21 ו-Android SDK (הכי פשוט להתקין Android Studio).
```bash
npm install
npm run android:apk
```
הקובץ ייווצר ב-`android/app/build/outputs/apk/debug/app-debug.apk`.
להתקנה ישירה לטלפון בכבל USB, עם "ניפוי באגים ב-USB" מופעל:
```bash
adb install -r android/app/build/outputs/apk/debug/app-debug.apk
```

## לבדוק בדפדפן במחשב
```bash
npm run dev
```
פתח את הכתובת שמודפסת. במחשב משחקים עם החצים או WASD. רווח = הקשה כפולה.

## איפה משנים מספרים (בלי לגעת בקוד)
| קובץ | מה יש בו |
|---|---|
| `assets/config/game.json` | מהירויות, קפיצה, גלגול, רודף, מכשולים, סיכויים, מטבעות, מצלמה, ביצועים |
| `assets/config/economy.json` | מחירי שדרוגים ובוסטרים, המשך עם מפתחות, פרסי תיבות הפתעה |
| `assets/config/skateboards.json` | סקייטבורדים: מחיר, צבעים, יכולות |
| `assets/config/app.json` | הגדרות עדכונים והתראות |
| `version.json` | מספר גרסה (ראו docs/UPDATES.md) |
| `assets/config/maps.json` | צבעים ושלטים של כל מפה |
| `assets/characters/characters.json` | דמויות: שם, קובץ מודל, גודל, מחיר |
| `assets/audio/audio.json` | קבצי צליל ומוזיקה |
| `assets/i18n/he.json` | כל הטקסטים במשחק בעברית |
| `assets/config/missions.json`, `awards.json`, `words.json`, `events.json`, `leaderboard.json` | משימות, פרסים, מילה יומית, אירועים ושבת, טבלת תוצאות (ראו docs/PROGRESSION.md) |
| `assets/config/cloud.json` | חשבונות ושמירה בענן (ראו docs/SETUP-ACCOUNTS.md) |
| `assets/i18n/en.json` | כל הטקסטים במשחק באנגלית (אותם מפתחות; מפתח חסר מוצג בעברית) |

הסבר מלא: [docs/CONFIG.md](docs/CONFIG.md). הוראות למודלים: [docs/CHARACTERS.md](docs/CHARACTERS.md).

## מפתח חתימה
`android/app/namut-dev.keystore` הוא מפתח פיתוח שנשמר בריפו בכוונה. כך ה-SHA-1 נשאר קבוע, ו-Firebase צריך את זה.
SHA-1: `9A:66:2A:80:5F:6D:94:0F:4B:AD:34:01:40:11:F9:83:66:28:6E:2E`
לפני פרסום ב-Google Play צריך ליצור מפתח פרטי חדש, ולא לשמור אותו בריפו.
