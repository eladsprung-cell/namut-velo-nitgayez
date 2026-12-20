// Season screen (menu → 🎓): the season's name, a countdown to its end, the tier and progress bar,
// and the track of 30 tiers with their rewards (milestones are bigger, exclusive items are marked).
import { AllConfigs, L, t } from '../core/config';
import { AudioManager } from '../core/Audio';
import { Season, SeasonReward } from '../core/Season';
import { durationShort, prizeIcon } from './MetaUI';
import { UI } from './UI';

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export class SeasonUI {
  private s: HTMLElement;
  private timer = 0;

  constructor(private ui: UI, private cfg: AllConfigs, private season: Season, private audio: AudioManager) {
    this.s = ui.add('season', `
      <div class="screen dim" id="season">
        <div class="panel tall">
          <h2 id="se-name"></h2>
          <div class="muted se-left">⏳ ${t('seasonEndsIn')} <b id="se-left"></b></div>
          <div class="se-head">
            <div class="se-tier"><small>${t('tier')}</small><b id="se-tier"></b></div>
            <div class="se-prog">
              <div class="se-bar"><i id="se-bar"></i></div>
              <div class="muted"><span id="se-tok"></span></div>
            </div>
          </div>
          <div class="scroll-list se-list" id="se-list"></div>
          <button class="btn gray" id="se-back">${t('back')}</button>
        </div>
      </div>`);
    for (const ev of ['pointerdown', 'touchstart']) this.s.addEventListener(ev, (e) => e.stopPropagation());
    this.s.querySelector('#se-back')!.addEventListener('click', () => this.close());
  }

  back(): boolean {
    if (this.ui.current !== 'season') return false;
    this.close();
    return true;
  }

  private close() { clearInterval(this.timer); this.ui.show('menu'); }

  private icon(r: SeasonReward) {
    if (r.type === 'runner') return '🧑‍🎓';
    if (r.type === 'board') return '🛹';
    if (r.type === 'superBox') return '💎';
    if (r.type === 'rabbi') return '🃏';
    if (r.type === 'cosmetic') return r.id?.startsWith('f_') ? '🖼️' : r.id?.startsWith('bg_') ? '🌄' : '💃';
    return prizeIcon(r.type);
  }

  private text(r: SeasonReward) {
    return this.season.rewardText(r, {
      runner: (id) => L(this.cfg.characters.runners.find((x) => x.id === id)?.name ?? { he: id, en: id }),
      board: (id) => L(this.cfg.boards.boards.find((x) => x.id === id)?.name ?? { he: id, en: id }),
    });
  }

  open() {
    const cur = this.season.current();
    if (!cur) { this.ui.toast(t('seasonNone')); return; }
    this.audio.play('button');
    const s = this.s;
    const tok = cur.def.token;
    s.querySelector('#se-name')!.textContent = `${tok.emoji} ${L(cur.def.name)}`;
    const tier = this.season.tier, max = this.season.cfg.tiers;
    s.querySelector('#se-tier')!.textContent = `${tier}/${max}`;
    const [have, need] = this.season.tierProgress();
    (s.querySelector('#se-bar') as HTMLElement).style.width = `${Math.min(100, (have / need) * 100)}%`;
    s.querySelector('#se-tok')!.textContent = tier >= max ? t('seasonComplete')
      : t('seasonTokens').replace('{have}', String(have)).replace('{need}', String(need)).replace('{token}', L(tok.name)).replace('{emoji}', tok.emoji);
    const list = s.querySelector('#se-list') as HTMLElement;
    list.innerHTML = '';
    const ms = this.season.cfg.milestones;
    let currentEl: HTMLElement | null = null;
    cur.def.rewards.forEach((r, i) => {
      const n = i + 1;
      const got = n <= tier;
      const exclusive = r.type === 'runner' || r.type === 'board';
      const el = this.ui.el(`<div class="se-row ${got ? 'got' : ''} ${ms.includes(n) ? 'mile' : ''} ${exclusive ? 'excl' : ''} ${n === tier + 1 ? 'next' : ''}">
        <span class="se-n">${n}</span>
        <span class="se-ic">${this.icon(r)}</span>
        <span class="se-tx">${esc(this.text(r))}${exclusive ? `<small>✨ ${t('seasonExclusive')}</small>` : ''}</span>
        <span class="se-st">${got ? '✅' : `<small>${this.season.totalFor(n)} ${tok.emoji}</small>`}</span>
      </div>`);
      if (n === tier + 1) currentEl = el;
      list.appendChild(el);
    });
    const tick = () => { s.querySelector('#se-left')!.textContent = durationShort(this.season.msLeft()); };
    tick();
    clearInterval(this.timer);
    this.timer = window.setInterval(tick, 1000);
    this.ui.show('season');
    const ce = currentEl as HTMLElement | null;
    if (ce) requestAnimationFrame(() => { list.scrollTop = Math.max(0, ce.offsetTop - list.offsetTop - 60); });
  }
}
