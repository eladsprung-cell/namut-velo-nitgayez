// Friends activity feed: friends' broken records (from their public cards, profiles/{uid}.recs) with
// one emoji reaction per player per record (profiles/{owner}/reactions/{recordTime}_{reactorUid}).
// A new reaction also asks the push job to notify the record's owner (notify/{id}).
import { Cloud } from './Cloud';
import type { FriendRow } from './Friends';

export const REACTIONS = ['🔥', '😂', '😮', '👏', '😤'] as const;
export interface FeedItem { uid: string; name: string; runner: string; me: boolean; score: number; prev: number; at: number }
export interface ReactionInfo { counts: Record<string, number>; mine: string }
export interface NewReaction { by: string; name: string; e: string; ev: number }

const DAYS = 30;

export class Activity {
  constructor(private cloud: Cloud) {}

  /** the feed: everyone's records of the last 30 days, newest first */
  feed(rows: FriendRow[]): FeedItem[] {
    const from = Date.now() - DAYS * 864e5;
    const out: FeedItem[] = [];
    for (const r of rows) {
      const recs = (r.recs ?? []).filter((x) => x && typeof x.s === 'number' && typeof x.at === 'number');
      recs.forEach((x, i) => {
        if (x.at >= from) out.push({ uid: r.uid, name: r.name, runner: r.runner, me: r.me, score: x.s, prev: i > 0 ? recs[i - 1].s : 0, at: x.at });
      });
    }
    return out.sort((a, b) => b.at - a.at).slice(0, 40);
  }

  /** reactions on one player's records: record time -> counts + my reaction */
  async reactions(owner: string): Promise<Map<number, ReactionInfo>> {
    const { fs, db, uid } = await this.cloud.firestore();
    const snap = await fs.getDocs(fs.query(fs.collection(db, 'profiles', owner, 'reactions'), fs.limit(200)));
    const m = new Map<number, ReactionInfo>();
    snap.forEach((d) => {
      const x = d.data();
      const ev = Number(x.ev);
      if (!m.has(ev)) m.set(ev, { counts: {}, mine: '' });
      const r = m.get(ev)!;
      r.counts[x.e] = (r.counts[x.e] ?? 0) + 1;
      if (x.by === uid) r.mine = String(x.e);
    });
    return m;
  }

  /** React (or change my reaction, or remove it by tapping the same emoji again). Returns my reaction now. */
  async react(owner: string, ev: number, e: string, myName: string, current: string): Promise<string> {
    const { fs, db, uid } = await this.cloud.firestore();
    const ref = fs.doc(db, 'profiles', owner, 'reactions', `${ev}_${uid}`);
    if (current === e) { await fs.deleteDoc(ref); return ''; }
    const name = myName.slice(0, 20) || '?';
    await fs.setDoc(ref, { by: uid, name, e, ev, at: fs.serverTimestamp(), seen: false });
    // a push notification to the owner (first reaction on this record only)
    if (!current) await fs.addDoc(fs.collection(db, 'notify'), { to: owner, by: uid, kind: 'reaction', name, e, at: fs.serverTimestamp(), sent: false }).catch(() => {});
    return e;
  }

  /** reactions to my records I haven't seen yet (marks them seen) */
  async unseen(): Promise<NewReaction[]> {
    const { fs, db, uid } = await this.cloud.firestore();
    const snap = await fs.getDocs(fs.query(fs.collection(db, 'profiles', uid, 'reactions'), fs.where('seen', '==', false), fs.limit(20)));
    const out: NewReaction[] = [];
    for (const d of snap.docs) {
      const x = d.data();
      out.push({ by: String(x.by), name: String(x.name ?? '?'), e: String(x.e), ev: Number(x.ev) });
      await fs.updateDoc(d.ref, { seen: true }).catch(() => {});
    }
    return out;
  }
}
