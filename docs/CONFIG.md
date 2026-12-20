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
- `priceMultiplier` (עכשיו 3): כל מחיר ב"הגעת לתפילה" (שדרוגים, בוסטרים, תיבת הפתעה, דמויות, שוטרים, סקייטבורדים וסיבוב בגלגל) מוכפל בו כשהמשחק נטען, ומעוגל ל-50. 1 = המחירים שכתובים בקבצים. מחירים במפתחות לא משתנים.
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
- `flightPose`: תנוחת המעוף של מילנר, כמו סופרמן: `tiltDegrees` = כמה הגוף נוטה קדימה (90 = שוכב ישר, ראש קדימה), `swingDegrees` = כמה הוא נוטה מצד לצד, `swingSpeed` = מהירות הריחוף, `blendSeconds` = זמן המעבר לתנוחה וממנה.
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

## מסלולים ונקודות ציון – `game.json` + `maps.json`
- **דפוסי מסלול חדשים** (`game.json` → `spawn.patternWeights`, וכל מפה יכולה לשנות ב-`maps.json` → `patternWeights`):
  - `stairsPlatform`: מדרגות שעולות לבמה ארוכה (בישיבה: בימת עץ, באפרת: מרפסת אבן עם עציצים, בכביש: מכולה על נגרר). עליה יש מטבעות.
  - `roofRoute`: "רכבת" ארוכה של אוטובוסים עם רמפה, גג נוסף לידה לקפוץ אליו, ובנתיב שעל הקרקע מסלול מחסומים. המסלול העליון משתלם יותר.
  - `slalom`: הנתיב הפתוח זז מצד לצד, צריך להחליף נתיב כל כמה מטרים.
- `obstacles.platformUnit`: אורך יחידת במה (מטרים).
- `maps.json` → `stairsShare`: איזה חלק מהרמפות יהיו מדרגות (בישיבה 0.6, באפרת 0.4, בכביש 0).
- `maps.json` → `landmarkEvery`: נקודת ציון כל N קטעים (24 מ' כל אחד), לסירוגין ימינה ושמאלה. 0 = בלי.
  - ישיבה: מנורת זהב, קיר ספרים עד התקרה עם סולם, לוח זמני תפילות עם שעון.
  - אפרת: מגדל המים, פרגולה עם גפן וענבים, שלט "אפרת" עם אשכול ענבים, גן שעשועים.
  - הכביש לירושלים: גשר עם שלט "ירושלים", תחנת דלק, מטע זיתים. בירושלים: חומת העיר העתיקה עם מגדל, וגשר המיתרים.

## מפות חדשות – `maps.json`
- **שלישי רחוקים** (`market`): שוק מקורה עם דוכנים, ארגזי פירות וירקות, סוככים ושרשרת נורות. הבמות הן ערימות ארגזים. נקודות ציון: חנות תבלינים, דוכן מיצים, ממלכת החלבה, ושער עם שם המפה. צבעי הסוככים ב-`awnings`.
- **69.67% אחוז מהישיבה** (`newyork`): ניו יורק עם גורדי שחקים, מוניות צהובות, ברזי כיבוי, דוכן נקניקיות ומעברי חצייה. הבמות הן קרונות רכבת תחתית. נקודות ציון: בניין בסגנון האמפייר סטייט, טיימס סקוור, פסל החירות, כניסה לרכבת התחתית. צבעי הבניינים ב-`buildingColors`.
- **המרתף של מינה** (`dungeon`): מבוך אבן חשוך עם לפידים מהבהבים, כלובים, חביות, שרשראות וקורי עכביש. הבמות הן גושי אבן. נקודות ציון: קלחת ירוקה מבעבעת, כס המלכות של מינה עם דגל, קריסטלים זוהרים.
- `difficulty` (לכל מפה): `speedMultiplier` = מהירות התחלה ומקסימום, `increaseMultiplier` = כמה מהר היא עולה, `gapMultiplier` = מרווח בין שורות מכשולים (מתחת ל-1 = צפוף יותר), `powerupMultiplier` = כמה יותר כוחות יופיעו במפה (מעל 1 = יותר). במרתף: 1.15 / 1.3 / 0.9, וכוחות ×1.8. בפנימיה: כוחות ×2.

## שוטרים מציקים (`game.json` → `police.harass`)
כשמצטרף שוטר (גם הראשון בתחילת הריצה), השוטרים נשארים צמוד מאחוריך ו**השוטר החדש מנסה לתפוס אותך** שוב ושוב: נשמעת שריקה, יש לך זמן קצר להחליף מסלול או לקפוץ, ואז הוא מסתער על המסלול שהיית בו. אם עדיין שם, זה נחשב מעידה (מעידה שנייה בתוך חלון המעידה = נתפסת).
- `grabs` (עכשיו `false`): ההסתערויות כבויות. השוטרים נשארים צמוד מאחוריך, אבל לא מסתערים ולא תופסים, כך שמותר להישאר באותו מסלול. `true` = ההסתערויות שמתוארות כאן.
- `enabled`: `false` = בלי הצקות (כמו קודם).
- `staySeconds`: כמה שניות השוטרים נשארים צמוד אחרי שמצטרף שוטר. `distance`: כמה מטרים מאחוריך.
- `firstGrabAfter`: אחרי כמה שניות ההסתערות הראשונה. `grabEveryMin` / `grabEveryMax`: כל כמה שניות (אקראי בטווח).
- `warnSeconds`: זמן מהשריקה עד ההסתערות (הזמן שלך להתחמק). `lungeSeconds` / `backSeconds`: משך ההסתערות והחזרה.
- `reachDistance`: כמה קרוב הוא מגיע. `hitHalfWidth`: כמה רחוק מהמסלול נחשב "עדיין שם". `hitMaxHeight`: בקפיצה גבוהה מזה הוא מפספס.

## רמת קושי כללית
הוקשחה מאוד: `speed` (התחלה 16, מקסימום 38, +0.22 בשנייה), `spawn.rowGapMinSeconds` / `rowGapMaxSeconds` (1.0–1.6 שניות בין שורות מכשולים), `firstObstacleDistance` 45, אוטובוס נוסע כבר אחרי 120 מ' ומהר יותר (`movingBusSpeed` 12), עד 4 אוטובוסים בשורה (`busConvoyMax`), וחלון מעידה של 8 שניות (`chaser.stumbleWindow`: מעידה שנייה בתוכו = נתפסת). כדי להקל, מורידים את המספרים האלה. `obstacles.minBarrierSpacingSeconds` (0.95): כמה שניות לפחות בין מחסומים בתוך אותה תבנית (סלאלום, המסלול על הקרקע ליד שורת אוטובוסים).

## מצלמה בזמן מעוף (`game.json` → `camera.flight`)
בזמן המעוף של מילנר, בזינוק בהתחלה ובפוגו, המצלמה נמצאת גבוה מעל הדמות ומסתכלת כמעט ישר למטה על המסלול, כמו מבט מלמעלה על עולם שטוח. הגובה שלה קבוע לכל המעוף (מתחת לתקרה הנמוכה ביותר במפה).
- `above`: כמה מטרים מעל הדמות (מתחת לתקרה נמוכה זה פחות). `behind`: כמה מטרים מאחוריה (פחות = יותר מלמעלה).
- `lookAhead`: כמה מטרים קדימה על הקרקע היא מכוונת.
- `ceilingGap`: כמה מטרים המצלמה נשארת מתחת לתקרה או לגג המנהרה. `minAbove`: הדמות טסה נמוך מספיק כדי שתמיד יהיו לפחות כך וכך מטרים בינה לבין המצלמה.
- `blendSeconds`: זמן המעבר למבט הזה וממנו.

## טיסה מתחת לתקרה (`game.json` → `powerups`)
הטיסה של מילנר, הזינוק בהתחלה והפוגו נשארים **מתחת לתקרה** במקומות סגורים: הישיבה, המרתף, האזורים המקורים בפנימיה ובמנהרות. בחוץ הם עדיין עולים עד `flightHeight` / `pogo.height`. גם המצלמה נשארת מתחת לתקרה.
- גובה הטיסה קבוע לכל המעוף ולא משתנה כשהתקרה משתנה: `flightHeight`, או נמוך יותר אם יש במפה תקרה או גג מנהרה נמוכים יותר, כך שהוא עובר מתחת לכולם.
- `ceilingLookahead`: כמה מטרים קדימה הפוגו בודק את התקרה.
- `ceilingMargin`: כמה מטרים בין הראש לתקרה.

כשהשוטר מסתער, תמיד יש מסלול פנוי לברוח אליו: אם שני המסלולים הסמוכים חסומים, המכשולים באחד מהם נמחקים.

## הפנימיה (`maps.json` → `dorm`)
מפה בלילה, עם שלושה אזורים שחוזרים לפי הסדר:
- **מסדרון החדרים:** דלתות עם מספרים (חלקן פתוחות עם מיטת קומותיים), נעליים, שקי כביסה, מתקן מים ולוח מודעות. הפלטפורמות הן שורות של מיטות קומותיים.
- **חדר האוכל:** שולחנות ארוכים עם תלמידים, צלחות, לחם ומיץ, ודלפק הגשה עם לוח תפריט.
- **החצר:** מגרש כדורסל, פנסי תאורה, ספסלים, עצים ובנייני מגורים עם חלונות מוארים, ובשמיים כוכבים וירח.

הגדרות:
- `zones`: סדר האזורים והאורך של כל אחד (`segments`, כל סגמנט 24 מ').
- `corridorHeight` / `diningHeight`: גובה התקרה במסדרון ובחדר האוכל. הטיסה נשארת מתחת לתקרה, ובחצר היא עולה לשמיים.
- `noTunnels`: בלי מנהרות במפה הזאת.

## סיבוב מזל בגלגל (`economy.json` → `wheel.firstSpin`)
הסיבוב הראשון בכל פעם שנכנסים לגלגל הוא סיבוב מזל, כדי שהשחקן ירגיש טוב:
- `exclude`: סוגי פרסים שלא יכולים לצאת בו (כרגע "כלום").
- `minCurrency` / `minKeys`: סכום מינימלי של הגעת לתפילה או מפתחות שיכול לצאת בו.
- `boost`: פי כמה עולה הסיכוי של פרסים טובים (קופסה, סופר קופסה, דמות, שוטר, ג'קפוט, מפתחות).
- `enabled: false`: כל הסיבובים לפי הסיכויים הרגילים.

"כלום" ירד מ-28% ל-8% (שלושה סלוטים במשקל 3), ושאר הפרסים עלו.

---
# עדכון 0.12 – 9 הפיצ'רים

## מסלול יומי משותף + רוח של חבר
- כל השחקנים רצים באותו מסלול באותו יום באותה מפה (המסלול נקבע לפי התאריך והמפה). למחרת יש מסלול חדש.
- אחרי ריצה שהיא שיא יומי או שיא כללי, ההקלטה שלה (בערך 1KB לדקה) נשמרת ב-Firebase.
- הרוח רצה רק כשהחבר שיחק היום באותה מפה; אחרת מוצג שלט בצד המסלול "השיא של [שם]" במרחק של השיא שלו.
- בתפריט: כפתור 👻 ליד המפה = בחירת חבר / כיבוי.

## אתגר בוואטסאפ (`leaderboard.json` → `duels`)
- `codeLength` = אורך קוד האתגר. `link` = הדף שפותח את המשחק (`?c=קוד`).
- `winReward` = מה המנצח מקבל. `maxRewardsPerDay` = הכי הרבה פרסי אתגר ביום. `keep` = כמה אתגרים נשמרים ברשימה.

## בן שושן (`game.json` → `boss`)
- `firstMeters` / `everyMeters` (± `jitterMeters`) = מתי הוא מגיע. `warnSeconds` = ההתראה לפני. `durationSeconds` = כמה זמן הקרב.
- `aheadMeters` = כמה רחוק לפניך הוא עומד. `laneChangeSeconds` / `throwEverySeconds` = [מינימום, מקסימום].
- `throwSpeed` = מהירות הזריקות. `highShare` = כמה מהזריקות גבוהות (כיסא = גלגול), השאר נמוכות (חבית = קפיצה).
- `shake` = רעידת מצלמה. `rewards` = הפרסים לשורד, לפי משקל.
- המודל: `assets/characters/boss/` (`.glb` עם קליפים run, block, throw, defeated). בלי קובץ מופיע מודל זמני.

## פלאפון מוחרם (`game.json` → `obstacles.phone`)
- `oddsPerRow` = סיכוי אחרי כל שורת מכשולים. `afterMeters` = לא לפני המרחק הזה. `seconds` = כמה זמן הפלאפון מוחרם.

## יכולת לכל דמות (`assets/characters/characters.json` → `perk` בכל דמות)
- `jump` = קפיצה גבוהה יותר (0.06 = 6%). `powerupTime` = כוחות נמשכים יותר. `boardTime` = סקייטבורד נמשך יותר.
- `magnetRange` = טווח מגנט גדול יותר. `boxCurrency` = יותר "הגעת לתפילה" מתיבות. `freeHeadstart` = זינוק חינם בתחילת ריצה (מטרים).
- הטקסט בחנות נכתב לבד לפי היכולת.

## עונה "שנה בישיבה" (`assets/config/season.json`)
- `firstStart` = תחילת העונה הראשונה. `weeks` = אורך עונה. אחרי שעונה נגמרת מתחילה הבאה ברשימה `seasons`, בסבב.
- `tiers` = 30 דרגות. `tokensFirstTier` = כמה אסימונים לדרגה הראשונה, `increase` = בכמה זה עולה כל דרגה.
- `spawn` = כמה אסימונים מופיעים במסלול. `milestones` = דרגות עם פרס מיוחד.
- בכל עונה: `token` (צבע וסמל האסימון), `rewards` לכל דרגה (`runner` / `board` = פריט בלעדי: דמות / סקייטבורד, מודלים זמניים עד שתשלח).

## חגים (`assets/config/holidays.json`)
- החגים מזוהים לבד לפי הלוח העברי (שעון ישראל): חנוכה, פורים, ל"ג בעומר, פסח.
- לכל חג: `name`, `emoji`, `banner` (הטקסט בתפריט), `reward` (ניתן פעם אחת, אחרי הריצה הראשונה בחג).
- `decorEveryMeters` = קישוטים בצד המסלול. `bonfireOddsPerRow` = מדורות במסלול בל"ג בעומר. `chametzOddsPerRow` = חמץ במסלול בפסח (נגיעה = מעידה). `confettiPerSecond` = קונפטי בפורים.

## יום/לילה וגשם (`game.json` → `dayNight`)
- התאורה לפי השעה האמיתית בישראל (זריחה ושקיעה של ירושלים): בוקר, צהריים (התאורה הרגילה של המפה), שקיעה, לילה.
- `morning` / `sunset` / `night` / `rain`: `sun` + `sunMul` = צבע ועוצמת השמש, `hemi` + `hemiMix` + `hemiMul` = אור השמיים, `sky` + `skyMix` = צבע השמיים, `fog` + `fogMix` = ערפל, `glowBoost` = פנסים, חלונות ופנסי אוטובוסים חזקים יותר, `stars` = כוכבים וירח.
- מפות סגורות: משתנה רק מה שרואים בחלונות (בישיבה). הפנימיה תמיד בלילה.
- `blendSeconds` = כמה חלק המעבר.
- `rainCfg`: `months` = חודשי גשם (12, 1, 2), `chance` = סיכוי לגשם בכל 3 שעות (אותו דבר לכולם), `drops` = כמה טיפות לכל רמת גרפיקה, `wetRoughness` = כמה הרצפה מבריקה כשרטוב (לא בגרפיקה נמוכה), `thunderEvery` = שניות בין רעמים, `flash` = עוצמת הברק, `fogFar` = הערפל מתקרב בגשם.
- בהגדרות: "יום/לילה" → אוטומטי / יום / לילה.

## פאנל דיבאג (רק לך)
- הגדרות → ללחוץ 7 פעמים מהר על שורת הגרסה.
- שוטרים מהר (×20), חג (אוטומטי / בלי / כל חג), שעה ביום, גשם, ואיפוס פרס החג.

## שיעור משעמם (`game.json` → `powerups.boring`)
- `worldSpeed` – מהירות העולם בזמן הכוח (0.45 = 45%). השחקן עצמו נשאר במהירות רגילה.
- `fadeSeconds` – כמה זמן לוקח להאט ולחזור למהירות רגילה. `musicRate` – מהירות המוזיקה בזמן הכוח.
- משך הכוח: `powerups.durations.boring` (`base` + `perLevel` לכל שדרוג, 6 רמות). מחירי שדרוג: `economy.json` → `upgrades`.
- הסיכוי להופיע במסלול: `powerups.weights.boring`. בגלגל ובתיבות: `boringUp` ב-`economy.json`.

## מצב סיפור (`assets/config/story.json`)
- `chapters` – המפות (ישיבה, אפרת, אוטובוס). `completeReward` = הפרס על השלמת כל השלבים במפה.
- `levels` – כל שלב: `id`, `chapter`, `seed` (קובע את המסלול, תמיד אותו מסלול), `length` במטרים, `timeLimit` בשניות (לא חובה), `items` (`{kind: gemara|bag, count}` לאיסוף), `bossAtStart`, `policeAtStart`.
- `stars` – שתי מטרות לכוכב 2 ו-3. סוגים: `currency` (לאסוף X), `noStumbles`, `time` (לסיים תוך X שניות), `noPowerups`.
- `rewards` – שלושה פרסים, אחד לכל כוכב (ניתנים פעם אחת).
- להוספת שלב: מוסיפים עוד אובייקט ל-`levels` עם `seed` חדש. השלבים נפתחים לפי הסדר בקובץ.
- `game.json` → `story`: `stumbleSlow` (כמה מאט מעידה), `bossStartMeters`, `policeCloseSeconds`.

## ריצה נגד הזמן (`assets/config/trials.json`)
- `distances` – המרחקים (1000, 2500). `crashPenalty` – כמה שניות מוסיפה התנגשות.
- `maps` – המפות שמתחלפות לפי היום. `topCount` – כמה שורות מוצגות בטבלה.
- `personalBestReward` – פרס על שבירת שיא אישי (פעם ביום לכל מרחק).
- `topRewards` – פרסים לפי מקום בטבלת אתמול (`maxRank` = עד איזה מקום). המשחק בודק את הדירוג של אתמול בפתיחה הראשונה למחרת.

## מבצעי היום (`assets/config/deals.json`)
- `count` – כמה מבצעים ביום. `discount` – טווח ההנחה באחוזים. `weights` – כמה כל סוג מופיע.
- `keysPack` – חבילת המפתחות (כמות ומחיר לפני הנחה).
- המבצעים מתחלפים בחצות (שעון ישראל) ושווים לכולם. אפשר לעקוף אותם מאפליקציית הניהול (נשמר ב-Firestore → `deals/{day}`).

## תזכורות יומיות (`assets/config/reminders.json`)
- `hour`, `minute` – שעת התזכורת (שעון ישראל). `daysAhead` – לכמה ימים מראש לתזמן.
- `title`, `messages` – הכותרת וההודעות (עברית ואנגלית), מתחלפות כל יום.
- התזכורת לא נשלחת ביום ששיחקת בו. אפשר לכבות בהגדרות.

## הגדרות מרחוק ואפליקציית הניהול
- כל קבצי ההגדרות (economy, game, characters, boards, missions, challenges, events, leaderboard, season, holidays, story, trials, deals, reminders) נקראים קודם מהקבצים במשחק, ואז שינויים מ-Firestore → `config/{שם הקובץ}` נכתבים מעליהם.
- רק השינויים נשמרים ב-Firestore, לא כל הקובץ. בלי אינטרנט המשחק משתמש בשינויים האחרונים ששמר, או בקבצים המקוריים.
- שינוי באפליקציית הניהול מגיע לשחקנים בפתיחה הבאה של המשחק, בלי עדכון.
- מנהלים: Firestore → `admins/{email}`. המנהל הראשון נוסף מ-`admin/admins.seed.json` בהרצה הבאה של Publish update (רק אם הרשימה ריקה). אחר כך מוסיפים ומסירים מנהלים מתוך האפליקציה.
- כל פעולה של מנהל נרשמת ב-`adminLog`.
- התראה לכל השחקנים: האפליקציה שומרת בקשה ב-`pushRequests`, ו-GitHub (בריפו releases) שולח אותה בתוך 10 דקות.

## שני שערים (`game.json` → `gates`)
- `oddsPerRow` – הסיכוי לפיצול בכל שורה. `afterMeters` – מאיזה מרחק. `minMetersBetween` – מרחק מינימלי בין פיצולים.
- `stretchMeters` – אורך הקטע המפוצל. `leadMeters` – קטע ריק לפני השערים. `warnSeconds` – כמה שניות לפני מופיעה ההודעה.
- `blue.barriers` / `blue.coinLines` – כמה מכשולים ושורות מטבעות בקטע הבטוח.
- `red.barrierSpacingSeconds` – הזמן בין מכשולים בקטע המסוכן. `red.coinsPerGap` – מטבעות בין מכשול למכשול. `red.roofCoins` – מטבעות על גגות האוטובוסים באמצע.

## מצבי סופ"ש (`assets/config/weekend.json`)
- מחמישי `startHour` עד מוצאי שבת `endHour` (שעון ישראל) פעיל מצב מיוחד אחד, לפי הסבב `rotation` (מתחלף כל שבוע, מתחיל מ-`anchor`).
- המצבים: `lava` (הרצפה היא לבה, רק גגות, רמפות ופלטפורמות), `reversed` (שליטה הפוכה), `noCurrency` (בלי מטבעות, רק ניקוד).
- `override` = מצב קבוע במקום הסבב. `forceActive` = להפעיל עכשיו גם באמצע השבוע. `purimMode` = המצב שפעיל כל פורים.
- טבלת שיאים נפרדת לכל סופ"ש (`weekendLb`). `reward` ניתן פעם אחת בסופ"ש אחרי `minRuns` ריצות.
- `lava`: `lavaGapSeconds` = אורך הפער בין גגות (חלק מזמן קפיצה), `lavaPlatformUnits` = [מינימום, מקסימום] חלקי גג ברצף, `lavaGapOdds` = סיכוי לפער, `safeMeters` = קרקע בטוחה בהתחלה.
- כדי להוסיף מצב חדש: מוסיפים אותו ל-`modes` ול-`rotation`. מצב חדש שאין לו קוד במשחק פועל כריצה רגילה עם טבלה משלו.
- אפשר לשנות הכול מאפליקציית הניהול: הגדרות משחק → "מצב סופ"ש".

## כפול או כלום (`economy.json` → `doubleOrNothing`)
- כפתור במסך סוף הריצה: מהמרים על כל ה-📖 מהריצה. זכייה מכפילה אותם, הפסד לוקח אותם. אפשר פעם אחת בכל ריצה.
- `winChance` = סיכוי לזכות (0.4 = 40%, מוצג בכפתור ה-i). `minCurrency` = מינימום מטבעות מהריצה כדי שהכפתור יופיע. `flipSeconds` = אורך האנימציה.
- נספר בסטטיסטיקה (`dnWins`, `dnLosses`, `dnWon`, `dnLost`).

## סצנת פתיחה (`game.json` → `intro`) והדרכה
- לפני הריצה הראשונה (אחרי בחירת השפה): התלמיד נתפס על ידי איש צוות, רגע מצחיק, ואז בורח ישר להדרכה. יש כפתור "דלג".
- `lines` = בועות הדיבור (`who`: runner / staff, `from` / `to` בשניות, טקסט בעברית ובאנגלית). `seconds` = אורך הסצנה. `walkFrom` / `walkTo` = מתי איש הצוות הולך. `turnAt` = מתי התלמיד מסתובב. `runAt` = מתי הוא מתחיל לרוץ. `camera` / `look` = מיקום המצלמה.
- `tutorial.rewardCurrency` = פרס חד-פעמי על סיום ההדרכה הראשונה (לא בדילוג). "הדרכה שוב" בהגדרות מראה גם את סצנת הפתיחה.

## הגדרות נוספות: מצב שמאלי, רגישות החלקה, רטט
- בהגדרות: "מצב שמאלי" הופך את צדי הכפתורים בזמן ריצה, "רגישות החלקה" היא סרגל 1–10 (5 = רגיל), ו"רטט" מפעיל או מכבה רטט.
- `game.json` → `haptics`: אורכי הרטט במילישניות לכל מקרה (`crash`, `stumble`, `powerup`, `caught`). הרטט הטבעי דורש APK חדש. עד אז זה עובד רק אם הדפדפן תומך.

## מחזור (`assets/config/prestige.json`)
- דרישות למחזור N: כל 6 הכוחות ברמה המקסימלית, שיא אישי של לפחות `baseScore` + `scorePerLevel` × (N − 1), ולפחות `runsPerLevel` × N ריצות מאז המחזור הקודם.
- מה מתאפס: הגעת לתפילה, רמות הכוחות (חוזרות ל-1), ובוסטרים שלא השתמשת בהם (`resetBoosters`). כל השאר נשמר.
- מה מקבלים: תג "♻N" ליד השם, הילה זוהרת בצבע הדרגה (`tiers`: ארד 1–2, כסף 3–4, זהב 5–9, יהלום 10+), מסגרת בלעדית לכל דרגה (`cosmetics.json`, `how: prestige`), ו-`currencyBonusPerLevel` הגעת לתפילה לכל מחזור, עד `currencyBonusMax`. הבונוס רק על מטבעות, לא על הניקוד.

## קוסמטיקה (`assets/config/cosmetics.json`)
- `frames` = מסגרות פרופיל, `backgrounds` = רקעים לכרטיס הפרופיל, `dances` = ריקודים.
- `how` = איך משיגים: `free` (חינם), `shop` (`price` ב-📖 או `keys` במפתחות), `prestige` (`tier`), `season`, `wheel`, `box`.
- `rabbis` = כרטיסי רבנים. הרבנים בדיוניים, והאיור שלהם מצויר בקוד. `rarity` = common / rare / legendary, `weights` = הסיכויים, `dupCurrency` = כמה מטבעות מקבלים על כרטיס כפול. אפשר לשנות שמות, ציטוטים, צבע זקן (`beard`), כובע (`hat`: fedora / streimel / kippah), משקפיים (`glasses`) וצבע הרקע (`bg`).
- `categoryRewards` = פרס חד-פעמי על השלמת קטגוריה בספר האוסף.

## ספר האוסף
- קטגוריות: דמויות, שוטרים, סקייטבורדים, כרטיסי רבנים, ריקודים, מסגרות, רקעים, תגים.
- על השלמת קטגוריה מקבלים פרס חד-פעמי (`cosmetics.json` → `categoryRewards`) ותג "📚 <קטגוריה> ✓".
- כרטיסי רבנים ופריטי עיצוב יוצאים מתיבות הפתעה (`economy.json` → `mysteryBox.prizes` / `superMysteryBox.prizes`, סוגים `rabbi` / `cosmetic`), מגלגל המזל (`wheel.slots`), ומהעונה (`season.json`, `{"type":"cosmetic","id":"f_season"}` או `{"type":"rabbi"}`).
- `ownedCurrency` = כמה מטבעות מקבלים במקום פריט עיצוב כשכבר יש את כולם.

## הזמנות (`leaderboard.json` → `invites`)
- `newPlayerMaxRuns` – שחקן נחשב "חדש" אם שיחק לכל היותר מספר כזה של ריצות כשהוסיף חבר מהזמנה.
- `minRuns` – כמה ריצות השחקן החדש צריך לשחק אחרי ההזמנה (וגם לסיים את ההדרכה) כדי שההזמנה תיחשב.
- `rewardNew` – הפרס לשחקן החדש. `rewardInviter` – הפרס למזמין.
- `monthlyLimit` – כמה פרסי הזמנה המזמין יכול לקבל בחודש. הזמנות מעבר לזה מופיעות ברשימה בלי פרס.
- נתונים: `invites/{uid של השחקן החדש}` ב-Firestore.

## ריקודים (`cosmetics.json` → `dances`)
- כל ריקוד: `how` (shop / wheel / box / season / free), `price` או `keys` לקנייה בחנות, `move` – תנועת הקוד (pump / spin / hora / hops / sway / floss / grad), `clip` – שם האנימציה בקובץ ה-.glb של הדמות. אם בקובץ יש אנימציה בשם הזה, היא מתנגנת; אם לא, מופעלת תנועת הקוד.
- הריקוד שנבחר מופיע במסך סוף הריצה, בכרטיס הפרופיל, ועל הדמות בתפריט אחרי ריצה.

## פעילות חברים ותגובות
- כל שיא חדש נשמר בכרטיס הציבורי (`profiles/{uid}.recs`, 5 אחרונים) ומופיע בלשונית "פעילות" במסך החברים, 30 יום אחורה.
- תגובה אחת לכל שיא לכל שחקן: 🔥 😂 😮 👏 😤. בעל השיא רואה הודעה כשהוא פותח את המשחק, ומקבל התראה בטלפון כשמשימת ההתראות ב-GitHub רצה.

## year.json – סיכום שנה

| Key | What it does |
|---|---|
| `enabled` | turn the year summary on/off |
| `day`, `month` | the Hebrew date the year ends and the summary opens (month in English: Tishrei, Elul, …). Default: 1 Tishrei |
| `openDays` | how many days the summary stays open (menu pill; opens by itself the first time) |
| `forceOpen` | admin trigger: everyone sees a summary of the current year so far, right now. Turn off afterwards |
| `cardSeconds` | seconds per card before moving on |
| `kmPerTrip`, `tripName` | the funny distance comparison |
| `maxTitles`, `titles` | funny titles (names editable; the ids/conditions are fixed in code) |

How it counts: at the start of each year the lifetime counters are saved as a baseline; the summary is (counters now − baseline). The first year counts all play so far.

## Level editor and polls (Firestore, no config file)

- Levels: `levels/{code}` (public share codes). Admin app → 🛠️ שלבים: find by code, see reports, remove / restore a level, ban / unban a creator (`bannedCreators/{uid}`).
- Polls: admin app → 🗳️ סקרים: create (question + 2–6 options, Hebrew and English, end date), live results, close now, delete.

## Home screen widget (Android)

Two sizes: small (2×2: login streak, missions done today, ▶ play) and medium (4×2: today's 3 daily missions with progress bars, streak, ▶ play). The game sends the data when it goes to the background, when returning to the menu and at start; the widget redraws every 3 hours and, on a new day (Israel time), shows "new missions are waiting" instead of yesterday's. Needs the native APK (nativeVersion 9+).
