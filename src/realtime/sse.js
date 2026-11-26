/**
 * src/realtime/sse.js
 * Modul Server-Sent Events (SSE) pentru actualizări în timp real fără polling (D-002).
 * Conectează Kitchen Display (KDS), ecranul ospătarului, telefonul clientului, casierul și monitorul central.
 */

class RealtimeSSE {
  constructor() {
    this.clients = new Set();

    // Heartbeat periodic la fiecare 20 secunde pentru menținerea activă a conexiunilor
    this.heartbeatTimer = setInterval(() => {
      this.sendHeartbeat();
    }, 20000);
    if (this.heartbeatTimer.unref) {
      this.heartbeatTimer.unref();
    }
  }

  /**
   * Înregistrează o conexiune nouă SSE.
   * @param {import('express').Request} req
   * @param {import('express').Response} res
   * @param {{ isStaff?: boolean }} [options]
   */
  handleConnection(req, res, { isStaff = true } = {}) {
    if (req.socket) {
      req.socket.setTimeout(0);
      req.socket.setKeepAlive(true);
      if (typeof req.socket.setNoDelay === 'function') {
        req.socket.setNoDelay(true);
      }
    }

    res.writeHead(200, {
      'Content-Type': 'text/event-stream',
      'Cache-Control': 'no-cache, no-transform',
      'Connection': 'keep-alive',
      'X-Accel-Buffering': 'no'
    });

    if (typeof res.flushHeaders === 'function') {
      res.flushHeaders();
    }

    res.write('retry: 3000\n\n');
    res.write('event: connected\ndata: ' + JSON.stringify({ message: 'SSE conectat la Restaurant Kon Tiki', time: Date.now() }) + '\n\n');

    res._isStaff = Boolean(isStaff);
    this.clients.add(res);

    const cleanup = () => {
      this.clients.delete(res);
    };

    req.on('close', cleanup);
    res.on('close', cleanup);
    res.on('error', cleanup);
  }

  /**
   * Trimite ping de heartbeat tuturor clienților activi.
   */
  sendHeartbeat() {
    for (const client of this.clients) {
      if (client.destroyed || client.writableEnded) {
        this.clients.delete(client);
        continue;
      }
      try {
        client.write(': heartbeat\n\n', (err) => {
          if (err) this.clients.delete(client);
        });
      } catch {
        this.clients.delete(client);
      }
    }
  }

  /**
   * Redactează câmpurile sensibile de comenzi/plăți pentru conexiunile SSE neautentificate când STAFF_ACCESS_TOKEN este activ.
   */
  _redactPublicPayload(eventType, payload) {
    if (!payload || typeof payload !== 'object') return {};
    const safe = {};
    if (payload.table_number !== undefined) safe.table_number = payload.table_number;
    else if (payload.updated && payload.updated.table_number !== undefined) safe.table_number = payload.updated.table_number;
    if (payload.status !== undefined) safe.status = payload.status;
    if (payload.time !== undefined) safe.time = payload.time;
    if (eventType === 'payment:done' && payload.table_freed !== undefined) safe.table_freed = payload.table_freed;
    return safe;
  }

  /**
   * Emite un eveniment cu date JSON către clienții conectați.
   * @param {string} eventType - ex. 'order:new', 'order:status', 'table:status', 'stock:update', 'payment:done'
   * @param {object} payload
   */
  broadcast(eventType, payload) {
    const fullMessage = `event: ${eventType}\ndata: ${JSON.stringify(payload)}\n\n`;
    let redactedMessage = null;
    const enforceStaffScope = Boolean(process.env.STAFF_ACCESS_TOKEN);

    for (const client of this.clients) {
      if (client.destroyed || client.writableEnded) {
        this.clients.delete(client);
        continue;
      }
      const message = (!enforceStaffScope || client._isStaff)
        ? fullMessage
        : (redactedMessage ??= `event: ${eventType}\ndata: ${JSON.stringify(this._redactPublicPayload(eventType, payload))}\n\n`);
      try {
        client.write(message, (err) => {
          if (err) this.clients.delete(client);
        });
      } catch {
        this.clients.delete(client);
      }
    }
  }

  /**
   * Returnează numărul de clienți activi conectați.
   */
  getClientCount() {
    return this.clients.size;
  }
}

const sseHub = new RealtimeSSE();
module.exports = sseHub;
