// Invite rewards. A NEW player (at most newPlayerMaxRuns runs) who adds a friend from an invite records
//   invites/{newUid} { by: inviterUid, at, done: false, paid: false }
// After the tutorial and minRuns more runs, the new player marks it done (and gets rewardNew).
// The inviter later finds done + unpaid invites, marks them paid and gets rewardInviter, at most
// monthlyLimit a month (more invites are still listed, but without a reward).
import { InvitesConfig, Reward } from './config';
import { Calendar } from './Calendar';
import { Cloud } from './Cloud';
import { SaveManager } from './Save';

export interface InvitedRow { uid: string; name: string; done: boolean; paid: boolean; capped: boolean; at: number }

export class Invites {
  constructor(private cfg: InvitesConfig, private cloud: Cloud, private save: SaveManager, private cal: Calendar) {}

  get enabled() { return !!this.cfg?.enabled; }
  get config() { return this.cfg; }

  private month() { return this.cal.dateKey().slice(0, 7); }

  /** Called after adding a friend (from a link or a typed code). Records the invite if I'm a new player. */
  async maybeRecord(inviterUid: string) {
    const d = this.save.data;
    if (!this.enabled || d.invite || d.totalRuns > this.cfg.newPlayerMaxRuns) return;
    const { fs, db, uid } = await this.cloud.firestore();
    if (inviterUid === uid) return;
    const ref = fs.doc(db, 'invites', uid);
    if ((await fs.getDoc(ref)).exists()) return; // invited once only
    await fs.setDoc(ref, { by: inviterUid, at: fs.serverTimestamp(), done: false, paid: false });
    d.invite = { by: inviterUid, runs0: d.totalRuns, done: false };
    this.save.save();
  }

  /** After each run: I was invited, finished the tutorial and played enough runs -> done + my reward. */
  async afterRun(): Promise<Reward[]> {
    const d = this.save.data, inv = d.invite;
    if (!this.enabled || !inv || inv.done || !d.flags.tutorialDone) return [];
    if (d.totalRuns - inv.runs0 < this.cfg.minRuns) return [];
    const { fs, db, uid } = await this.cloud.firestore();
    await fs.updateDoc(fs.doc(db, 'invites', uid), { done: true, doneAt: fs.serverTimestamp() });
    inv.done = true;
    this.save.save();
    return [this.cfg.rewardNew];
  }

  /** Runs I'm owed as the inviter (marks them paid). Over the monthly limit: listed, no reward. */
  async collect(): Promise<{ rewards: Reward[]; names: string[] }> {
    const out = { rewards: [] as Reward[], names: [] as string[] };
    if (!this.enabled || !this.cloud.info().signedIn) return out;
    const { fs, db, uid } = await this.cloud.firestore();
    const snap = await fs.getDocs(fs.query(fs.collection(db, 'invites'), fs.where('by', '==', uid), fs.where('done', '==', true), fs.where('paid', '==', false)));
    const d = this.save.data;
    const m = this.month();
    if (!d.inviteRewards || d.inviteRewards.month !== m) d.inviteRewards = { month: m, n: 0 };
    for (const doc of snap.docs) {
      const capped = d.inviteRewards.n >= this.cfg.monthlyLimit;
      await fs.updateDoc(doc.ref, { paid: true, paidAt: fs.serverTimestamp(), capped });
      if (capped) continue;
      d.inviteRewards.n++;
      out.rewards.push(this.cfg.rewardInviter);
      const p = await fs.getDoc(fs.doc(db, 'profiles', doc.id)).catch(() => null);
      out.names.push(String(p?.data()?.name ?? ''));
    }
    if (snap.size) this.save.save();
    return out;
  }

  /** "Friends you invited" */
  async list(): Promise<InvitedRow[]> {
    if (!this.enabled) return [];
    const { fs, db, uid } = await this.cloud.firestore();
    const snap = await fs.getDocs(fs.query(fs.collection(db, 'invites'), fs.where('by', '==', uid), fs.limit(100)));
    const rows = await Promise.all(snap.docs.map(async (doc) => {
      const x = doc.data();
      const p = await fs.getDoc(fs.doc(db, 'profiles', doc.id)).catch(() => null);
      return { uid: doc.id, name: String(p?.data()?.name ?? '?'), done: !!x.done, paid: !!x.paid, capped: !!x.capped, at: x.at?.toMillis?.() ?? 0 };
    }));
    return rows.sort((a, b) => b.at - a.at);
  }

  /** this month's rewarded invites / the limit */
  monthCount() { const r = this.save.data.inviteRewards; return { n: r && r.month === this.month() ? r.n : 0, max: this.cfg.monthlyLimit }; }
}
