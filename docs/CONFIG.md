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
