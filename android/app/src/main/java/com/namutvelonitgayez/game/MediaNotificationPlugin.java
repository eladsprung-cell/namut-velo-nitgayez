package com.namutvelonitgayez.game;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.os.Build;
import android.support.v4.media.MediaMetadataCompat;
import android.support.v4.media.session.MediaSessionCompat;
import android.support.v4.media.session.PlaybackStateCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.content.ContextCompat;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

/**
 * The music notification (like Spotify): the song's name with previous / play-pause / next buttons.
 * Shown while the app is open (the music stops when the app goes to the background, so the
 * notification is hidden then and comes back when the player returns).
 * JS: update({ title, subtitle, playing }) / hide(); listens to "action" events: prev / next / play / pause.
 */
@CapacitorPlugin(name = "MediaNotification")
public class MediaNotificationPlugin extends Plugin {
    private static final String CHANNEL = "music_player";
    private static final int ID = 7301;
    private static final String ACTION = "com.namutvelonitgayez.game.MEDIA_ACTION";

    private MediaSessionCompat session;
    private BroadcastReceiver receiver;
    private String title = "";
    private String subtitle = "";
    private boolean playing = false;
    private boolean wanted = false; // JS asked to show it
    private boolean foreground = true;

    @Override
    public void load() {
        Context ctx = getContext();
        session = new MediaSessionCompat(ctx, "nvln-music");
        session.setCallback(new MediaSessionCompat.Callback() {
            @Override public void onPlay() { emit("play"); }
            @Override public void onPause() { emit("pause"); }
            @Override public void onSkipToNext() { emit("next"); }
            @Override public void onSkipToPrevious() { emit("prev"); }
        });
        receiver = new BroadcastReceiver() {
            @Override public void onReceive(Context c, Intent intent) {
                String a = intent.getStringExtra("a");
                if (a != null) emit(a);
            }
        };
        ContextCompat.registerReceiver(ctx, receiver, new IntentFilter(ACTION), ContextCompat.RECEIVER_NOT_EXPORTED);
        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(CHANNEL, "Music", NotificationManager.IMPORTANCE_LOW);
            ch.setShowBadge(false);
            ch.setSound(null, null);
            ctx.getSystemService(NotificationManager.class).createNotificationChannel(ch);
        }
    }

    private void emit(String a) {
        JSObject o = new JSObject();
        o.put("action", a);
        notifyListeners("action", o);
    }

    @PluginMethod
    public void update(PluginCall call) {
        title = call.getString("title", "");
        subtitle = call.getString("subtitle", "");
        playing = Boolean.TRUE.equals(call.getBoolean("playing", true));
        wanted = true;
        show();
        call.resolve();
    }

    @PluginMethod
    public void hide(PluginCall call) {
        wanted = false;
        cancel();
        call.resolve();
    }

    private PendingIntent button(String a, int code) {
        Intent i = new Intent(ACTION).setPackage(getContext().getPackageName()).putExtra("a", a);
        return PendingIntent.getBroadcast(getContext(), code, i, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private void show() {
        if (!wanted || !foreground) return;
        Context ctx = getContext();
        session.setMetadata(new MediaMetadataCompat.Builder()
            .putString(MediaMetadataCompat.METADATA_KEY_TITLE, title)
            .putString(MediaMetadataCompat.METADATA_KEY_ARTIST, subtitle)
            .build());
        session.setPlaybackState(new PlaybackStateCompat.Builder()
            .setActions(PlaybackStateCompat.ACTION_PLAY | PlaybackStateCompat.ACTION_PAUSE | PlaybackStateCompat.ACTION_PLAY_PAUSE
                | PlaybackStateCompat.ACTION_SKIP_TO_NEXT | PlaybackStateCompat.ACTION_SKIP_TO_PREVIOUS)
            .setState(playing ? PlaybackStateCompat.STATE_PLAYING : PlaybackStateCompat.STATE_PAUSED, PlaybackStateCompat.PLAYBACK_POSITION_UNKNOWN, 1f)
            .build());
        session.setActive(true);

        Intent open = ctx.getPackageManager().getLaunchIntentForPackage(ctx.getPackageName());
        PendingIntent openPi = open == null ? null : PendingIntent.getActivity(ctx, 0, open, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);

        NotificationCompat.Builder b = new NotificationCompat.Builder(ctx, CHANNEL)
            .setSmallIcon(android.R.drawable.ic_media_play)
            .setContentTitle(title)
            .setContentText(subtitle)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setShowWhen(false)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setContentIntent(openPi)
            .addAction(android.R.drawable.ic_media_previous, "Previous", button("prev", 1))
            .addAction(playing ? android.R.drawable.ic_media_pause : android.R.drawable.ic_media_play, playing ? "Pause" : "Play", button(playing ? "pause" : "play", 2))
            .addAction(android.R.drawable.ic_media_next, "Next", button("next", 3))
            .setStyle(new androidx.media.app.NotificationCompat.MediaStyle()
                .setMediaSession(session.getSessionToken())
                .setShowActionsInCompactView(0, 1, 2));
        try {
            NotificationManagerCompat.from(ctx).notify(ID, b.build());
        } catch (SecurityException e) {
            // notifications not allowed on this phone: nothing to show
        }
    }

    private void cancel() {
        NotificationManagerCompat.from(getContext()).cancel(ID);
        if (session != null) session.setActive(false);
    }

    @Override
    protected void handleOnStop() {
        foreground = false;
        cancel();
    }

    @Override
    protected void handleOnStart() {
        foreground = true;
        show();
    }

    @Override
    protected void handleOnDestroy() {
        cancel();
        if (session != null) session.release();
        try { getContext().unregisterReceiver(receiver); } catch (Exception ignored) { }
    }
}
