// Friends and groups (Firestore). Needs a real account (Google / email), not a guest.
//   profiles/{uid}                 public card: name, friend code, best score, this week's best
//   profiles/{uid}/friends/{fid}   friend list (adding a friend writes both sides)
//   codes/{code}                   friend code -> uid
//   groups/{code}                  a group (its id is its join code): name, owner
//   groups/{code}/members/{uid}    members
// The weekly score resets with the leaderboard week (Sunday 00:00 Israel time).
import { FriendsConfig, L } from './config';
import { Calendar } from './Calendar';
import { Cloud, CloudError } from './Cloud';
import { SaveManager } from './Save';
import { Leaderboard } from './Leaderboard';

export interface FriendRow { uid: string; name: string; best: number; week: number; runner: string; me: boolean; pl?: number; recs?: { s: number; at: number }[] }
export interface GroupInfo { code: string; name: string; owner: boolean }

const ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O, 1/I

export class Friends {
  /** last published numbers (to skip needless writes) */
  private published = '';
  /** more public card fields (מחזור level, frame, background, badges, dance) */
  /** after adding a friend (invites: a new player who joined from an invite) */
  afterAdd?: (fid: string) => Promise<void>;
  cardExtra?: () => { pl: number; frame: string; bg: string; badges: string[]; dance: string };

  constructor(private cfg: FriendsConfig, private cloud: Cloud, private save: SaveManager, private cal: Calendar,
    private lb: Leaderboard) {}

  get enabled() { return this.cfg.enabled; }

  /** Friends need a real (non-guest) account. */
  canUse() {
    const i = this.cloud.info();
    return i.signedIn && (!i.guest || !this.cfg.requireAccount);
  }

  private get social() {
    const d = this.save.data;
    if (!d.social) d.social = { code: '', groups: [] };
    return d.social;
  }

  /** a new code: friend codes are digits only (easy to type on a Hebrew keyboard), group codes letters + digits */
  private newCode(digits = false) {
    const abc = digits ? '0123456789' : ALPHABET;
    let s = '';
    const a = new Uint32Array(this.cfg.codeLength);
    crypto.getRandomValues(a);
    for (const v of a) s += abc[v % abc.length];
    if (digits && s[0] === '0') s = String(1 + (a[0] % 9)) + s.slice(1);
    return s;
  }

  static clean(code: string) { return code.toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 12); }

  /** My friend code (made once, and my public profile with it). */
  async myCode(): Promise<string> {
    const { fs, db, uid } = await this.cloud.firestore();
    let code = this.social.code;
    if (!code) {
      for (let tries = 0; tries < 5 && !code; tries++) {
        const c = this.newCode(true);
        const ref = fs.doc(db, 'codes', c);
        const ok = await fs.runTransaction(db, async (tx) => {
          if ((await tx.get(ref)).exists()) return false;
          tx.set(ref, { uid });
          return true;
        });
        if (ok) code = c;
      }
      if (!code) throw new CloudError('unknown');
    }
    this.social.code = code;
    this.save.save(false);
    this.published = '';
    await this.publish(true);
    return code;
  }

  /** Update my public card (after a run, or when opening the screen). */
  async publish(force = false) {
    if (!this.canUse() || (!force && !this.social.code)) return;
    const { fs, db, uid } = await this.cloud.firestore();
    const d = this.save.data;
    const week = this.cal.weekId();
    const weekScore = this.lb.myWeekScore();
    const extra = this.cardExtra?.() ?? {};
    // the activity feed: my last broken records (score + when)
    const soc = this.social;
    const best = Math.floor(d.highScore);
    if (!soc.recs) soc.recs = [];
    const lastRec = soc.recs[soc.recs.length - 1];
    if (best > 0 && (!lastRec || best > lastRec.s)) { soc.recs = [...soc.recs, { s: best, at: Date.now() }].slice(-5); this.save.save(false); }
    const card = {
      name: this.lb.name(uid) || '?', best, week, weekScore: Math.floor(weekScore),
      runner: d.selectedRunner.slice(0, 32), ...extra, recs: soc.recs,
    };
    const key = JSON.stringify(card);
    if (!force && key === this.published) return;
    await fs.setDoc(fs.doc(db, 'profiles', uid), { ...card, updatedAt: fs.serverTimestamp() });
    this.published = key;
  }

  // ---------------------------------------------------------------- friends
  async addFriend(rawCode: string): Promise<string> {
    const code = Friends.clean(rawCode);
    if (code.length < 4) throw new CloudError('code-not-found');
    const { fs, db, uid } = await this.cloud.firestore();
    const c = await fs.getDoc(fs.doc(db, 'codes', code));
    if (!c.exists()) throw new CloudError('code-not-found');
    const fid = String(c.data().uid);
    if (fid === uid) throw new CloudError('own-code');
    const mine = await fs.getCountFromServer(fs.collection(db, 'profiles', uid, 'friends'));
    if (mine.data().count >= this.cfg.maxFriends) throw new CloudError('too-many-friends');
    const batch = fs.writeBatch(db);
    batch.set(fs.doc(db, 'profiles', uid, 'friends', fid), { since: fs.serverTimestamp() });
    batch.set(fs.doc(db, 'profiles', fid, 'friends', uid), { since: fs.serverTimestamp() });
    await batch.commit();
    await this.afterAdd?.(fid).catch(() => {});
    const p = await fs.getDoc(fs.doc(db, 'profiles', fid));
    return p.exists() ? String(p.data().name ?? '') : '';
  }

  async removeFriend(fid: string) {
    const { fs, db, uid } = await this.cloud.firestore();
    const batch = fs.writeBatch(db);
    batch.delete(fs.doc(db, 'profiles', uid, 'friends', fid));
    batch.delete(fs.doc(db, 'profiles', fid, 'friends', uid));
    await batch.commit();
  }

  /** Me and my friends, with best and weekly scores. */
  async friendsBoard(): Promise<FriendRow[]> {
    const { fs, db, uid } = await this.cloud.firestore();
    const snap = await fs.getDocs(fs.query(fs.collection(db, 'profiles', uid, 'friends'), fs.limit(this.cfg.maxFriends)));
    return this.rows([uid, ...snap.docs.map((d) => d.id)], uid);
  }

  /** Profiles for a list of uids (read one by one: the rules don't allow listing all profiles). */
  private async rows(uids: string[], me: string): Promise<FriendRow[]> {
    const { fs, db } = await this.cloud.firestore();
    const week = this.cal.weekId();
    const out: FriendRow[] = [];
    const docs = await Promise.all([...new Set(uids)].map((id) => fs.getDoc(fs.doc(db, 'profiles', id)).catch(() => null)));
    for (const d of docs) {
      if (!d?.exists()) continue;
      const x = d.data();
      out.push({
        uid: d.id, name: String(x.name ?? '?'), best: Number(x.best ?? 0),
        week: x.week === week ? Number(x.weekScore ?? 0) : 0, runner: String(x.runner ?? ''), me: d.id === me, pl: Number(x.pl ?? 0), recs: Array.isArray(x.recs) ? x.recs.slice(-5) : [],
      });
    }
    // I'm always on my own list, even before my card was saved
    if (!out.some((r) => r.me)) {
      out.push({ uid: me, name: this.lb.name(me), best: this.save.data.highScore, week: this.lb.myWeekScore(), runner: this.save.data.selectedRunner, me: true });
    }
    return out;
  }

  /** someone's public card (null: no card, e.g. a guest) */
  async profile(uid: string): Promise<Record<string, unknown> | null> {
    const { fs, db } = await this.cloud.firestore();
    const d = await fs.getDoc(fs.doc(db, 'profiles', uid)).catch(() => null);
    return d?.exists() ? d.data() : null;
  }

  // ---------------------------------------------------------------- groups
  groups(): string[] { return [...this.social.groups]; }

  async groupInfo(code: string): Promise<GroupInfo | null> {
    const { fs, db, uid } = await this.cloud.firestore();
    const g = await fs.getDoc(fs.doc(db, 'groups', code));
    if (!g.exists()) return null;
    return { code, name: String(g.data().name ?? ''), owner: g.data().owner === uid };
  }

  async createGroup(rawName: string): Promise<GroupInfo> {
    const name = rawName.trim().slice(0, this.cfg.groupNameMaxLength);
    if (!name) throw new CloudError('group-name');
    if (this.social.groups.length >= this.cfg.maxGroups) throw new CloudError('too-many-groups');
    const { fs, db, uid } = await this.cloud.firestore();
    for (let tries = 0; tries < 5; tries++) {
      const code = this.newCode();
      const ref = fs.doc(db, 'groups', code);
      const ok = await fs.runTransaction(db, async (tx) => {
        if ((await tx.get(ref)).exists()) return false;
        tx.set(ref, { name, owner: uid, createdAt: fs.serverTimestamp() });
        return true;
      });
      if (ok) { await this.joinGroup(code); return { code, name, owner: true }; }
    }
    throw new CloudError('unknown');
  }

  async joinGroup(rawCode: string): Promise<GroupInfo> {
    const code = Friends.clean(rawCode);
    const info = code.length >= 4 ? await this.groupInfo(code) : null;
    if (!info) throw new CloudError('group-not-found');
    if (!this.social.groups.includes(code) && this.social.groups.length >= this.cfg.maxGroups) throw new CloudError('too-many-groups');
    const { fs, db, uid } = await this.cloud.firestore();
    const members = await fs.getCountFromServer(fs.collection(db, 'groups', code, 'members'));
    if (members.data().count >= this.cfg.maxGroupMembers) throw new CloudError('group-full');
    await fs.setDoc(fs.doc(db, 'groups', code, 'members', uid), { joinedAt: fs.serverTimestamp() });
    if (!this.social.groups.includes(code)) this.social.groups.push(code);
    this.save.save();
    await this.ensureCard();
    return info;
  }

  async leaveGroup(code: string) {
    const { fs, db, uid } = await this.cloud.firestore();
    await fs.deleteDoc(fs.doc(db, 'groups', code, 'members', uid));
    this.social.groups = this.social.groups.filter((c) => c !== code);
    this.save.save();
  }

  async groupBoard(code: string): Promise<FriendRow[]> {
    const { fs, db, uid } = await this.cloud.firestore();
    const snap = await fs.getDocs(fs.query(fs.collection(db, 'groups', code, 'members'), fs.limit(this.cfg.maxGroupMembers)));
    return this.rows(snap.docs.map((d) => d.id), uid);
  }

  /** Make sure I have a public card (so friends / group members see my scores). */
  private async ensureCard() { if (!this.social.code) await this.myCode(); else await this.publish(); }

  /** Share text for inviting a friend / to a group. */
  inviteText(kind: 'friend' | 'group', code: string, groupName = '', downloadUrl = ''): string {
    const tpl = L(kind === 'friend' ? this.cfg.inviteFriendText : this.cfg.inviteGroupText);
    const link = this.cfg.inviteLink ? `${this.cfg.inviteLink}?${kind === 'friend' ? 'f' : 'g'}=${encodeURIComponent(code)}` : downloadUrl;
    return tpl.replace('{code}', code).replace('{name}', groupName) + (link ? `\n${link}` : '');
  }
}
