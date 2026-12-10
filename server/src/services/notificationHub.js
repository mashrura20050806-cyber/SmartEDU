/**
 * In-memory fan-out for live notification streams (Server-Sent Events).
 *
 * Each signed-in browser tab opens one long-lived GET /notifications/stream request; the hub keeps
 * the open responses grouped by user id so notification.service can push a new notification (or a
 * "read" sync) to exactly the people it concerns the moment it is written.
 *
 * Scope note: connections live in this process's memory, so with several API instances behind a
 * load balancer you would put a shared bus (Redis pub/sub, Postgres LISTEN/NOTIFY) behind publish().
 * The client also re-syncs on reconnect, tab focus and a slow poll, so a missed push self-heals.
 */
const HEARTBEAT_MS = 25000;

class NotificationHub {
  constructor() {
    this.connections = new Map(); // userId -> Set<res>
    this.heartbeat = null;
  }

  /** Writes one SSE frame. `data` is JSON-encoded; returns false if the socket is already gone. */
  static frame(res, event, data) {
    try {
      res.write(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);
      return true;
    } catch {
      return false;
    }
  }

  /** Registers an open SSE response for a user and returns a function that unregisters it. */
  subscribe(userId, res) {
    if (!this.connections.has(userId)) this.connections.set(userId, new Set());
    this.connections.get(userId).add(res);
    this.ensureHeartbeat();
    return () => this.unsubscribe(userId, res);
  }

  unsubscribe(userId, res) {
    const set = this.connections.get(userId);
    if (!set) return;
    set.delete(res);
    if (!set.size) this.connections.delete(userId);
    if (!this.connections.size) this.stopHeartbeat();
  }

  /** Sends an event to every open tab of one user. Returns how many connections it reached. */
  publish(userId, event, data) {
    const set = this.connections.get(userId);
    if (!set) return 0;
    let delivered = 0;
    for (const res of [...set]) {
      if (NotificationHub.frame(res, event, data)) delivered += 1;
      else this.unsubscribe(userId, res);
    }
    return delivered;
  }

  connectionCount(userId) {
    if (userId) return this.connections.get(userId)?.size || 0;
    let total = 0;
    for (const set of this.connections.values()) total += set.size;
    return total;
  }

  // A comment line keeps proxies and browsers from closing an idle stream, and quickly surfaces dead sockets.
  ensureHeartbeat() {
    if (this.heartbeat) return;
    this.heartbeat = setInterval(() => {
      for (const [userId, set] of this.connections) {
        for (const res of [...set]) {
          try { res.write(': ping\n\n'); } catch { this.unsubscribe(userId, res); }
        }
      }
    }, HEARTBEAT_MS);
    this.heartbeat.unref?.();
  }

  stopHeartbeat() {
    clearInterval(this.heartbeat);
    this.heartbeat = null;
  }
}

module.exports = new NotificationHub();
module.exports.NotificationHub = NotificationHub;
