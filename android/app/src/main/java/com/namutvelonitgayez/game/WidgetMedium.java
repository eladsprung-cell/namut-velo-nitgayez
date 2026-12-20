package com.namutvelonitgayez.game;

/** Medium home screen widget (4×2): streak, today's 3 missions with progress bars, play button. */
public class WidgetMedium extends GameWidget {
    @Override protected int layout() { return R.layout.widget_medium; }
    @Override protected boolean medium() { return true; }
}
