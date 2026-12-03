import { App as CapApp } from '@capacitor/app';
import { L, loadConfigs, setLang, t } from './core/config';
import { pickLanguage } from './ui/LanguagePicker';
import { Input } from './core/Input';
import { AudioManager } from './core/Audio';
import { SaveManager } from './core/Save';
import { Updates, consumeLaunchScreen } from './core/Updates';
import { Push } from './core/Push';
import { Game } from './game/Game';
import { UI } from './ui/UI';
import { UpdatesUI } from './ui/UpdatesUI';
import { ShopUI } from './ui/ShopUI';
import { Economy } from './core/Economy';
import { Cloud, type CloudConfig } from './core/Cloud';
import { AccountUI } from './ui/AccountUI';
import { assetUrl } from './core/config';
import type { RunResult } from './game/Game';

async function boot() {
  const [cfg, appCfg, cloudCfg] = await Promise.all([
    loadConfigs(), Updates.loadConfig(),
    fetch(assetUrl('config/cloud.json')).then((r) => r.json() as Promise<CloudConfig>),
  ]);
  const save = new SaveManager(cfg.game);
  // Language: chosen once on first launch, changeable in settings (which reloads the page).
  if (!save.data.settings.language) {
    document.documentElement.dir = 'ltr';
    save.data.settings.language = await pickLanguage(document.getElementById('ui')!);
    save.save(false);
  }
  setLang(save.data.settings.language);
  document.title = t('title');
  const audio = new AudioManager(cfg.audio);
  audio.sfxOn = save.data.settings.sfx;
  audio.musicOn = save.data.settings.music;
  const updates = new Updates(appCfg);
  const eco = new Economy(cfg, save);

  let ui!: UI;
  let updUI!: UpdatesUI;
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
      pendingResult = r;
      const cost = eco.reviveCost(game.revivesThisRun);
      ui.clearOffers();
      ui.showRevive(cost, save.data.keys, cfg.economy.revive.offerSeconds);
    },
  });

  let pendingResult: RunResult | null = null;
  let reloadWhenIdle = false;
  const finishRun = () => {
    const r = pendingResult;
    if (!r) return;
    pendingResult = null;
    {
      const d = save.data;
      const isNewHigh = r.score > d.highScore;
      d.highScore = Math.max(d.highScore, r.score);
      d.currency += r.currency;
      d.totalRuns++;
      save.save();
      ui.showGameOver(r, isNewHigh);
      updUI.maybeAskNotifications(appCfg.askNotificationsAfterRuns, 'over');
    }
  };

  const toMenu = () => { if (reloadWhenIdle) { location.reload(); return; } ui.clearOffers(); game.toMenu(); ui.show('menu'); audio.playMusic('menu'); };
  ui = new UI(save, {
    play: () => {
      // a required update blocks playing
      if (updates.status.available && updates.status.latest?.required) { updUI.open('menu'); return; }
      game.start(); ui.show('hud');
    },
    pause: () => { game.pause(); ui.show('pause'); },
    resume: () => { ui.show('hud'); game.resume(); },
    useBoard: () => { game.useSkateboard(); },
    useHeadstart: () => game.useHeadstart(),
    useScoreBooster: () => game.useScoreBooster(),
    quit: toMenu,
    openUpdates: () => updUI.open('menu'),
    openSettings: () => updUI.openSettings(),
    openShop: () => shop.open(),
    openMaps: () => ui.showMaps(
      cfg.maps.map((m) => ({ id: m.id, icon: m.icon, name: L(m.name), desc: L(m.desc) })),
      save.data.selectedMap,
      (id) => {
        const m = cfg.maps.find((x) => x.id === id)!;
        save.data.selectedMap = id;
        save.save();
        game.setMap(m);
        ui.show('menu');
        ui.refreshMenu(L(m.name));
      },
    ),
    revive: () => {
      const cost = eco.reviveCost(game.revivesThisRun);
      if (!eco.spend('keys', cost)) { finishRun(); return; }
      pendingResult = null;
      const rv = cfg.economy.revive;
      game.revive(rv.invulnerableSeconds, rv.clearDistance);
      ui.show('hud');
    },
    skipRevive: () => finishRun(),
  });

  const push = new Push(appCfg.updatesTopic, () => {
    if (game.state === 'running') game.pause();
    updUI.open('menu');
  }, () => updates.check());
  const cloud = new Cloud(cloudCfg, save);
  // Progress was replaced (newer cloud copy / switched account): reload so every screen shows it,
  // but never in the middle of a run.
  cloud.onProgressReplaced = () => {
    if (game.state === 'running' || game.state === 'paused') reloadWhenIdle = true;
    else location.reload();
  };
  updUI = new UpdatesUI(ui, updates, push, save, audio, async (l) => {
    save.data.settings.language = l;
    save.save(false);
    await push.setLanguage(l);
    location.reload();
  });
  let shop!: ShopUI;
  const account = new AccountUI(ui, cloud, cloudCfg, audio, () => updUI.openSettings());

  const map = cfg.maps.find((m) => m.id === save.data.selectedMap) ?? cfg.maps[0];
  await game.setup(map, save.data.selectedRunner);
  shop = new ShopUI(ui, cfg, eco, save, game, audio, () => { ui.show('menu'); ui.refreshMenu(); });
  ui.show('menu');
  ui.refreshMenu(L(map.name));
  audio.playMusic('menu');

  // The game booted fine: confirm this (live-updated) bundle so it isn't rolled back.
  await updates.markAppReady();
  push.init();
  cloud.init();
  updates.check().then((st) => {
    if (st.available && st.latest?.required) updUI.open('menu');
  });
  consumeLaunchScreen().then((screen) => { if (screen === 'updates') updUI.open('menu'); });

  const input = new Input(document.body, cfg.game.input.swipeMinDistance, cfg.game.input.doubleTapMs);
  input.on((a) => game.handleInput(a));

  const pauseIfRunning = () => { if (game.state === 'running') { game.pause(); ui.show('pause'); } };
  document.addEventListener('visibilitychange', () => { if (document.hidden) pauseIfRunning(); });
  CapApp.addListener('pause', pauseIfRunning).catch(() => {});
  CapApp.addListener('resume', () => {
    updUI.onResume();
    if (game.state !== 'running') { updates.check(); cloud.init(); }
  }).catch(() => {});
  CapApp.addListener('backButton', () => {
    const screen = ui.current;
    if (game.state === 'running') pauseIfRunning();
    else if (game.state === 'paused') { ui.show('hud'); game.resume(); }
    else if (screen === 'shop') { shop['close'](); }
    else if (screen === 'maps') ui.show('menu');
    else if (account.back()) { /* handled */ }
    else if (screen === 'revive') ui.actions.skipRevive();
    else if (screen === 'updates' || screen === 'settings' || screen === 'notif') {
      if (!(updates.status.available && updates.status.latest?.required)) ui.show(screen === 'notif' ? 'over' : 'menu');
    }
    else if (game.state === 'over') toMenu();
    else CapApp.exitApp();
  }).catch(() => {});

  if (import.meta.env.DEV) Object.assign(window as any, { game, cloud, save });
  const loop = () => { game.frame(); requestAnimationFrame(loop); };
  loop();
}

boot().catch((e) => {
  console.error(e);
  document.body.innerHTML = `<pre style="color:#fff;padding:16px;white-space:pre-wrap">${t('loadError')}:\n${e}</pre>`;
});
