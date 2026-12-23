import '@fontsource-variable/rubik';
import { Ghosts } from './core/Ghosts';
import { Duels, type Duel } from './core/Duels';
import { DoubleUI } from './ui/DoubleUI';
import { CrashReports } from './core/CrashReports';
import { ShareScore } from './ui/ShareScore';
import { DuelsUI } from './ui/DuelsUI';
import { Season } from './core/Season';
import { Holidays, HOLIDAY_IDS } from './core/Holidays';
import { DayTime } from './core/DayTime';
import { SeasonUI } from './ui/SeasonUI';
import { hashString } from './core/rng';
import { Wheel } from './core/Wheel';
import { WheelUI } from './ui/WheelUI';
import { MusicUI } from './ui/MusicUI';
import { App as CapApp } from '@capacitor/app';
import { APP_NAME, L, loadConfigs, setLang, t } from './core/config';
import { pickLanguage } from './ui/LanguagePicker';
import { Cosmetics, Prestige } from './core/Cosmetics';
import { ProfileUI, prestigeBadge, runnerColors } from './ui/ProfileUI';
import { avatarUrl } from './ui/Art';
import { CollectionUI } from './ui/CollectionUI';
import { Buzz } from './core/Haptics';
import { Input } from './core/Input';
import { AudioManager } from './core/Audio';
import { SaveManager } from './core/Save';
import { Updates, consumeLaunchScreen } from './core/Updates';
import { Push } from './core/Push';
import { Game } from './game/Game';
import { Models } from './game/Models';
import { UI } from './ui/UI';
import { UpdatesUI } from './ui/UpdatesUI';
import { ShopUI } from './ui/ShopUI';
import { Economy } from './core/Economy';
import { Cloud, CloudError, type CloudConfig } from './core/Cloud';
import { AccountUI } from './ui/AccountUI';
import { assetUrl } from './core/config';
import type { RunResult, RunGoal, GoalResult } from './game/Game';
import { Calendar } from './core/Calendar';
import { Progress } from './core/Progress';
import { Leaderboard } from './core/Leaderboard';
import { MetaUI, prizeIcon, rewardText } from './ui/MetaUI';
import { Friends } from './core/Friends';
import { Invites } from './core/Invites';
import { Activity } from './core/Activity';
import { Levels } from './core/Levels';
import { Polls } from './core/Polls';
import { PollsUI } from './ui/PollsUI';
import { Year } from './core/Year';
import { YearUI } from './ui/YearUI';
import { Widget } from './core/Widget';
import { LevelsUI, LevelRun } from './ui/LevelsUI';
import { levelHash } from './core/LevelData';
import { FriendsUI } from './ui/FriendsUI';
import { NamePicker, loadNames } from './core/Names';
import { guessQuality, lowerQuality, setQuality } from './game/Quality';
import { Story, StoryLevel } from './core/Story';
import { StoryUI, GoalBar } from './ui/StoryUI';
import { Trials } from './core/Trials';
import { TrialsUI } from './ui/TrialsUI';
import { Weekend, WeekendNow } from './core/Weekend';
import { WeekendUI } from './ui/WeekendUI';
import { Deals } from './core/Deals';
import { Reminders } from './core/Reminders';
import { AdminInbox } from './core/AdminInbox';

async function boot() {
  const [cfg, appCfg, cloudCfg] = await Promise.all([
    loadConfigs(), Updates.loadConfig(),
    fetch(assetUrl('config/cloud.json')).then((r) => r.json() as Promise<CloudConfig>),
    // your own 3D models for obstacles / pickups / scenery (assets/models), if any
    Models.load(),
    // the bundled Hebrew font must be ready before signs are drawn on canvases (never wait more than 1.5 s)
    Promise.race([
      Promise.all(['400', '700', '900'].map((w) => document.fonts.load(`${w} 20px "Rubik Variable"`, 'אבג abc'))),
      new Promise((r) => setTimeout(r, 1500)),
    ]).catch(() => {}),
  ]);
  document.getElementById('splash')?.remove();
  const save = new SaveManager(cfg.game);
  // Language: chosen once on first launch, changeable in settings (which reloads the page).
  if (!save.data.settings.language) {
    document.documentElement.dir = 'ltr';
    save.data.settings.language = await pickLanguage(document.getElementById('ui')!);
    save.save(false);
  }
  setLang(save.data.settings.language);
  // Graphics quality: guessed from the phone on first launch, changeable in settings (reloads the game)
  const gs = save.data.settings;
  if (!gs.graphics) { gs.graphics = guessQuality(); gs.graphicsAuto = true; gs.graphicsChecks = 0; save.save(false); }
  setQuality(gs.graphics, cfg.game.graphics);
  document.title = APP_NAME;
  const audio = new AudioManager(cfg.audio);
  audio.sfxOn = save.data.settings.sfx;
  audio.musicOn = save.data.settings.music;
  const updates = new Updates(appCfg);
  const eco = new Economy(cfg, save);
  const cal = new Calendar(cfg.events);
  const progress = new Progress(cfg, save, eco, cal, t);
  const cosmetics = new Cosmetics(cfg, save, eco);
  // rabbi cards and cosmetics won from boxes, the wheel and the season
  eco.special = ({ type, src, id }) => {
    if (type === 'rabbi') {
      const r = cosmetics.drawRabbi();
      return { icon: '🃏', label: `${t('prize_rabbi')}: ${L(r.card.name)}${r.dup ? ` · ${t('col_dup').replace('{n}', String(r.currency))}` : ''}` };
    }
    const item = id ? cosmetics.find(id) : cosmetics.randomUnowned(src);
    if (!item || cosmetics.owns(item.id)) {
      const c = cfg.cosmetics.ownedCurrency ?? 1500;
      save.data.currency += c;
      return { icon: '📖', label: `${c.toLocaleString()} ${t('prize_currency')}` };
    }
    cosmetics.give(item.id);
    const kind = cosmetics.kindOf(item.id);
    return { icon: kind === 'frame' ? '🖼️' : kind === 'bg' ? '🌄' : '💃', label: `${t(kind === 'frame' ? 'col_frame' : kind === 'bg' ? 'col_bg' : 'col_dance')}: ${L(item.name)}` };
  };
  const prestige = new Prestige(cfg, save);
  const season = new Season(cfg.season, save, cal);
  const holidays = new Holidays(cfg.holidays, cal, save);
  /** the weekend mode of the current run (null = a normal run); wantWeekend = the next play() is a weekend run */
  let weekendRun: WeekendNow | null = null;
  let wantWeekend = false;
  const dayTime = new DayTime(cfg.game.dayNight, cal, save);

  // word letter colors for the screens (same as on the track)
  document.documentElement.style.setProperty('--daily', cfg.game.letters.dailyColor);
  document.documentElement.style.setProperty('--weekly', cfg.game.letters.weeklyColor);
  let ui!: UI;
  let updUI!: UpdatesUI;
  // vibrations (Settings → vibration)
  const buzz = new Buzz(cfg.game.haptics);
  buzz.on = save.data.settings.vibration !== false;
  document.body.classList.toggle('left-handed', !!save.data.settings.leftHanded);
  const game = new Game(document.getElementById('game')!, cfg, audio, save, {
    onHud: (s, c, m) => ui.hud(s, c, m),
    onPowerups: (list) => ui.hudTimers(list),
    onToast: (text) => ui.toast(text),
    onBoards: (n) => ui.boards(n),
    onRunStart: () => {
      if (game.inGoal) return; // story levels / time trials: no boosters
      const inv = save.data.inventory;
      ui.offerBoosters(inv.headstart, inv.scoreBooster, cfg.game.boosters.offerSeconds);
    },
    onCaught: (r) => {
      pendingResult = r;
      const cost = eco.reviveCost(game.revivesThisRun);
      ui.clearOffers();
      ui.showRevive(cost, save.data.keys, cfg.economy.revive.offerSeconds);
    },
    onBox: (kind) => progress.trackBox(kind),
    onLetter: () => progress.collectLetter(),
    onWeekLetter: () => progress.collectWeekLetter(),
    onTutorial: (v) => ui.tutorial(v),
    onIntro: (b) => ui.intro(b),
    onSpeech: (b) => ui.speech(b),
    onHaptic: (k) => buzz.play(k),
    onBoss: (e, reward) => {
      if (e === 'warn') ui.banner(`⚠️ ${t('bossComing')}`, t('bossFight'));
      if (e === 'won') {
        ui.toast(`🏆 ${t('bossWon')}`);
        if (reward) progress.grant(reward, t('bossName'));
      }
    },
    onPhone: (off) => ui.phoneOff(off),
    onGoalHud: (v) => goalBar.update(v),
    onGoalEnd: (r) => goalEnded(r),
    onToken: () => {
      const tier = season.add(1);
      if (tier) { ui.toast(`🎓 ${t('seasonTierUp').replace('{n}', String(tier))}`); audio.play('powerup'); }
    },
    onTutorialDone: (skipped) => {
      save.data.flags.tutorialDone = true;
      delete save.data.flags.tutorialReplay;
      // a small reward for finishing the first tutorial (once per account)
      const rw = cfg.game.tutorial.rewardCurrency ?? 0;
      if (!skipped && rw > 0 && !save.data.lifetime.tutorialReward) {
        save.data.lifetime.tutorialReward = 1;
        save.data.currency += rw;
        window.setTimeout(() => ui.toast(`🎓 ${t('tut_reward').replace('{n}', String(rw))}`), 2800);
      }
      save.save(false);
      if (!skipped) audio.play('powerup');
    },
  });
  // day/night by the real time in Israel + winter rain
  game.dayClock = () => dayTime.state();
  game.applySky(true);
  window.addEventListener('daynight', () => game.applySky());
  progress.onToast = (text) => ui.toast(text);
  // automatic quality: if the first runs are slow, drop one level (right away for shadows/glow/resolution)
  game.onSlow = (fps) => {
    if (!gs.graphicsAuto || gs.graphics === 'low') return;
    gs.graphics = lowerQuality(gs.graphics!);
    save.save(false);
    setQuality(gs.graphics, cfg.game.graphics);
    game.applyLiveQuality();
    console.info(`[graphics] ${fps.toFixed(0)} FPS: lowered to ${gs.graphics}`);
  };

  /** Day event + mission multiplier + today's word letter, applied before every run. */
  const applyMods = (neutral = false) => {
    // a challenge run uses neutral odds (the same track as the challenger, whatever today's event is)
    const ev = neutral ? {} : cal.todayEvent()?.mods ?? {};
    game.setMods({
      currencyMultiplier: ev.currencyMultiplier ?? 1,
      powerupOdds: ev.powerupOdds ?? 1,
      boxOdds: ev.boxOdds ?? 1,
      multiplierAdd: progress.missionMultiplier() - 1 + (ev.multiplierAdd ?? 0),
      freeHeadstart: !!ev.freeHeadstart,
    });
    const sn = season.current();
    game.setSeasonToken(sn ? { color: sn.def.token.color, symbol: sn.def.token.symbol, spawn: cfg.season.spawn } : null);
    game.setLetter(progress.nextLetter());
    game.setWeekLetter(progress.nextWeekLetter());
    game.setHoliday(holidays.current(), cfg.holidays);
  };

  /** Shabbat / blocked periods: show the closed screen (never in the middle of a run). */
  const checkBlock = (): boolean => {
    const b = cal.block();
    const midRun = game.state === 'running' || game.state === 'paused' || game.state === 'caught';
    if (b.blocked) {
      if (!midRun && ui.current !== 'reward') meta.showBlocked(b.until, b.reason);
      return true;
    }
    if (ui.current === 'shabbat') { game.toMenu(); ui.show('menu'); }
    return false;
  };

  let pendingResult: RunResult | null = null;
  /** the WhatsApp challenge being played now (set when it is accepted, cleared when the run ends) */
  let activeDuel: Duel | null = null;
  let duelRun: Duel | null = null;
  let lastRun: { seed: number; map: string; score: number; dist: number; data: string; runner: string } | null = null;
  let reloadWhenIdle = false;
  const tutNow = () => game.inTutorial;
  let doubleUI: DoubleUI | null = null;
  const finishRun = () => {
    const r = pendingResult;
    if (!r) return;
    pendingResult = null;
    {
      const d = save.data;
      const wkRun = weekendRun;
      const isNewHigh = !wkRun && r.score > d.highScore;
      if (!wkRun) { d.highScore = Math.max(d.highScore, r.score); year.onRun(r.score); }
      // מחזור: more currency per prestige level (currency only, not score)
      if (r.currency > 0) r.currency = Math.round(r.currency * prestige.bonus());
      d.currency += r.currency;
      progress.commitRun({ stats: r.stats, score: r.score, distance: r.distance }, { map: game.mapId, runner: d.selectedRunner, currency: r.currency });
      // season tiers reached in this run: their rewards (exclusive items go straight to the collection)
      for (const { tier, reward } of season.takeReached()) {
        const title = `${season.name()} · ${t('tier')} ${tier}`;
        if (reward.type === 'runner' && reward.id) {
          if (!d.ownedRunners.includes(reward.id)) d.ownedRunners.push(reward.id);
          ui.banner(`🎉 ${t('seasonUnlocked')}`, L(cfg.characters.runners.find((x) => x.id === reward.id)?.name ?? { he: '', en: '' }));
        } else if (reward.type === 'board' && reward.id) {
          if (!d.ownedBoards.includes(reward.id)) d.ownedBoards.push(reward.id);
          ui.banner(`🎉 ${t('seasonUnlocked')}`, L(cfg.boards.boards.find((x) => x.id === reward.id)?.name ?? { he: '', en: '' }));
        } else progress.grant({ type: reward.type as 'currency', amount: reward.amount ?? 1, id: reward.id }, title);
      }
      // a run during a holiday: the holiday's reward, once
      const hol = holidays.current();
      if (hol && !tutNow()) {
        const rw = holidays.claim(hol);
        if (rw.length) {
          const title = `${holidays.def(hol).emoji} ${holidays.name(hol)}`;
          for (const x of rw) progress.grant(x, title);
        }
      }
      d.totalRuns++;
      reminders.played();
      save.save();
      if (wkRun) {
        // its own leaderboard + the reward for playing (once per weekend)
        lb.uid().then((uid) => weekend.finished(wkRun, r.score, d.selectedRunner, lb.name(uid)))
          .then((rw) => { for (const x of rw) progress.grant(x, `${wkRun.mode.icon} ${t('wkRewardToast')}`); })
          .catch(() => {});
      } else lb.report(r.score).then(() => friends.publish()).catch(() => {});
      if (!tutNow() && friends.canUse()) invites.afterRun()
        .then((rw) => { for (const x of rw) progress.grant(x, `🎁 ${t('inviteRewardNew')}`); if (rw.length) save.save(); })
        .catch(() => {});
      const data = game.recorder.encode();
      const tut = game.inTutorial;
      lastRun = tut ? null : { seed: game.runSeed, map: game.mapId, score: r.score, dist: r.distance, data, runner: d.selectedRunner };
      // a challenge run is on someone else's track: not my ghost for today
      if (!duelRun && !tut && !wkRun) ghosts.upload({ seed: game.runSeed, map: game.mapId, score: r.score, dist: r.distance, data }, d.selectedRunner).catch(() => {});
      ui.showGameOver(r, isNewHigh);
      showOverDance(!tut);
      duelsUI.refreshOver();
      shareScore.refresh();
      doubleUI?.newRun(tut ? 0 : r.currency);
      // rewards earned during the run (mission sets, daily word, boxes), then maybe the notification prompt
      const after = () => meta.showPending(() => {
        ui.show('over');
        if (!checkBlock()) updUI.maybeAskNotifications(appCfg.askNotificationsAfterRuns, 'over');
      });
      const duel = duelRun;
      duelRun = null;
      if (duel) {
        duels.submit(duel, r.score).then(({ won, reward }) => duelsUI.showResult(duel, r.score, won, reward, after)).catch(after);
      } else after();
    }
  };

  /** Resume after a pause: 3-2-1 on screen with the game frozen, then continue. */
  const resumeWithCountdown = () => {
    ui.show('hud');
    ui.countdown(cfg.game.pause.resumeCountdownSeconds, () => game.resume(), () => audio.play('tick'));
  };

  // dances: my equipped dance on the game-over screen (tap to dance again), and the 3D runner in the menu
  let danceNext = false;
  const showOverDance = (on: boolean) => {
    const slot = document.querySelector('#o-dance') as HTMLElement | null;
    if (!slot) return;
    const dn = cosmetics.dance();
    danceNext = on && dn.move !== 'none';
    if (!danceNext) { slot.innerHTML = ''; return; }
    slot.innerHTML = `<img class="dance-${dn.move}" src="${avatarUrl(runnerColors(cfg, save.data.selectedRunner))}" alt=""><span>💃 ${L(dn.name)}</span>`;
    slot.onclick = () => { const img = slot.querySelector('img')!; img.classList.remove(`dance-${dn.move}`); void img.offsetWidth; img.classList.add(`dance-${dn.move}`); };
  };
  const toMenu = () => {
    ui.cancelCountdown();
    goalBar?.show(false);
    if (reloadWhenIdle) { location.reload(); return; }
    wantWeekend = false;
    ui.clearOffers(); game.toMenu(); ui.show('menu'); audio.playMusic('menu');
    if (danceNext) { danceNext = false; const dn = cosmetics.dance(); setTimeout(() => game.dance(dn.move, dn.clip), 400); }
    checkBlock();
  };
  // ---- story levels / time trials: a run with an end line (Game.goal)
  type GoalRun = { kind: 'story'; level: StoryLevel } | { kind: 'trial'; dist: number; day: string } | { kind: 'custom'; run: LevelRun };
  let goalRun: GoalRun | null = null;
  let goalBar: GoalBar = null!;
  const playGoal = (goal: RunGoal, mapId: string, seed: number, run: GoalRun) => {
    if (updates.status.available && updates.status.latest?.required) { updUI.open('menu'); return; }
    if (checkBlock()) return;
    const m = cfg.maps.find((x) => x.id === mapId) ?? cfg.maps[0];
    if (game.mapId !== m.id) game.setMap(m);
    applyMods(true);
    // the same track for everyone: no personal word letters / season tokens on it
    game.setLetter(null); game.setWeekLetter(null); game.setSeasonToken(null);
    game.goal = goal;
    goalRun = run;
    game.runSeed = seed;
    game.start(false);
    if (run.kind === 'trial') onTrialStart(run);
    goalBar.show(true);
    ui.clearOffers();
    ui.show('hud');
  };
  /** the level / trial ended: currency + missions as in any run, then its own result screen */
  const goalEnded = (r: GoalResult) => {
    const run = goalRun;
    goalBar.show(false);
    ui.clearOffers();
    const d = save.data;
    if (run?.kind === 'custom') { customEnded(run.run, r); return; }
    d.currency += r.result.currency;
    reminders.played();
    progress.commitRun({ stats: r.result.stats, score: r.result.score, distance: r.result.distance });
    save.save();
    if (!run) return;
    if (run.kind === 'story') {
      const l = run.level;
      const met = story.check(l, r);
      const rec = story.record(l, met);
      const texts: string[] = [];
      for (const x of rec.rewards) { progress.grant(x, `📖 ${L(l.name)}`); texts.push(`${prizeIcon(x.type)} ${rewardText(x)}`); }
      if (rec.chapter) for (const x of rec.chapter.completeReward) { progress.grant(x, `${rec.chapter.icon} ${L(rec.chapter.name)} · ${t('storyChapterDone')}`); texts.push(`${prizeIcon(x.type)} ${rewardText(x)}`); }
      save.save();
      setTimeout(() => meta.showPending(() => storyUI.showResult(l, met, r.finished, r.reason, texts)), r.finished ? 900 : 200);
    } else onTrialEnd(run, r);
  };
  let customEnded: (run: LevelRun, r: GoalResult) => void = () => {};
  let onTrialStart: (run: GoalRun & { kind: 'trial' }) => void = () => {};
  let onTrialEnd: (run: GoalRun & { kind: 'trial' }, r: GoalResult) => void = () => {};

  ui = new UI(save, {
    play: () => {
      // a required update blocks playing
      if (updates.status.available && updates.status.latest?.required) { updUI.open('menu'); return; }
      if (checkBlock()) return;
      game.goal = null;
      goalRun = null;
      goalBar.show(false);
      // a weekend-mode run (from its screen, or "again" after one)
      const wkNow = wantWeekend ? weekend.current() : null;
      weekendRun = wkNow;
      game.weekendMode = wkNow?.mode.id ?? null;
      game.lavaCfg = cfg.weekend.lava;
      const duel = wkNow ? null : activeDuel;
      activeDuel = null;
      duelRun = duel;
      // a challenge: the challenger's map and seed; otherwise back to my own map
      const myMap = cfg.maps.find((m) => m.id === save.data.selectedMap) ?? cfg.maps[0];
      const wantMap = duel ? cfg.maps.find((m) => m.id === duel.map) ?? myMap : myMap;
      if (game.mapId !== wantMap.id) game.setMap(wantMap);
      applyMods(!!duel);
      if (gs.graphicsAuto && (gs.graphicsChecks ?? 0) < cfg.game.graphics.autoCheck.runs) {
        gs.graphicsChecks = (gs.graphicsChecks ?? 0) + 1; save.save(false); game.checkFps();
      }
      // the guided first run: a new player, or asked for again in Settings
      const fl = save.data.flags;
      // the daily shared track: everyone runs the same track on each map today (friend ghosts can match)
      game.runSeed = duel ? duel.seed : wkNow ? hashString(`weekend|${wkNow.key}|${game.mapId}`) : hashString(`${cal.dateKey()}|${game.mapId}`);
      const tutNowRun = !duel && !wkNow && (!!fl.tutorialReplay || (!fl.tutorialDone && save.data.totalRuns === 0));
      // the opening scene: before the very first run, and again when the tutorial is replayed from Settings
      const introNow = tutNowRun && !!cfg.game.intro?.enabled && (!!fl.tutorialReplay || !fl.introSeen);
      if (introNow) { fl.introSeen = true; save.save(false); }
      game.start(tutNowRun, introNow);
      if (duel) {
        // the challenger's ghost runs next to me
        game.setGhost({ name: duel.name, runner: cfg.characters.runners.find((r) => r.id === duel.runner) ?? cfg.characters.runners[0], data: duel.data, recordDist: duel.dist });
      } else if (!game.inTutorial && !wkNow) {
        // a friend's ghost (arrives a moment after the start; the ghost's clock is the run's clock)
        const runId = ++ghostRunId;
        ghosts.choose(game.runSeed, game.mapId).then((g) => {
          if (!g || runId !== ghostRunId || game.state !== 'running') return;
          game.setGhost({ name: g.name, runner: cfg.characters.runners.find((r) => r.id === g.runner) ?? cfg.characters.runners[0], data: g.run?.data, recordDist: g.recordDist });
        }).catch(() => {});
      }
      ui.show('hud');
    },
    pause: () => { ui.cancelCountdown(); game.pause(); ui.show('pause'); },
    resume: () => resumeWithCountdown(),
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
    skipTutorial: () => game.skipTutorial(),
    skipIntro: () => game.endIntro(),
  });

  const push = new Push(appCfg.updatesTopic, () => {
    if (game.state === 'running') game.pause();
    updUI.open('menu');
  }, () => updates.check());
  const cloud = new Cloud(cloudCfg, save);
  // crash reports from players' phones (admin app → 💥 קריסות)
  const crashes = new CrashReports(cloud, () => ({ state: game.state, map: game.mapId }));
  const weekend = new Weekend(cfg.weekend, cal, save, holidays, cloud);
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
  let wheelUI: WheelUI | null = null;
  const lb = new Leaderboard(cfg.leaderboard, cloud, save, cal, (uid) => {
    const first = cloud.info().name.split(' ')[0];
    return first || `${t('guest')} ${uid.slice(-4).toUpperCase()}`;
  });
  const meta = new MetaUI(ui, cfg, progress, lb, cal, audio);
  const menuHooks: (() => void)[] = [];
  // holiday banner on the main menu
  const holEl = ui.el(`<button class="pill holiday-pill" id="m-holiday" hidden></button>`);
  document.querySelector('#screen-menu .menu-title, .menu-title')?.appendChild(holEl);
  const weekendUI = new WeekendUI(ui, cfg, weekend, () => lb.uid());
  holEl.after(weekendUI.pill);
  // polls (created in the admin app)
  const pollsUI = new PollsUI(ui, new Polls(cloud, save), audio);
  weekendUI.pill.after(pollsUI.pill);
  menuHooks.push(() => { pollsUI.refresh().catch(() => {}); });
  // סיכום שנה (opens by itself the first time it is available)
  const year = new Year(cfg.year, cal, save, () => prestige.level);
  year.tick();
  const yearUI = new YearUI(ui, cfg, year, audio, {
    friendsRank: async () => {
      if (!cloud.info().signedIn) return null;
      const rows = await friends.friendsBoard();
      if (rows.length < 2) return null;
      rows.sort((a, b) => b.best - a.best);
      return [rows.findIndex((r) => r.me) + 1, rows.length - 1];
    },
  });
  pollsUI.pill.after(yearUI.pill);
  menuHooks.push(() => { if (!game.inTutorial) yearUI.refresh(); });
  // home screen widget: today's missions + login streak (updated at start, after runs, and when the app closes)
  const widget = new Widget(progress, save, cal);
  menuHooks.push(() => widget.push());
  setTimeout(() => widget.push(), 3000);
  weekendUI.onPlay = () => { wantWeekend = true; ui.actions.play(); };
  menuHooks.push(() => { weekendUI.refreshPill(); if (ui.current === 'menu') wantWeekend = false; });
  const refreshHoliday = () => {
    const id = holidays.current();
    holEl.hidden = !id;
    if (!id) return;
    const d = holidays.def(id);
    holEl.textContent = `${d.emoji} ${L(d.banner)}`;
    holEl.classList.toggle('claimed', holidays.rewardClaimed(id));
  };
  holEl.addEventListener('click', () => {
    const id = holidays.current();
    if (!id) return;
    const d = holidays.def(id);
    const rw = d.reward.map((r) => `${prizeIcon(r.type)} ${rewardText(r)}`).join(' + ');
    ui.toast(holidays.rewardClaimed(id) ? `${d.emoji} ${t('holidayClaimed')}` : `${d.emoji} ${t('holidayReward').replace('{r}', rw)}`);
  });
  ui.onShow = (name) => {
    if (name === 'menu') {
      meta.refreshMenu();
      refreshHoliday();
      for (const h of menuHooks) h();
      // daily login calendar pops up by itself (not before the first run: the tutorial comes first)
      if (save.data.totalRuns > 0) setTimeout(() => meta.maybeAutoLogin(), 400);
    }
    if (name === 'pause') meta.refreshPause(game.liveRun());
    if (name === 'friends') { friendsUI.refresh(); if (friends.canUse()) runPendingLink(); }
  };
  {
    // Settings: play the tutorial again (starts a run with it right away)
    const panel = document.querySelector('#settings .panel')!;
    const b = ui.el(`<button class="btn gray" id="st-tutorial">🎓 ${t('tut_replay')}</button>`);
    panel.insertBefore(b, panel.querySelector('#st-updates'));
    b.addEventListener('click', () => {
      save.data.flags.tutorialReplay = true;
      save.save(false);
      ui.show('menu');
      ui.actions.play();
    });
  }
  {
    // hidden debug panel (only for the developer): tap the version line 7 times
    let taps = 0, tapTimer = 0;
    const openDebug = () => {
      document.querySelector('#debug-panel')?.remove();
      const dbg = save.data.debug ?? (save.data.debug = {});
      const f = save.data.flags;
      const sel = (key: string, label: string, opts: [string, string][], val: string) =>
        `<label>${label}<select data-k="${key}">${opts.map(([v, n]) => `<option value="${v}"${v === val ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`;
      const p = ui.el(`<div id="debug-panel"><div class="dbg-box">
        <h3>🛠️ Debug</h3>
        ${sel('police', 'שוטרים מהר', [['off', 'כבוי'], ['on', `x${cfg.game.police.debugSpeedup}`]], f.debugPoliceFast ? 'on' : 'off')}
        ${sel('holiday', 'חג', [['auto', 'אוטומטי'], ['none', 'בלי חג'], ...HOLIDAY_IDS.map((h) => [h, `${cfg.holidays.holidays[h].emoji} ${L(cfg.holidays.holidays[h].name)}`] as [string, string])], dbg.holiday ?? 'auto')}
        ${sel('time', 'שעה ביום', [['auto', 'אוטומטי'], ['morning', 'בוקר'], ['afternoon', 'צהריים'], ['sunset', 'שקיעה'], ['night', 'לילה']], dbg.time ?? 'auto')}
        ${sel('weekend', 'מצב סופ"ש', [['auto', 'אוטומטי'], ...cfg.weekend.modes.map((m) => [m.id, `${m.icon} ${L(m.name)}`] as [string, string])], dbg.weekend ?? 'auto')}
        ${sel('rain', 'גשם', [['auto', 'אוטומטי'], ['on', 'יורד'], ['off', 'בלי']], dbg.rain ?? 'auto')}
        <button class="btn small" id="dbg-claim">איפוס פרס החג</button>
        <button class="btn" id="dbg-close">סגור</button>
      </div></div>`);
      p.querySelectorAll('select').forEach((el) => el.addEventListener('change', () => {
        const k = (el as HTMLSelectElement).dataset.k!, v = (el as HTMLSelectElement).value;
        if (k === 'police') {
          f.debugPoliceFast = v === 'on';
          game.policeSpeedup = f.debugPoliceFast ? cfg.game.police.debugSpeedup : 1;
        } else if (v === 'auto') delete (dbg as Record<string, string>)[k];
        else (dbg as Record<string, string>)[k] = v;
        save.save(false);
        applyMods();
        game.applySky();
        refreshHoliday();
        weekendUI.refreshPill();
      }));
      p.querySelector('#dbg-claim')!.addEventListener('click', () => { save.data.holidayRewards = []; save.save(false); refreshHoliday(); ui.toast('✓'); });
      p.querySelector('#dbg-close')!.addEventListener('click', () => p.remove());
      document.body.appendChild(p);
    };
    document.querySelector('#st-version')!.addEventListener('click', () => {
      clearTimeout(tapTimer);
      tapTimer = window.setTimeout(() => { taps = 0; }, 1500);
      if (++taps < 7) return;
      taps = 0;
      openDebug();
    });
    (window as unknown as { openDebug: () => void }).openDebug = openDebug;
    game.policeSpeedup = save.data.flags.debugPoliceFast ? cfg.game.police.debugSpeedup : 1;
  }
  const account = new AccountUI(ui, cloud, cloudCfg, audio, () => updUI.openSettings());
  // the music player (menu → 🎵 and the pause screen)
  const musicUI = new MusicUI(ui, audio, save);
  if (musicUI.available) {
    // a big green button next to the shop, easy to see
    const row = document.querySelector('#menu .menu-row')!;
    const mb = ui.el(`<button class="btn music-btn" id="m-music" aria-label="${t('mu_title')}">🎵 ${t('mu_title')}</button>`);
    row.appendChild(mb);
    mb.addEventListener('click', () => musicUI.open());
    const pp = document.querySelector('#pause .panel')!;
    const pb = ui.el(`<button class="btn gray" id="p-music">🎵 ${t('mu_title')}</button>`);
    pp.insertBefore(pb, pp.querySelector('#p-quit'));
    pb.addEventListener('click', () => musicUI.open());
  }
  // friends & groups (menu → 👥)
  const friends = new Friends(cfg.leaderboard.friends, cloud, save, cal, lb);
  // invites: a new player who joined from an invite, and his inviter, both get a reward
  const invites = new Invites(cfg.leaderboard.invites, cloud, save, cal);
  friends.afterAdd = (fid) => invites.maybeRecord(fid);
  let invCheckedAt = 0;
  const collectInvites = () => {
    if (!invites.enabled || !friends.canUse() || Date.now() - invCheckedAt < 5 * 60e3) return;
    invCheckedAt = Date.now();
    invites.collect().then(({ rewards, names }) => {
      rewards.forEach((x, i) => progress.grant(x, `🎁 ${t('inviteRewardInviter').replace('{name}', names[i] || '?')}`));
      if (rewards.length) { save.save(); meta.showPending(() => {}); }
    }).catch(() => {});
  };
  menuHooks.push(collectInvites);
  // ---- profile (menu → 👤): card, statistics, מחזור
  const earnedBadges = () => {
    const out: string[] = [];
    for (const [id, n] of Object.entries(save.data.awardsClaimed)) if (n > 0) out.push(`aw:${id}:${n}`);
    for (const c of cosmetics.d.catDone) out.push(`col:${c}`);
    return out;
  };
  const applyAura = () => game.setAura(prestige.tier()?.color ?? null);
  applyAura();
  const profileUI = new ProfileUI(ui, cfg, save, cosmetics, prestige, audio, {
    name: () => lb.name(cloud.info().uid) || save.data.nickname || '?',
    earnedBadges,
    changed: () => { friends.publish().catch(() => {}); },
    prestiged: () => { applyAura(); ui.refreshMenu(); },
    previewDance: (id) => { const dn = cosmetics.dance(id); game.dance(dn.move, dn.clip); },
    back: () => ui.show('menu'),
  });
  // tapping a name on a leaderboard: that player's card (mine: my profile)
  const openPlayer = async (uid: string, base: { name: string; runner: string; pl?: number; best?: number }) => {
    if (uid === cloud.info().uid) { profileUI.open(); return; }
    audio.play('button');
    profileUI.showPlayer({ ...base });
    if (!friends.canUse()) return;
    const p = await friends.profile(uid).catch(() => null);
    if (p) profileUI.updatePlayer({ ...base, ...(p as object), name: String(p.name ?? base.name), best: Math.max(Number(p.best ?? 0), base.best ?? 0) });
  };
  meta.onPlayer = openPlayer;
  friends.cardExtra = () => {
    const c = profileUI.myCard();
    return { pl: c.pl ?? 0, frame: c.frame ?? 'f_none', bg: c.bg ?? 'bg_default', badges: c.badges ?? [], dance: c.dance ?? 'd_victory' };
  };
  // ---- level editor (menu → 🛠️): players' levels
  const levels = new Levels(cloud, save);
  const levelsUI = new LevelsUI(ui, cfg, levels, audio);
  levelsUI.myName = () => lb.name(cloud.info().uid) || save.data.nickname || '?';
  levelsUI.canPublish = () => friends.canUse();
  levelsUI.signIn = () => account.open('friends');
  levelsUI.link = (code) => `${cfg.leaderboard.friends.inviteLink ?? ''}?l=${code}`;
  levelsUI.onPlay = (run) => {
    const l = run.data;
    // the same seed for the same layout (scenery), no random obstacles: everything comes from the layout
    const seed = parseInt(levelHash(l), 36) >>> 0;
    playGoal({ mode: 'story', length: l.len, timeLimit: l.time || undefined, layout: l }, l.map, seed, { kind: 'custom', run });
  };
  levelsUI.onExit = () => { game.goal = null; goalRun = null; game.toMenu(); audio.playMusic('menu'); };
  customEnded = (run, r) => {
    const met = story.check({ stars: run.data.stars } as StoryLevel, r);
    if (r.finished && run.test) levels.markTested(run.data);
    const show = (best: boolean) => setTimeout(() => levelsUI.showResult(run, r.finished, r.reason, met, r.time, best), r.finished ? 900 : 200);
    if (r.finished && !run.test && run.code && friends.canUse()) {
      levels.finished(run.code, r.time * 1000, levelsUI.myName()).then(show, () => show(false));
    } else show(false);
  };
  {
    const side = document.querySelector('#menu .menu-side.side-b')!;
    const b = ui.el(`<button class="btn small gray side-btn" id="mx-levels">🛠️</button>`);
    side.appendChild(b);
    b.addEventListener('click', () => { audio.play('button'); levelsUI.open(); });
  }

  // ---- collection book (menu → 📚)
  const collectionUI = new CollectionUI(ui, cfg, save, cosmetics, eco, progress, audio, (k, id) => season.isExclusive(k, id), () => ui.show('menu'));
  {
    const side = document.querySelector('#menu .menu-side:not(.side-b)')!;
    const b = ui.el(`<button class="btn small gray side-btn" id="mx-collection">📚<span class="badge" id="mx-col-badge" hidden>!</span></button>`);
    side.appendChild(b);
    b.addEventListener('click', () => { audio.play('button'); collectionUI.open(); });
    const paint = () => { (b.querySelector('#mx-col-badge') as HTMLElement).hidden = collectionUI.claimable() === 0; };
    paint();
    window.addEventListener('menu-refresh', paint);
  }
  {
    const side = document.querySelector('#menu .menu-side.side-b')!;
    const b = ui.el(`<button class="btn small gray side-btn" id="mx-profile">👤</button>`);
    side.insertBefore(b, side.firstChild);
    b.addEventListener('click', () => { audio.play('button'); profileUI.open(); });
  }

  const friendsUI = new FriendsUI(ui, friends, audio, () => account.open('friends'), () => updates.status.latest?.apkUrl ?? '', invites);
  friendsUI.onPlayer = openPlayer;
  // activity feed + reactions; reactions to my records: a toast when I open the game
  const activity = new Activity(cloud);
  friendsUI.activity = activity;
  push.onOpen = (screen) => { if (screen === 'friends') { friendsUI.open(); friendsUI.refresh(); } };
  friendsUI.myName = () => lb.name(cloud.info().uid) || save.data.nickname || '?';
  let reactCheckedAt = 0;
  menuHooks.push(() => {
    if (!friends.canUse() || Date.now() - reactCheckedAt < 2 * 60e3) return;
    reactCheckedAt = Date.now();
    push.setUser(cloud.info().uid ?? '').catch(() => {});
    activity.unseen().then((list) => list.slice(0, 3).forEach((x, i) =>
      setTimeout(() => ui.toast(`${x.e} ${t('reactedToast').replace('{name}', x.name).replace('{e}', x.e)}`), i * 2600))).catch(() => {});
  });
  friendsUI.badge = (pl) => prestigeBadge(cfg, pl);
  if (friends.enabled) {
    const side = document.querySelector('#menu .side-b')!;
    const b = ui.el(`<button class="btn small gray side-btn" id="mx-friends">👥</button>`);
    side.insertBefore(b, side.querySelector('#mx-login'));
    b.addEventListener('click', () => friendsUI.open());
    account.friendCode = () => friends.myCode();
    // the leaderboard's Friends tab
    meta.friendsSource = {
      board: () => friends.friendsBoard(),
      canUse: () => friends.canUse(),
      signIn: () => account.open('friends'),
      manage: () => friendsUI.open(),
      me: () => ({ uid: '', name: t('you'), best: save.data.highScore, week: lb.myWeekScore(), runner: save.data.selectedRunner, me: true }),
    };
  }

  // ---- friend ghosts: the menu pill picks whose ghost runs with me (automatic / a friend / off)
  const ghosts = new Ghosts(cloud, friends, save, cal, lb);
  let ghostRunId = 0;
  const ghostPill = ui.el(`<button class="pill map-pill" id="m-ghost">👻 ${t('ghost')}: <span id="m-ghost-v"></span> <span class="muted">▾</span></button>`);
  document.querySelector('#m-mapbtn')!.after(ghostPill);
  const paintGhostPill = async () => {
    ghostPill.hidden = !friends.enabled || !friends.canUse();
    if (ghostPill.hidden) return;
    const p = ghosts.pick;
    let name = p === 'off' ? t('ghostOff') : t('ghostAuto');
    if (p && p !== 'off') name = (await ghosts.friendRows().catch(() => [])).find((r) => r.uid === p)?.name ?? t('ghostAuto');
    ghostPill.querySelector('#m-ghost-v')!.textContent = name;
  };
  const showGhostList = (rows: { uid: string; name: string; best: number }[], loading: boolean) => {
    const list = [
      { id: '', icon: '✨', name: t('ghostAuto'), desc: t('ghostAutoDesc') },
      ...rows.map((r) => ({ id: r.uid, icon: '👻', name: r.name, desc: `⭐ ${Math.floor(r.best).toLocaleString()}` })),
      { id: 'off', icon: '🚫', name: t('ghostOff'), desc: '' },
    ];
    if (!rows.length) list.splice(1, 0, loading ? { id: '_wait', icon: '⏳', name: t('loading'), desc: '' } : { id: '_none', icon: '👥', name: t('noFriendsYet'), desc: '' });
    ui.showMaps(list, ghosts.pick, (id) => {
      if (id === '_wait') return;
      if (id === '_none') { friendsUI.open(); return; }
      ghosts.setPick(id); ui.show('menu'); paintGhostPill();
    }, `👻 ${t('ghostChoose')}`);
  };
  ghostPill.addEventListener('click', () => {
    audio.play('button');
    // open right away with what we have, then refresh the friends list (the network may be slow)
    const cached = ghosts.cachedRows();
    showGhostList(cached, true);
    ghosts.friendRows(true).then((rows) => {
      if (ui.current === 'maps' && document.querySelector('#maps h2')?.textContent?.includes('👻')) showGhostList(rows, false);
    }).catch(() => {
      if (ui.current === 'maps' && document.querySelector('#maps h2')?.textContent?.includes('👻')) showGhostList(cached, false);
    });
  });
  menuHooks.push(() => { paintGhostPill(); });

  // the two side columns: start under the title and its banners, end above the bottom buttons
  // (the buttons get smaller on short screens so nothing overlaps)
  const layoutSides = () => {
    const menu = document.querySelector('#menu') as HTMLElement | null;
    if (!menu || ui.current !== 'menu') return;
    const title = menu.querySelector('.menu-title')!.getBoundingClientRect();
    const bottom = menu.querySelector('.menu-bottom')!.getBoundingClientRect();
    const top = title.bottom + 10;
    const avail = bottom.top - 10 - top;
    menu.querySelectorAll<HTMLElement>('.menu-side').forEach((side) => {
      const n = [...side.children].filter((c) => !(c as HTMLElement).hidden).length || 1;
      const gap = 8;
      const size = Math.max(36, Math.min(54, Math.floor((avail - gap * (n - 1)) / n)));
      side.style.top = `${top}px`;
      side.style.setProperty('--sb', `${size}px`);
    });
  };
  menuHooks.push(() => requestAnimationFrame(layoutSides));
  window.addEventListener('resize', () => requestAnimationFrame(layoutSides));

  // ---- invite links: add the friend / join the group (signing in first if needed)
  const PENDING_KEY = 'nvln_pending_link';
  async function runLink(f: string, g: string) {
    try {
      if (f) { const name = await friends.addFriend(f); ui.toast(`✅ ${t('friendAdded')}${name ? `: ${name}` : ''}`); }
      if (g) { const gi = await friends.joinGroup(g); ui.toast(`✅ ${t('joinedGroup')}: ${gi.name}`); }
    } catch (e) {
      const code = e instanceof CloudError ? e.code : 'unknown';
      if (code !== 'own-code') ui.toast(`⚠️ ${t('err_' + code)}`);
    }
    if (ui.current === 'friends') friendsUI.refresh(); else friendsUI.open();
  }
  function runPendingLink() {
    let p: { f?: string; g?: string } | null = null;
    try { p = JSON.parse(localStorage.getItem(PENDING_KEY) || 'null'); localStorage.removeItem(PENDING_KEY); } catch { /* ignore */ }
    if (p && (p.f || p.g)) runLink(p.f ?? '', p.g ?? '');
  }
  function handleLink(url: string) {
    let q: URLSearchParams;
    try { q = new URL(url.replace(/^nvln:\/\//, 'https://nvln/')).searchParams; } catch { return; }
    const f = Friends.clean(q.get('f') ?? ''), g = Friends.clean(q.get('g') ?? ''), c = (q.get('c') ?? '').replace(/[^A-Za-z0-9_-]/g, '').slice(0, 40);
    if (c) { linkHandlers.challenge?.(c); return; }
    const lv = (q.get('l') ?? '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (lv) { linkHandlers.level?.(lv); return; }
    if (!f && !g) return;
    if (!friends.enabled) return;
    if (!friends.canUse()) {
      // sign in first; the link runs when the friends screen opens after signing in
      try { localStorage.setItem(PENDING_KEY, JSON.stringify({ f, g })); } catch { /* ignore */ }
      ui.toast(t('signInToAddFriend'));
      account.open('friends');
      return;
    }
    runLink(f, g);
  }
  const linkHandlers: { challenge?: (id: string) => void; level?: (code: string) => void } = {};

  // ---- season pass (menu → 🎓)
  const seasonUI = new SeasonUI(ui, cfg, season, audio);
  if (cfg.season.enabled) {
    const side = document.querySelector('#menu .menu-side')!;
    const b = ui.el(`<button class="btn small gray side-btn" id="mx-season">🎓</button>`);
    side.insertBefore(b, side.firstChild);
    b.addEventListener('click', () => seasonUI.open());
  }

  // ---- story mode (menu → 📖)
  const story = new Story(cfg.story, save);
  const storyUI = new StoryUI(ui, cfg, story, audio);
  goalBar = new GoalBar(ui);
  {
    const side = document.querySelector('#menu .menu-side')!;
    const b = ui.el(`<button class="btn small gray side-btn" id="mx-story">📖</button>`);
    side.insertBefore(b, side.firstChild);
    b.addEventListener('click', () => storyUI.open());
  }
  storyUI.onPlay = (l) => {
    const ch = cfg.story.chapters.find((c) => c.id === l.chapter);
    playGoal(story.goal(l), ch?.map ?? cfg.maps[0].id, l.seed, { kind: 'story', level: l });
  };
  storyUI.onExit = () => { game.goal = null; goalRun = null; game.toMenu(); audio.playMusic('menu'); };

  // ---- time trials (menu → ⏱️)
  const trials = new Trials(cfg.trials, cloud, save, cal, friends, (uid) => lb.name(uid));
  const trialsUI = new TrialsUI(ui, cfg, trials);
  if (trials.enabled) {
    const side = document.querySelector('#menu .side-b')!;
    const b = ui.el(`<button class="btn small gray side-btn" id="mx-trials">⏱️</button>`);
    side.appendChild(b);
    b.addEventListener('click', () => trialsUI.open());
  }
  trialsUI.onPlay = (dist) => playGoal(trials.goal(dist), trials.map(dist), trials.seed(dist), { kind: 'trial', dist, day: cal.dateKey() });
  trialsUI.onExit = () => { game.goal = null; goalRun = null; game.toMenu(); audio.playMusic('menu'); };
  onTrialStart = (run) => {
    // my own best run today on this track runs next to me
    const data = trials.ghost(run.dist);
    const me = cfg.characters.runners.find((r) => r.id === save.data.selectedRunner) ?? cfg.characters.runners[0];
    game.setGhost(data ? { name: t('trialsGhostMe'), runner: me, data } : null);
  };
  onTrialEnd = (run, r) => {
    if (!r.finished) { trialsUI.open(); return; }
    const ms = Math.round(r.time * 1000);
    const rec = trials.record(run.dist, ms, game.recorder.encode(), save.data.selectedRunner);
    const texts = rec.reward.map((x) => `${prizeIcon(x.type)} ${rewardText(x)}`);
    for (const x of rec.reward) progress.grant(x, `⏱️ ${t('trialsNewBest')}`);
    save.save();
    setTimeout(() => meta.showPending(() => trialsUI.showResult(run.dist, ms, r.penalty, r.crashes, rec.newToday, rec.newBest, texts)), 900);
  };
  /** yesterday's time-trial ranks → top rewards (once a day, when the menu shows and the cloud is ready) */
  let trialsChecked = false;
  menuHooks.push(() => {
    if (trialsChecked || !trials.enabled) return;
    trialsChecked = true;
    trials.checkYesterday().then((list) => {
      for (const x of list) for (const rw of x.rewards) progress.grant(rw, `⏱️ ${t('trialsTopReward').replace('{n}', String(x.rank)).replace('{d}', `${x.dist}m`)}`);
      if (list.length && ui.current === 'menu') meta.showPending(() => ui.show('menu'));
    }).catch(() => { trialsChecked = false; });
  });

  // ---- double or nothing (game over → 🎲)
  doubleUI = new DoubleUI(ui, cfg.economy.doubleOrNothing, save, audio, () => ui.refreshMenu());

  // ---- WhatsApp challenges (game over → ⚔️ אתגר חבר, menu → ⚔️)
  const duels = new Duels(cfg.leaderboard.duels, cloud, save, cal, lb);
  const duelsUI = new DuelsUI(ui, cfg, duels, audio, {
    canUse: () => friends.canUse(),
    signIn: () => account.open('friends'),
    play: (d) => { activeDuel = d; ui.actions.play(); },
    reward: (rewards, title, done) => { for (const r of rewards) progress.grant(r, title); save.save(); meta.showPending(done); },
    lastRun: () => lastRun,
  });
  const shareScore = new ShareScore(ui, audio, {
    snapshot: () => game.snapshot(),
    result: () => lastRun ? {
      score: lastRun.score, best: save.data.highScore, isNew: lastRun.score >= save.data.highScore && lastRun.score > 0,
      runner: L(cfg.characters.runners.find((x) => x.id === lastRun!.runner)?.name ?? { he: '', en: '' }),
    } : null,
    downloadUrl: () => updates.status.latest?.apkUrl ?? '',
  });
  linkHandlers.challenge = (id) => { if (duels.enabled) duelsUI.openCode(Duels.clean(id)); };
  linkHandlers.level = (code) => levelsUI.openCode(code);
  if (duels.enabled) {
    const side = document.querySelector('#menu .side-b')!;
    const b = ui.el(`<button class="btn small gray side-btn" id="mx-duels">⚔️</button>`);
    side.insertBefore(b, side.querySelector('#mx-login'));
    b.addEventListener('click', () => { audio.play('button'); duelsUI.open(); });
  }

  const rabbis = await loadNames(cfg.game.obstacles.shtenderNamesFile);
  game.setNames(new NamePicker(rabbis, cfg.game.obstacles.shtenderDefaultName));
  const map = cfg.maps.find((m) => m.id === save.data.selectedMap) ?? cfg.maps[0];
  await game.setup(map, save.data.selectedRunner);
  shop = new ShopUI(ui, cfg, eco, save, game, audio, () => { ui.show('menu'); ui.refreshMenu(); });
  shop.cos = cosmetics;
  shop.onCos = () => { save.save(); friends.publish().catch(() => {}); };
  shop.boxOpener = meta.boxes;
  shop.deals = new Deals(cfg.deals, cfg, eco, save, cal, cloud);
  // ---- daily reminder notifications (local, scheduled on the phone)
  const reminders = new Reminders(cfg.reminders, save, cal);
  updUI.onReminders = (on) => { reminders.setOn(on).catch(() => {}); };
  reminders.init().catch((e) => console.warn('reminders', e));
  CapApp.addListener('resume', () => { reminders.reschedule().catch(() => {}); });
  // wheel of fortune (menu → 🎡)
  const wheel = new Wheel(cfg, save, eco, progress);
  wheelUI = new WheelUI(ui, cfg, wheel, audio, meta.boxes, () => { ui.show('menu'); ui.refreshMenu(); meta.refreshMenu(); });
  if (wheel.enabled) {
    const row = document.querySelector('#menu .menu-row')!;
    const b = ui.el(`<button class="btn wheel-btn" id="m-wheel">🎡 ${t('wheel')}</button>`);
    row.insertBefore(b, row.firstChild);
    b.addEventListener('click', () => { audio.play('button'); wheelUI!.open(); });
  }
  ui.show('menu');
  ui.refreshMenu(L(map.name));
  audio.playMusic('menu');
  applyMods();
  checkBlock();
  setInterval(checkBlock, 20000);

  // The game booted fine: confirm this (live-updated) bundle so it isn't rolled back.
  await updates.markAppReady();
  push.init();
  // rewards / items / high-score resets sent from the admin app
  const inbox = new AdminInbox(cloud, save, (g) => {
    const d = save.data;
    const title = `🎁 ${g.note || t('adminGift')}`;
    if (g.type === 'resetHigh') {
      d.highScore = 0; d.weekBest.score = 0; d.weekBest.sent = true;
      if (d.ghost) { d.ghost.best = 0; d.ghost.dayScore = 0; }
      friends.publish(true).catch(() => {});
      ui.toast(`ℹ️ ${t('adminReset')}`);
    } else if (g.type === 'runner' && g.id) { if (!d.ownedRunners.includes(g.id)) d.ownedRunners.push(g.id); ui.banner(title, L(cfg.characters.runners.find((x) => x.id === g.id)?.name)); }
    else if (g.type === 'board' && g.id) { if (!d.ownedBoards.includes(g.id)) d.ownedBoards.push(g.id); ui.banner(title, L(cfg.boards.boards.find((x) => x.id === g.id)?.name)); }
    else if (g.type === 'police' && g.id) { if (!d.ownedPolice.includes(g.id)) d.ownedPolice.push(g.id); ui.banner(title, L(cfg.characters.police?.find((x) => x.id === g.id)?.name)); }
    else if (g.amount && g.amount > 0) progress.grant({ type: g.type as 'currency', amount: Math.min(g.amount, 1000000) }, title);
    if (ui.current === 'menu' && game.state === 'menu') meta.showPending(() => ui.show('menu'));
  });
  cloud.init().then(() => { lb.flush(); inbox.sync(); crashes.flush(); });
  cloud.onChange = ((prev) => () => { prev(); if (cloud.sync === 'synced') { inbox.sync(); pollsUI.refresh(true).catch(() => {}); } })(cloud.onChange);
  updates.check().then((st) => {
    if (st.available && st.latest?.required) updUI.open('menu');
  });
  consumeLaunchScreen().then((screen) => { if (screen === 'updates') updUI.open('menu'); });

  const input = new Input(document.body, cfg.game.input.swipeMinDistance, cfg.game.input.doubleTapMs);
  input.setSensitivity(cfg.game.input.swipeMinDistance, save.data.settings.swipeSens ?? 5);
  input.on((a) => game.handleInput(a));
  {
    // Settings: left-handed mode, swipe sensitivity, vibration
    const st = save.data.settings;
    const panel = document.querySelector('#settings .panel')!;
    const rows = ui.el(`<div class="st-more">
        <div class="toggle-row"><span>${t('st_leftHanded')}</span><button class="btn small" id="st-left"></button></div>
        <div class="toggle-row"><span>${t('st_vibration')}</span><button class="btn small" id="st-vib"></button></div>
        <div class="toggle-row st-sens"><span>${t('st_swipeSens')}</span><span class="sens"><input type="range" min="1" max="10" step="1" id="st-sens"><b id="st-sens-v"></b></span></div>
      </div>`);
    panel.insertBefore(rows, panel.querySelector('#st-notif')!.closest('.toggle-row'));
    const left = rows.querySelector('#st-left') as HTMLButtonElement;
    const vib = rows.querySelector('#st-vib') as HTMLButtonElement;
    const sens = rows.querySelector('#st-sens') as HTMLInputElement;
    const paint = () => {
      left.textContent = st.leftHanded ? t('on') : t('off'); left.classList.toggle('gray', !st.leftHanded);
      const v = st.vibration !== false;
      vib.textContent = v ? t('on') : t('off'); vib.classList.toggle('gray', !v);
      sens.value = String(st.swipeSens ?? 5);
      (rows.querySelector('#st-sens-v') as HTMLElement).textContent = sens.value;
    };
    left.addEventListener('click', () => { st.leftHanded = !st.leftHanded; document.body.classList.toggle('left-handed', st.leftHanded); save.save(false); paint(); });
    vib.addEventListener('click', () => { st.vibration = st.vibration === false; buzz.on = st.vibration; if (st.vibration) buzz.play('powerup'); save.save(false); paint(); });
    // the slider must not be taken as a swipe
    for (const ev of ['pointerdown', 'pointermove', 'pointerup']) sens.addEventListener(ev, (e) => e.stopPropagation());
    sens.addEventListener('input', () => {
      st.swipeSens = Number(sens.value);
      input.setSensitivity(cfg.game.input.swipeMinDistance, st.swipeSens);
      save.save(false); paint();
    });
    paint();
  }

  const pauseIfRunning = () => {
    if (game.state === 'running' || (game.state === 'paused' && ui.counting)) { ui.cancelCountdown(); game.pause(); ui.show('pause'); }
  };
  document.addEventListener('visibilitychange', () => { if (document.hidden) { pauseIfRunning(); widget.push(); } });
  CapApp.addListener('pause', pauseIfRunning).catch(() => {});
  // invite / challenge links (the join web page opens nvln://join?f=CODE / ?g=CODE / ?c=ID)
  CapApp.addListener('appUrlOpen', (e) => handleLink(e.url)).catch(() => {});
  CapApp.getLaunchUrl().then((r) => { if (r?.url) handleLink(r.url); }).catch(() => {});
  (window as any).__openLink = handleLink; // dev: test links in the browser
  CapApp.addListener('resume', () => {
    updUI.onResume();
    if (game.state !== 'running') { updates.check(); cloud.init(true); checkBlock(); inbox.sync(); }
  }).catch(() => {});
  CapApp.addListener('backButton', () => {
    const screen = ui.current;
    if (screen === 'shabbat') CapApp.exitApp();
    else if (profileUI.closePlayer()) { /* handled */ }
    else if (pollsUI.close()) { /* handled */ }
    else if (yearUI.close()) { /* handled */ }
    else if (levelsUI.back()) { /* handled */ }
    else if (musicUI.back()) { /* handled */ }
    else if (wheelUI?.back()) { /* handled */ }
    else if (meta.back()) { /* handled */ }
    else if (friendsUI.back()) { /* handled */ }
    else if (duelsUI.back()) { /* handled */ }
    else if (seasonUI.back()) { /* handled */ }
    else if (storyUI.back()) { /* handled */ }
    else if (trialsUI.back()) { /* handled */ }
    else if (weekendUI.back()) { /* handled */ }
    else if (screen === 'duelResult') (document.querySelector('#dr-ok') as HTMLElement).click();
    else if (game.state === 'running' || ui.counting) pauseIfRunning();
    else if (game.state === 'paused') resumeWithCountdown();
    else if (screen === 'shop') { shop['close'](); }
    else if (screen === 'maps' || screen === 'profile' || screen === 'collection') ui.show('menu');
    else if (account.back()) { /* handled */ }
    else if (screen === 'revive') ui.actions.skipRevive();
    else if (screen === 'updates' || screen === 'settings' || screen === 'notif') {
      if (!(updates.status.available && updates.status.latest?.required)) ui.show(screen === 'notif' ? 'over' : 'menu');
    }
    else if (game.state === 'over') toMenu();
    else CapApp.exitApp();
  }).catch(() => {});

  if (import.meta.env.DEV) Object.assign(window as any, { game, cloud, save, cal, progress, lb, meta, checkBlock, wheelUI, eco, duels, duelsUI, season, seasonUI, story, storyUI, trials, trialsUI, inbox, shop, ui, doubleUI, year, yearUI, widget });
  // missions are checked twice a second during a run (toast as soon as one is done)
  let missionTimer = 0;
  const loop = () => {
    game.frame();
    const now = performance.now();
    if (game.state === 'running' && now - missionTimer > 500) { missionTimer = now; progress.checkMissions(game.liveRun()); }
    requestAnimationFrame(loop);
  };
  loop();
}

boot().catch((e) => {
  console.error(e);
  document.body.innerHTML = `<pre style="color:#fff;padding:16px;white-space:pre-wrap">${t('loadError')}:\n${e}</pre>`;
});
