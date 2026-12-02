import { App as CapApp } from '@capacitor/app';
import { loadConfigs } from './core/config';
import { Input } from './core/Input';
import { AudioManager } from './core/Audio';
import { SaveManager } from './core/Save';
import { Game } from './game/Game';
import { UI } from './ui/UI';

async function boot() {
  const cfg = await loadConfigs();
  const save = new SaveManager(cfg.game);
  const audio = new AudioManager(cfg.audio);
  audio.sfxOn = save.data.settings.sfx;
  audio.musicOn = save.data.settings.music;

  let ui!: UI;
  const game = new Game(document.getElementById('game')!, cfg, audio, save, {
    onHud: (s, c, m) => ui.hud(s, c, m),
    onPowerups: (list) => ui.hudTimers(list),
    onToast: (text) => ui.toast(text),
    onBoards: (n) => ui.boards(n),
    onRunStart: () => {
      const inv = save.data.inventory;
      ui.offerBoosters(inv.headstart, inv.scoreBooster, cfg.game.boosters.offerSeconds);
    },
    onCaught: (r) => {
      const d = save.data;
      const isNewHigh = r.score > d.highScore;
      d.highScore = Math.max(d.highScore, r.score);
      d.currency += r.currency;
      d.totalRuns++;
      save.save();
      ui.clearOffers();
      ui.showGameOver(r, isNewHigh);
    },
  });

  ui = new UI(save, {
    play: () => { game.start(); ui.show('hud'); },
    pause: () => { game.pause(); ui.show('pause'); },
    resume: () => { ui.show('hud'); game.resume(); },
    useBoard: () => { game.useSkateboard(); },
    useHeadstart: () => game.useHeadstart(),
    useScoreBooster: () => game.useScoreBooster(),
    quit: () => { ui.clearOffers(); game.toMenu(); ui.show('menu'); audio.playMusic('menu'); },
  });

  const map = cfg.maps.find((m) => m.id === save.data.selectedMap) ?? cfg.maps[0];
  await game.setup(map, save.data.selectedRunner);
  ui.show('menu');
  ui.refreshMenu(map.name.he);
  audio.playMusic('menu');

  const input = new Input(document.body, cfg.game.input.swipeMinDistance, cfg.game.input.doubleTapMs);
  input.on((a) => game.handleInput(a));

  const pauseIfRunning = () => { if (game.state === 'running') { game.pause(); ui.show('pause'); } };
  document.addEventListener('visibilitychange', () => { if (document.hidden) pauseIfRunning(); });
  CapApp.addListener('pause', pauseIfRunning).catch(() => {});
  CapApp.addListener('backButton', () => {
    if (game.state === 'running') pauseIfRunning();
    else if (game.state === 'paused') { ui.show('hud'); game.resume(); }
    else if (game.state === 'over') { game.toMenu(); ui.show('menu'); }
    else CapApp.exitApp();
  }).catch(() => {});

  if (import.meta.env.DEV) (window as any).game = game;
  const loop = () => { game.frame(); requestAnimationFrame(loop); };
  loop();
  document.getElementById('loading')?.remove();
}

boot().catch((e) => {
  console.error(e);
  document.body.innerHTML = `<pre style="color:#fff;padding:16px;white-space:pre-wrap">שגיאה בטעינה:\n${e}</pre>`;
});
