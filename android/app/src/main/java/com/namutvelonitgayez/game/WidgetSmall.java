package com.namutvelonitgayez.game;

/** Small home screen widget (2×2): streak, missions done today, play button. */
public class WidgetSmall extends GameWidget {
    @Override protected int layout() { return R.layout.widget_small; }
    @Override protected boolean medium() { return false; }
}
