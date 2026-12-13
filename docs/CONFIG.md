# game.json — מה כל מספר עושה

יחידות: מטרים, שניות, מטר לשנייה.

### lanes
- `width`: רוחב נתיב. `changeSpeed`: מהירות המעבר בין נתיבים.

### speed
- `start`: מהירות בתחילת ריצה. `max`: מהירות מקסימלית. `increasePerSecond`: כמה המהירות עולה בכל שנייה.

### physics
- `gravity`, `jumpVelocity`: גובה הקפיצה הוא בערך jumpVelocity² / (2·gravity), כרגע כ-2 מטר.
- `fastDropVelocity`: החלקה למטה באוויר מורידה מהר לקרקע.
- `rollDuration`: משך הגלגול. `standHeight` / `rollHeight`: גובה הגוף בעמידה ובגלגול, לצורך התנגשויות.
- `playerHalfWidth/Depth`: חצי מרוחב ומעומק הגוף, לצורך התנגשויות. `stepUp`: הפרש הגובה המקסימלי שהשחקן "עולה" עליו בלי להתרסק.

### chaser (הרודף)
- `startDistance`, `startStayTime`: כמה קרוב הוא בתחילת ריצה, וכמה זמן הוא נשאר שם.
- `stumbleDistance`: המרחק שלו אחרי מעידה. `farDistance`: המרחק כשהוא "רחוק" ולא נראה.
- `stumbleWindow`: מעידה שנייה בתוך הזמן הזה = נתפסת.
- `moveSpeed`: מהירות ההתקרבות וההתרחקות שלו. `caughtScreenDelay`: הזמן מהתפיסה ועד מסך הסיום.

### obstacles
- מידות אוטובוס (`busLength`/`Width`/`Height`). `busConvoyMax`: כמה אוטובוסים לכל היותר ברצף.
- `rampLength`: אורך רמפה. מידות "סדר ערב" (`lowBarrier*`). מידות הסטנדר (`highBarrierGap` = הגובה הפנוי מתחתיו, ו-`highBarrierTop`).
- `movingBusSpeed`: מהירות אוטובוס נוסע. `movingBusAfterMeters`: אחרי כמה מטרים מתחילים להופיע אוטובוסים נוסעים.
- `busLines`: מספרי הקווים על השלט. `busDestination`: יעד.

### spawn
- `aheadDistance`: כמה מטרים קדימה המסלול נבנה. `firstObstacleDistance`: המרחק עד המכשול הראשון.
- `rowGapMinSeconds`/`Max`: רווח בין שורות מכשולים, בשניות של ריצה. כך הרווח גדל ככל שהמהירות עולה.
- `patternWeights`: הסיכוי היחסי לכל סוג שורה: lowBarriers, highBarriers, mixedBarriers, buses, busesWithRamp, movingBus.

### coins ("הגעת לתפילה")
- `spacing`: רווח בין סידורים בשורה. `lineCount`: כמה סידורים בשורה. `rowOdds`: הסיכוי לשורת סידורים ליד מכשול.
- `collectRadius`: רדיוס האיסוף. `value`: כמה שווה כל אחד. `arcHeight`: גובה הקשת מעל "סדר ערב".

### score
- `pointsPerMeter`, `baseMultiplier`: ניקוד = מרחק × נקודות למטר × מכפיל.

### camera / render / input
- מצלמה: גובה, מרחק, זווית ראייה.
- render: `maxPixelRatio` (להוריד ל-1 אם המשחק איטי בטלפון), `viewDistance` (מרחק ראייה), `fogStart` (מאיפה מתחיל הערפל).
- input: `swipeMinDistance` (פיקסלים להחלקה), `doubleTapMs` (הזמן המקסימלי בין שתי הקשות).

### powerups (כוחות)
- `durations`: לכל כוח: `base` הוא משך הזמן ברמה 1, ו-`perLevel` הוא כמה שניות כל רמה מוסיפה. `maxLevel` הוא מספר הרמות (6).
  - shakshuka = שקשוקה (קפיצת על), milner = שישים שניות אצל הרב מילנר (טיסה), protekzia = פרוטקציה (סקייטבורד), emun = אמון בישיבה (כפול מטבע), avera = עשית עבירה (מגנט).
- `spawnOddsPerRow`: הסיכוי שכוח יופיע אחרי כל שורת מכשולים. `minMetersBetween`: מרחק מינימלי בין כוחות. `weights`: מה הסיכוי היחסי לכל כוח.
- `superJumpHeightMultiplier`: פי כמה גבוהה קפיצת העל.
- טיסה: `flightHeight` (גובה הטיסה), `flightRiseSpeed` (מהירות העלייה), `flightCoinSpacing` (רווח בין מטבעות באוויר), `landingClearDistance` (כמה מטרים מנוקים ממכשולים בנחיתה), `landingInvulnerableSeconds` (שניות של חסינות אחרי נחיתה).
- מגנט: `magnetRange` (טווח), `magnetPullSpeed` (מהירות המשיכה). `currencyMultiplier`: פי כמה שווה המטבע באמון בישיבה.
- `invulnerableAfterBoardBreak`: שניות של חסינות אחרי שהפרוטקציה נשברת.

### boosters (בוסטרים)
- `scoreBoosterAdd`: כמה בוסטר הניקוד מוסיף למכפיל. `headstartDistance`: כמה מטרים טס הזינוק. `headstartSpeedMultiplier`: פי כמה מהר טסים בזינוק.
- `offerSeconds`: כמה זמן כפתורי הבוסטרים מוצגים בתחילת ריצה.

### startingInventory
- מה שחקן חדש מקבל בהתחלה. כרגע הערכים גבוהים כדי שיהיה נוח לבדוק. כדאי להוריד אותם לפני ששחקנים מקבלים את המשחק.

# economy.json: חנות וכלכלה
- `upgradePrices`: המחיר לעלות לכל רמה בשדרוג כוח. האינדקס הראשון (0) הוא רמה 1, שכבר יש לשחקן, ולכן המחיר שלו 0.
- `boosters`: מחיר וכמות לכל בוסטר. `packPrice`/`packAmount` הם חבילת פרוטקציות.
- `revive`: המשך ריצה אחרי שנתפסים.
  - `baseKeys`: מחיר ההמשך הראשון במפתחות.
  - `multiplierPerRevive`: פי כמה עולה המחיר בכל המשך נוסף באותה ריצה (1, 2, 4...).
  - `offerSeconds`: כמה שניות מוצגת ההצעה.
  - `invulnerableSeconds`, `clearDistance`: כמה שניות של חסינות אחרי ההמשך, וכמה מטרים מנוקים ממכשולים.
- `mysteryBox` / `superMysteryBox`: מחיר (במטבע או במפתחות) וטבלת פרסים.
- `dailyLogin`: פרס כניסה יומי (לוח 7 ימים, לפי תאריך ישראל). `enabled` = פעיל או לא, `resetOnMiss` = פספוס יום מחזיר ליום 1, `autoOpen` = הלוח נפתח לבד בתפריט כשיש פרס שמחכה, `rewards` = הפרס של כל יום לפי הסדר (אפשר יותר או פחות מ-7). סוגים: `currency`, `keys`, `skateboards`, `headstart`, `scoreBooster`, `box`, `superBox`. אחרי היום האחרון מתחילים שוב מיום 1.
  - `weight` הוא הסיכוי היחסי של כל פרס. משקל 0.5 לעומת סך של כ-100 = סיכוי של חצי אחוז.
  - סוגי פרסים: currency (הגעת לתפילה), keys, skateboards, headstart, scoreBooster, jackpot.

# skateboards.json: סקייטבורדים
- `price`: מחיר בהגעת לתפילה. `deck`/`deck2`: צבעי הקרש. `text`: הכיתוב על הקרש. `wheels`: צבע הגלגלים.
- `ability`: היכולת שהסקייטבורד מקבל כשקונים אותו. `extraAbility`: יכולת נוספת שפותחים במפתחות, במחיר `extraKeyPrice`.
- היכולות האפשריות:

| יכולת | מה היא עושה |
|---|---|
| `doubleJump` | קפיצה נוספת באוויר |
| `autoRoll` | גלגול אוטומטי מתחת לסטנדר |
| `highJump` | קפיצה גבוהה |
| `slowFall` | נפילה איטית |
| `speedUp` | מהירות וניקוד גבוהים יותר |
| `instantLane` | החלפת נתיב מיידית |

- `abilityValues`: כמה חזקה כל יכולת. למשל `highJump: 1.4` = קפיצה גבוהה פי 1.4.
- היכולות פועלות רק כשהפרוטקציה פעילה, כלומר כשרוכבים על הסקייטבורד.

# characters.json: דמויות
- `price` = מחיר בהגעת לתפילה. `keyPrice` (לא חובה) = מחיר במפתחות במקום.

# maps.json: מפות
לכל מפה יש:
- `id`: מזהה המפה.
- `style`: סגנון הקישוטים: `yeshiva`, `efrat` או `bus`.
- `name` ו-`desc`: שם ותיאור בעברית ובאנגלית.
- `icon`: אמוג'י שמופיע בבחירת המפה.
- `signs`: הטקסטים שעל השלטים לאורך המסלול.

צבעים לפי מפה:
- **בכל המפות:** `sky` (שמיים), `fogColor` (ערפל), `floor` ו-`floorAlt` (הרצפה או הכביש), `accent` (צבע השלטים).
- **הישיבה:** `laneRunner` (השטיחים), `wall` (קירות), `wallTrim` (עמודים וקורות).
- **אפרת והאוטובוס:**
  - `laneLine`: קווי הנתיבים
  - `sidewalk`: מדרכה
  - `ground`: אדמה
  - `houseColors`: צבעי הבתים
  - `roof`: גגות
  - `tree` ו-`trunk`: עלווה וגזע
  - `hill`: גבעות
  - `rail`: מעקה הבטיחות (רק במפת האוטובוס)
- `jerusalemAfterMeters` (רק במפת האוטובוס): אחרי כמה מטרים "נכנסים לירושלים". שם יש שער "ברוכים הבאים לירושלים", בנייני אבן גבוהים ועמודי גשר המיתרים.


## גרפיקה – `game.json` ← `graphics`
- שלוש רמות: `low`, `medium`, `high`. השחקן בוחר בהגדרות ← גרפיקה, והמשחק נטען מחדש.
- בהפעלה הראשונה הרמה נבחרת לפי כרטיס המסך של הטלפון. ב-`autoCheck.runs` הריצות הראשונות נמדדים ה-FPS, ואם הממוצע נמוך מ-`lowerBelowFps` הרמה יורדת אוטומטית.
- בכל רמה: `pixelRatio` (רזולוציה), `shadows` ו-`shadowMapSize` (צללים), `bloom` (זוהר סביב מנורות ושלטים), `pbr` (חומרים מציאותיים), `particles` (כמות חלקיקים), `detail` (כמות פרטים במפה) ו-`people` (כמות אנשים ברקע).
- תאורה לכל מפה: `maps.json` ← `light`.

## עוד ב-`game.json`
- `powerups.shakshukaMagnet`: בזמן קפיצת שקשוקה באוויר, הגעת לתפילה ופאוור-אפים שמתחת לשחקן עפים אליו.
- `powerups.boardBreakSafeMeters`: כשהסקייטבורד נשבר, כמה מטרים קדימה נשארים בלי מכשולים ובלי פריטים.
- `pause.resumeCountdownSeconds`: ספירה לאחור אחרי "המשך".
- `board`: ריחוף ונטייה של הסקייטבורד (מראה בלבד).
- `flightPose`: תנוחת "מזומן לרב" בזמן המעוף.
- `dog`: מיקום וקפיצות של כלב המשטרה.
- `powerups.flightDrop`: החלקה למטה בזמן מעוף (מילנר / זינוק) מסיימת אותו מיד. `velocity` = מהירות הנפילה (מספר שלילי), `rollOnLanding` = גלגול בנחיתה, `invulnerableSeconds` = חסינות אחרי הנחיתה, `clearAfterLanding` = כמה מטרים אחרי נקודת הנחיתה מתפנים. אוטובוס חונה שנוחתים בדיוק עליו נשאר, והשחקן נוחת על הגג שלו. לעולם לא נוחתים בתוך מכשול.
- `powerups.pogo` ("שיחה של חזי"): קפיצת ענק מעל הגגות עם מטבעות באוויר. `height` = גובה הקפיצה (מטרים), `gravityScale` = כמה הכבידה חלשה בזמן הקפיצה (קטן = מרחף יותר), `coinSpacing` = רווח בין המטבעות באוויר, `invulnerableSeconds` = חסינות אחרי הנחיתה, `clearBeforeLanding` / `clearAfterLanding` = כמה מטרים לפני/אחרי נקודת הנחיתה מתפנים ממכשולים. אפשר להחליף מסלול באוויר; החלקה למטה מורידה מהר. כמה פעמים הוא מופיע: `powerups.weights.chezi`.
- `tutorial`: ההדרכה בריצה הראשונה (ואפשר להפעיל שוב מההגדרות → "הדרכה מחדש"). `speed` = מהירות הריצה בהדרכה, `firstStepAt` / `stepGap` = מטרים עד השלב הראשון ובין שלבים, `slowAt` = ההילוך האיטי מתחיל כשהמכשול במרחק הזה, `slowScale` = מהירות הזמן בהילוך איטי (0.12 = כמעט עוצר), `infoSeconds` = כמה זמן שלב "רק לראות" נשאר בערך, `doneSeconds` = הודעת הסיום, `retryInvulnerableSeconds` = חסינות אחרי טעות (בהדרכה אין פסילה: השלב פשוט חוזר). הטקסטים: `tut_*` בקבצי השפה.
- `coins.roofCoins`: הגעת לתפילה על גגות אוטובוסים, רק במקום שאפשר להגיע אליו:
  - תמיד אחרי רמפה.
  - `neighborOdds`: גם על אוטובוס שצמוד לשיירה של הרמפה (קופצים מגג לגג).
  - `superJumpOdds`: גם על אוטובוס שהשחקן יגיע אליו כשקפיצת השקשוקה עוד פעילה.

## מנהרות – `game.json` ← `tunnels` + `maps.json` ← `tunnel`
- המנהרה הראשונה מגיעה אחרי `firstAfterMeters`, ואחריה מנהרה כל `gapMeters` (מספר אקראי בטווח). אורך מנהרה: `lengthSegments` × 24 מטר.
- `fadeMeters`: לאורך כמה מטרים התאורה משתנה בכניסה וביציאה.
- `lampEveryMeters`: המרחק בין המנורות על הקירות.
- `shadeOpacity`: כמה כהה נראית הרצפה בפנים כשמסתכלים מבחוץ.
- `exitGlow`: כמה בוהקת היציאה כשמסתכלים מבפנים.
- `lightIntensity` ו-`lightDistance`: האור החם שמלווה את השחקן בתוך המנהרה (בגרפיקה בינונית וגבוהה בלבד).
- המראה בכל מפה נקבע ב-`maps.json` ← `tunnel`:
  - `style`: `stone` (אבן) או `concrete` (בטון).
  - צבעים: `wall`, `rib`, `roof`, `lamp`, `portal`.
  - `roofHeight`: גובה התקרה. קפיצה גבוהה נעצרת מתחת לתקרה.
  - `label` ו-`signColor`: השלט מעל הכניסה.
  - `dark`: כמה מחשיך בפנים. `hemi`, `sun`, `env` ו-`exposure` הם מכפילים (1 = בלי שינוי). `fog` ו-`fogMix` הם צבע הערפל בפנים וכמה ממנו.

## פתיחת תיבת הפתעה – `economy.json` ← `boxReveal`
- `rareBelowChance`: פרס שהסיכוי שלו בתיבה נמוך מהמספר הזה מוצג כ"נדיר" (זוהר סגול).
- ג'קפוט תמיד מקבל חגיגה של גשם זהב וצליל מיוחד.

## חברים וקבוצות (`leaderboard.json` → `friends`)
- `enabled` = מפעיל את כפתור 👥 בתפריט. `requireAccount` = רק מי שמחובר עם Google / מייל (לא אורח).
- `codeLength` = אורך קוד חבר / קוד קבוצה. `maxFriends`, `maxGroups` (כמה קבוצות לשחקן), `maxGroupMembers`, `groupNameMaxLength`.
- `inviteFriendText` / `inviteGroupText` = הטקסט שנשלח בוואטסאפ (`{code}` = הקוד, `{name}` = שם הקבוצה). קישור ההורדה של ה-APK מתווסף לבד כשהוא ידוע.
- מה מוצג: הניקוד הכי טוב של השבוע (מתאפס ביום ראשון 00:00, כמו טבלת השיאים) והשיא של כל הזמנים.
- כללי האבטחה ב-`firestore.rules` מתעדכנים אוטומטית בפרסום העדכון.

## גובה, תקרות ועננים
- אין הגבלת גובה: קפיצה רגילה ושקשוקה (גם מגג אוטובוס, גם עם סקייטבורד "קפיצה גבוהה") אף פעם לא מגיעות לתקרה.
- `maps.json` → `tunnel.roofHeight` = גובה תקרת המנהרות (12.5). `hallHeight` (מפת הישיבה) = גובה התקרה של בית המדרש (13).
- `powerups.flightHeight` = גובה המעוף של מילנר / זינוק (18: מעל הגגות והמנהרות, בין העננים). `flightRiseSpeed` = מהירות העלייה.
- `powerups.pogo.height` = גובה הקפיצה של "שיחה של חזי" (19, עובר דרך תקרות לשמיים).
- `clouds`: עננים בשמיים. `count`, `height` (מטרים מעל הקרקע; בישיבה: מעל הגג), `sideMeters`, `size`, `spanMeters`, `opacity`.


## גלגל המזל – `economy.json` → `wheel`
- כפתור 🎡 "גלגל המזל" בתפריט הראשי (ליד החנות). `enabled: false` מסתיר אותו.
- מחיר סיבוב: `priceCurrency` (הגעת לתפילה) **או** `priceKeys` (מפתחות). השחקן בוחר.
- `slots`: המשבצות על הגלגל, לפי הסדר (מלמעלה, עם כיוון השעון). לכל משבצת:
  - `type`: `currency`, `keys`, `skateboards` (פרוטקציות), `headstart`, `scoreBooster`, `jackpot` (סכום גדול ונדיר), `box`, `superBox`, `runner` (דמות שעוד אין לשחקן), `police` (סקין שוטר שעוד אין לו), `nothing` (כלום).
  - `amount`: הכמות.
  - `weight`: הסיכוי, יחסית לסכום כל המשקלים. כפתור ה-"i" במסך מראה לשחקן את האחוזים.
  - `color`: צבע המשבצת.
  - `ownedCurrency` (רק ב-`runner` / `police`): אם כבר יש לשחקן את כולם, הוא מקבל את הסכום הזה במקום.
- `spinSeconds` / `turns`: כמה זמן וכמה סיבובים מלאים הגלגל מסתובב.
- התוצאה נשמרת בהתקדמות (וגם בענן), כולל מספר הסיבובים (`wheelSpins`).
