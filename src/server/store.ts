/** Storage keeps CAS revisions separate from heartbeats so polling cannot invalidate moves. */
export interface StoredRoom {
  revision: number;
  data: string;
}
export interface RoomStore {
  read(): Promise<StoredRoom | null>;
  compareAndSet(expected: number | null, next: StoredRoom): Promise<boolean>;
  touch(token: string, now: number): Promise<void>;
  lastSeen(token: string): Promise<number | null>;
  forget(token: string): Promise<void>;
}

export class MemoryStore implements RoomStore {
  private room: StoredRoom | null = null;
  private heartbeats = new Map<string, number>();
  async read() {
    return this.room ? { ...this.room } : null;
  }
  async compareAndSet(expected: number | null, next: StoredRoom) {
    if ((this.room?.revision ?? null) !== expected) return false;
    this.room = { ...next };
    return true;
  }
  async touch(token: string, now: number) {
    this.heartbeats.set(token, now);
  }
  async lastSeen(token: string) {
    return this.heartbeats.get(token) ?? null;
  }
  async forget(token: string) {
    this.heartbeats.delete(token);
  }
}

interface Statement {
  bind(...values: unknown[]): Statement;
  first<T>(): Promise<T | null>;
  run(): Promise<{ meta: { changes: number } }>;
}
export interface Database {
  prepare(sql: string): Statement;
}

export class D1Store implements RoomStore {
  constructor(private db: Database) {}
  read() {
    return this.db
      .prepare('SELECT revision, data FROM rooms WHERE id = ?')
      .bind('duel')
      .first<StoredRoom>();
  }
  async compareAndSet(expected: number | null, next: StoredRoom) {
    const statement =
      expected === null
        ? this.db
            .prepare('INSERT OR IGNORE INTO rooms (id, revision, data) VALUES (?, ?, ?)')
            .bind('duel', next.revision, next.data)
        : this.db
            .prepare('UPDATE rooms SET revision = ?, data = ? WHERE id = ? AND revision = ?')
            .bind(next.revision, next.data, 'duel', expected);
    return (await statement.run()).meta.changes === 1;
  }
  async touch(token: string, now: number) {
    await this.db
      .prepare(
        'INSERT INTO sessions (token, seen) VALUES (?, ?) ON CONFLICT(token) DO UPDATE SET seen = excluded.seen',
      )
      .bind(token, now)
      .run();
  }
  async lastSeen(token: string) {
    return (
      (
        await this.db
          .prepare('SELECT seen FROM sessions WHERE token = ?')
          .bind(token)
          .first<{ seen: number }>()
      )?.seen ?? null
    );
  }
  async forget(token: string) {
    await this.db.prepare('DELETE FROM sessions WHERE token = ?').bind(token).run();
  }
}
