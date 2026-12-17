// What the admin app sends to a player, applied by the game:
//   grants/{uid}/items/{id}  { type, amount?, id?, note, by, at }  (rewards, items, 'resetHigh') — applied once, then deleted
//   accounts/{uid}           { email, name, updatedAt }  written by the game, so admins can find a player by email
import type { Reward } from './config';
import { Cloud } from './Cloud';
import { SaveManager } from './Save';

export interface AdminGrant { type: Reward['type'] | 'runner' | 'board' | 'police' | 'resetHigh'; amount?: number; id?: string; note?: string }

export class AdminInbox {
  private busy = false;
  private lastAccount = '';

  constructor(private cloud: Cloud, private save: SaveManager,
    private apply: (g: AdminGrant) => void) {}

  private again = false;

  async sync(): Promise<void> {
    if (this.busy) { this.again = true; return; }
    this.busy = true;
    this.again = false;
    try {
      const { fs, db, uid } = await this.cloud.firestore();
      const info = this.cloud.info();
      // my email for the admin search (real accounts only)
      const acc = `${uid}|${info.email}|${info.name}`;
      if (!info.guest && info.email && acc !== this.lastAccount) {
        await fs.setDoc(fs.doc(db, 'accounts', uid), { email: info.email.toLowerCase(), name: (info.name || '').slice(0, 40), updatedAt: fs.serverTimestamp() }).catch(() => {});
        this.lastAccount = acc;
      }
      const snap = await fs.getDocs(fs.collection(db, 'grants', uid, 'items'));
      for (const d of snap.docs) {
        // delete first: a grant is never applied twice, even if the app closes right after
        await fs.deleteDoc(d.ref);
        this.apply(d.data() as AdminGrant);
      }
      if (!snap.empty) this.save.save();
    } catch (e) {
      console.warn('admin inbox', e);
    } finally {
      this.busy = false;
      if (this.again) setTimeout(() => this.sync(), 500); // asked again while this one ran
    }
  }
}
