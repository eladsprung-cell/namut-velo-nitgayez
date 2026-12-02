# הגדרת Firebase ומערכת העדכונים: צעד אחר צעד

כל הפעולות כאן חינמיות. **אל תעבור לתוכנית Blaze**, גם אם Firebase מציע לך. אין בה צורך.

## שלב א': ריפו ציבורי לקבצי העדכון (2 דקות)
למה צריך אותו? ריפו הקוד פרטי, ולכן שחקנים לא יכולים להוריד ממנו. הריפו הציבורי יחזיק רק את קבצי העדכון, בלי קוד. ההורדות ממנו חינמיות ובלי מגבלה.

1. פתח את https://github.com/new
2. ב-**Repository name** כתוב `namut-velo-nitgayez-releases`.
3. בחר **Public**.
4. **אל תסמן** "Add a README file". הריפו צריך להיות ריק.
5. לחץ **Create repository**.
6. תן לאפליקציה של Claude גישה לריפו:
   - פתח את https://github.com/settings/installations
   - ליד **Claude** לחץ **Configure**.
   - תחת **Repository access** הוסף את `namut-velo-nitgayez-releases` ולחץ **Save**.

## שלב ב': יצירת פרויקט Firebase (5 דקות)
1. פתח את https://console.firebase.google.com/ והתחבר עם חשבון Google.
2. לחץ **Create a project** (או **Add project**).
3. שם הפרויקט: `namut-velo-nitgayez`. לחץ **Continue**.
4. **Gemini / AI assistance:** אפשר לכבות. לחץ **Continue**.
5. **Google Analytics:** כבה את המתג. לא צריך אותו, ופחות הגדרות. לחץ **Create project**.
6. חכה כחצי דקה ולחץ **Continue**.

## שלב ג': מסד הנתונים Firestore (2 דקות)
1. בתפריט מימין או משמאל: **Build** ← **Firestore Database**.
2. לחץ **Create database**.
3. **Location:** בחר `eur3 (europe-west)`, הכי קרוב לישראל. ⚠️ **אי אפשר לשנות את המיקום אחר כך.**
4. **Secure rules:** בחר **Start in production mode**. את החוקים אני אכתוב ואעלה. לחץ **Create**.

## שלב ד': רישום אפליקציית האנדרואיד (3 דקות)
1. חזור לדף הראשי של הפרויקט (**Project Overview**, למעלה).
2. לחץ על סמל האנדרואיד, הרובוט הירוק, או **Add app** ← **Android**.
3. מלא:
   - **Android package name:** `com.namutvelonitgayez.game` (בדיוק ככה)
   - **App nickname:** `נמות ולא נתגייז` (לא חובה)
   - **Debug signing certificate SHA-1:**
     `9A:66:2A:80:5F:6D:94:0F:4B:AD:34:01:40:11:F9:83:66:28:6E:2E`
4. לחץ **Register app**.
5. לחץ **Download google-services.json**.
6. את שאר המסכים (Add Firebase SDK וכו') דלג עם **Next** ובסוף **Continue to console**. את זה אני עושה בקוד.
7. **שלח לי את הקובץ `google-services.json` בשיחה.** הוא לא סודי, כי הוא נכנס לתוך האפליקציה בכל מקרה.

## שלב ה': מפתח שירות ל-GitHub (3 דקות)
המפתח הזה מאפשר ל-GitHub לעדכן את פרטי הגרסה ב-Firestore ולשלוח התראות לשחקנים.
⚠️ **המפתח סודי.** אל תשלח אותו בשיחה ואל תעלה אותו לריפו. שומרים אותו רק כ-Secret ב-GitHub.

1. פתח את https://console.firebase.google.com/project/_/settings/serviceaccounts/adminsdk
   (אם Firebase שואל, בחר את הפרויקט שיצרת.)
2. לחץ **Generate new private key** ← **Generate key**. יורד קובץ JSON.
3. פתח את הקובץ בעורך טקסט, למשל Notepad, וסמן את **כל** התוכן (Ctrl+A) ← העתק (Ctrl+C).
4. פתח את https://github.com/eladsprung-cell/namut-velo-nitgayez/settings/secrets/actions/new
5. **Name:** `FIREBASE_SERVICE_ACCOUNT`
6. **Secret:** הדבק את כל התוכן ← **Add secret**.
7. אחרי זה מחק את הקובץ מהמחשב, או שמור אותו במקום בטוח.

## שלב ו': טוקן להעלאת קבצים לריפו הציבורי (3 דקות)
1. פתח את https://github.com/settings/personal-access-tokens/new
2. **Token name:** `namut releases`
3. **Expiration:** בחר **No expiration**, או תאריך רחוק. כשהטוקן פג תוקף, הפרסום מפסיק לעבוד ועד שמחליפים אותו.
4. **Repository access:** בחר **Only select repositories** ← בחר `namut-velo-nitgayez-releases`.
5. **Permissions** ← **Repository permissions** ← **Contents** ← **Read and write**.
6. לחץ **Generate token** והעתק את הטוקן. הוא מתחיל ב-`github_pat_`, ו-GitHub מציג אותו רק פעם אחת.
7. פתח שוב את https://github.com/eladsprung-cell/namut-velo-nitgayez/settings/secrets/actions/new
8. **Name:** `RELEASES_TOKEN`. **Secret:** הדבק את הטוקן ← **Add secret**.

## בדיקה שהכול מוכן
בכתובת https://github.com/eladsprung-cell/namut-velo-nitgayez/settings/secrets/actions צריכים להופיע שני סודות:
- `FIREBASE_SERVICE_ACCOUNT`
- `RELEASES_TOKEN`

## עלויות
- **Firestore בתוכנית Spark (חינם):** עד 50,000 קריאות ו-20,000 כתיבות ביום. כל שחקן קורא את פרטי הגרסה פעם אחת בכל פתיחה, כך שזה מספיק לאלפי שחקנים ביום. אם עוברים את המכסה, השירות פשוט נעצר עד מחר. **אין חיוב.**
- **התראות (FCM):** חינם, בלי הגבלה.
- **GitHub Releases בריפו ציבורי:** חינם.
- כל עוד לא הכנסת כרטיס אשראי ולא עברת ל-Blaze, **אי אפשר לחייב אותך.**
