package com.namutvelonitgayez.game;

import android.content.Context;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The home screen widget's data: JS sends update({ json }) (today's missions, the login streak, labels in the
 * player's language) when the app goes to the background and after each run. The JSON is kept in
 * SharedPreferences and both widget sizes are redrawn.
 */
@CapacitorPlugin(name = "HomeWidget")
public class HomeWidgetPlugin extends Plugin {
    @PluginMethod
    public void update(PluginCall call) {
        String json = call.getString("json", "");
        Context ctx = getContext();
        ctx.getSharedPreferences(GameWidget.PREFS, Context.MODE_PRIVATE).edit().putString(GameWidget.KEY, json).apply();
        GameWidget.refreshAll(ctx);
        call.resolve(new JSObject());
    }
}
