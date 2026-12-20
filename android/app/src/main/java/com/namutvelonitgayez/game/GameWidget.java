package com.namutvelonitgayez.game;

import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.view.View;
import android.widget.RemoteViews;
import java.text.SimpleDateFormat;
import java.util.Date;
import java.util.Locale;
import java.util.TimeZone;
import org.json.JSONArray;
import org.json.JSONObject;

/**
 * Home screen widget (small 2×2 and medium 4×2): today's daily missions and progress, the daily login streak and
 * a "play" button. Data comes from the game (HomeWidgetPlugin). The widget redraws every few hours
 * (updatePeriodMillis); when the saved data is from an earlier day (Israel time) it says that new missions are
 * waiting instead of showing yesterday's.
 */
public abstract class GameWidget extends AppWidgetProvider {
    static final String PREFS = "nvln_widget";
    static final String KEY = "data";
    private static final int[] ROW = { R.id.w_m1, R.id.w_m2, R.id.w_m3 };
    private static final int[] TXT = { R.id.w_m1_text, R.id.w_m2_text, R.id.w_m3_text };
    private static final int[] BAR = { R.id.w_m1_bar, R.id.w_m2_bar, R.id.w_m3_bar };
    private static final int[] NUM = { R.id.w_m1_num, R.id.w_m2_num, R.id.w_m3_num };

    protected abstract int layout();
    protected abstract boolean medium();

    @Override
    public void onUpdate(Context ctx, AppWidgetManager mgr, int[] ids) {
        for (int id : ids) mgr.updateAppWidget(id, render(ctx));
    }

    static void refreshAll(Context ctx) {
        AppWidgetManager mgr = AppWidgetManager.getInstance(ctx);
        for (Class<? extends GameWidget> c : new Class[] { WidgetSmall.class, WidgetMedium.class }) {
            int[] ids = mgr.getAppWidgetIds(new ComponentName(ctx, c));
            if (ids.length == 0) continue;
            try { GameWidget w = c.newInstance(); w.onUpdate(ctx, mgr, ids); } catch (Exception ignored) { }
        }
    }

    private static String todayIsrael() {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("Asia/Jerusalem"));
        return f.format(new Date());
    }

    RemoteViews render(Context ctx) {
        RemoteViews v = new RemoteViews(ctx.getPackageName(), layout());
        Intent open = new Intent(ctx, MainActivity.class);
        open.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent pi = PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        v.setOnClickPendingIntent(R.id.w_root, pi);
        v.setOnClickPendingIntent(R.id.w_play, pi);

        String raw = ctx.getSharedPreferences(PREFS, Context.MODE_PRIVATE).getString(KEY, "");
        JSONObject d = null;
        try { if (raw != null && !raw.isEmpty()) d = new JSONObject(raw); } catch (Exception ignored) { }
        if (d == null) {
            v.setTextViewText(R.id.w_title, "נמות ולא נתגייז");
            v.setTextViewText(R.id.w_streak, "🔥 0");
            v.setTextViewText(R.id.w_status, "פתחו את המשחק כדי לראות משימות");
            v.setTextViewText(R.id.w_play, "▶ שחק");
            if (medium()) for (int r : ROW) v.setViewVisibility(r, View.GONE);
            return v;
        }
        boolean stale = !todayIsrael().equals(d.optString("date"));
        v.setTextViewText(R.id.w_title, d.optString("title", "משימות היום"));
        v.setTextViewText(R.id.w_play, d.optString("play", "▶ שחק"));
        int streak = d.optInt("streak", 0);
        // a missed day breaks the streak: if the last claim was before yesterday, show 0
        String last = d.optString("streakDate");
        if (!last.isEmpty() && !last.equals(todayIsrael()) && !last.equals(yesterdayIsrael())) streak = 0;
        v.setTextViewText(R.id.w_streak, "🔥 " + streak);
        JSONArray list = d.optJSONArray("missions");
        int n = list == null ? 0 : list.length(), done = 0;
        for (int i = 0; i < n; i++) if (list.optJSONObject(i) != null && list.optJSONObject(i).optBoolean("done")) done++;
        if (stale) v.setTextViewText(R.id.w_status, d.optString("newDay", "משימות חדשות מחכות! 🎯"));
        else v.setTextViewText(R.id.w_status, d.optString("doneLabel", "בוצעו") + " " + done + "/" + n + (n > 0 && done == n ? " ✅" : ""));
        if (medium()) {
            for (int i = 0; i < ROW.length; i++) {
                JSONObject m = (!stale && list != null && i < n) ? list.optJSONObject(i) : null;
                if (m == null) { v.setViewVisibility(ROW[i], View.GONE); continue; }
                v.setViewVisibility(ROW[i], View.VISIBLE);
                boolean ok = m.optBoolean("done");
                int have = m.optInt("p"), need = Math.max(1, m.optInt("n"));
                v.setTextViewText(TXT[i], (ok ? "✅ " : "") + m.optString("t"));
                v.setProgressBar(BAR[i], 1000, (int) Math.min(1000, have * 1000L / need), false);
                v.setTextViewText(NUM[i], ok ? "✓" : (fmt(have) + "/" + fmt(need)));
            }
        }
        return v;
    }

    private static String yesterdayIsrael() {
        SimpleDateFormat f = new SimpleDateFormat("yyyy-MM-dd", Locale.US);
        f.setTimeZone(TimeZone.getTimeZone("Asia/Jerusalem"));
        return f.format(new Date(System.currentTimeMillis() - 86400000L));
    }

    private static String fmt(int x) {
        if (x >= 10000) return (x / 1000) + "K";
        return String.valueOf(x);
    }
}
