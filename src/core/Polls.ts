// In-game polls (created in the admin app). Firestore:
//   polls/{id}               { q: {he, en}, options: [{he, en}] (2-6), endsAt, createdAt, by, c0..c5 (vote counts) }
//   polls/{id}/votes/{uid}   { o: option index, at } (one vote per player; its count changes in the same batch)
import { Cloud } from './Cloud';
import { lang } from './config';
import { SaveManager } from './Save';

export interface Poll { id: string; q: string; options: string[]; counts: number[]; endsAt: number; voted: number }

export class Polls {
  constructor(private cloud: Cloud, private save: SaveManager) {}

  private get voted(): Record<string, number> {
    const d = this.save.data;
    if (!d.polls) d.polls = {};
    return d.polls;
  }

  private text(x: unknown) {
    const o = (x ?? {}) as { he?: string; en?: string };
    return String((lang === 'en' ? o.en || o.he : o.he || o.en) ?? '');
  }

  /** open polls (newest end date last) */
  /** signed in (anonymous counts): polls can be read */
  ready() { return this.cloud.info().signedIn; }

  async active(): Promise<Poll[]> {
    if (!this.cloud.info().signedIn) return [];
    const { fs, db } = await this.cloud.firestore();
    const snap = await fs.getDocs(fs.query(fs.collection(db, 'polls'), fs.where('endsAt', '>', fs.Timestamp.now()), fs.orderBy('endsAt'), fs.limit(5)));
    return snap.docs.map((d) => this.parse(d.id, d.data())).filter((p) => p.options.length >= 2);
  }

  private parse(id: string, x: Record<string, unknown>): Poll {
    const options = (Array.isArray(x.options) ? x.options : []).slice(0, 6).map((o) => this.text(o));
    return {
      id, q: this.text(x.q), options, counts: options.map((_, i) => Number(x['c' + i] ?? 0)),
      endsAt: (x.endsAt as { toMillis?: () => number })?.toMillis?.() ?? 0, voted: this.voted[id] ?? -1,
    };
  }

  /** vote (once). Returns the poll with fresh counts. */
  async vote(p: Poll, option: number): Promise<Poll> {
    const { fs, db, uid } = await this.cloud.firestore();
    const ref = fs.doc(db, 'polls', p.id);
    const vref = fs.doc(db, 'polls', p.id, 'votes', uid);
    if ((await fs.getDoc(vref)).exists()) {
      // voted already (another device): just show the results
      const v = Number((await fs.getDoc(vref)).data()?.o ?? 0);
      this.voted[p.id] = v; this.save.save(false);
    } else {
      const b = fs.writeBatch(db);
      b.set(vref, { o: option, at: fs.serverTimestamp() });
      b.update(ref, { ['c' + option]: fs.increment(1) });
      await b.commit();
      this.voted[p.id] = option; this.save.save();
    }
    const fresh = await fs.getDoc(ref);
    return this.parse(p.id, fresh.data() ?? {});
  }
}
