// ===========================================================================
// Free serverless multiplayer: WebRTC peer-to-peer via PeerJS using the free
// public PeerJS cloud signalling server. The host's browser is the "server"
// (star topology): it owns the world state, relays player states, block edits
// and chat. A BroadcastChannel transport (?net=local) allows testing several
// tabs on one device without internet.
// ===========================================================================
import type { EditOp } from './world';

export interface PlayerState {
  id: string; name: string; x: number; y: number; z: number; yaw: number; pitch: number;
  item: string; speed: number; act: number; hp: number; color: number;
}
export interface Welcome {
  t: 'welcome'; you: string; seed: string; mods: unknown; time: number; weather: string; players: { id: string; name: string }[];
}
export type Msg =
  | { t: 'hello'; name: string; color: number }
  | Welcome
  | { t: 'state'; s: PlayerState }
  | { t: 'edit'; op: EditOp; from: string }
  | { t: 'chat'; from: string; name: string; text: string }
  | { t: 'join'; id: string; name: string }
  | { t: 'leave'; id: string }
  | { t: 'weather'; w: string };

interface Conn { id: string; send(m: Msg): void; close(): void }

const PREFIX = 'brisenhafen-v1-';
export const roomPeerId = (code: string) => PREFIX + code.toUpperCase();
export function randomCode() {
  const A = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
  let s = '';
  for (let i = 0; i < 6; i++) s += A[Math.floor(Math.random() * A.length)];
  return s;
}

export class Net {
  role: 'off' | 'host' | 'client' = 'off';
  code = '';
  myId = '';
  status = '';
  private conns = new Map<string, Conn>();
  private hostConn: Conn | null = null;
  private peer: any = null;
  private bc: BroadcastChannel | null = null;
  names = new Map<string, string>();
  onMessage?: (m: Msg, from: string) => void;
  onStatus?: (s: string) => void;
  onPeerLeft?: (id: string) => void;
  /** host: build the welcome package for a new player */
  makeWelcome?: (id: string) => Welcome;
  local = new URLSearchParams(location.search).get('net') === 'local';

  get online() { return this.role !== 'off'; }
  get count() { return this.role === 'host' ? this.conns.size + 1 : this.role === 'client' ? this.names.size + 1 : 1; }

  private setStatus(s: string) {
    this.status = s;
    this.onStatus?.(s);
  }

  private async loadPeer(): Promise<any> {
    const mod: any = await import('peerjs');
    return mod.Peer ?? mod.default?.Peer ?? mod.default;
  }

  // ------------------------------------------------------------------ host
  async host(code = randomCode()): Promise<string> {
    this.leave();
    this.code = code;
    this.role = 'host';
    this.myId = 'host';
    this.setStatus('Starte kostenlosen Server …');
    if (this.local) {
      this.bc = new BroadcastChannel(roomPeerId(code));
      this.bc.onmessage = (e) => this.onLocal(e.data);
      this.setStatus(`Raum ${code} ist offen (lokal)`);
      return code;
    }
    const Peer = await this.loadPeer();
    return new Promise((resolve, reject) => {
      const peer = new Peer(roomPeerId(code), { debug: 1 });
      this.peer = peer;
      peer.on('open', () => { this.setStatus(`Raum ${code} ist offen`); resolve(code); });
      peer.on('error', (err: any) => {
        if (err?.type === 'unavailable-id') { peer.destroy(); this.host(randomCode()).then(resolve, reject); return; }
        this.setStatus('Netzwerkfehler: ' + (err?.type ?? err));
        if (!this.peer?.open) reject(err);
      });
      peer.on('disconnected', () => { try { peer.reconnect(); } catch { /* ignore */ } });
      peer.on('connection', (c: any) => {
        c.on('open', () => this.registerConn({ id: c.peer, send: (m) => c.open && c.send(m), close: () => c.close() }));
        c.on('data', (d: any) => this.hostReceive(d as Msg, c.peer));
        c.on('close', () => this.dropConn(c.peer));
        c.on('error', () => this.dropConn(c.peer));
      });
    });
  }
  private registerConn(c: Conn) {
    this.conns.set(c.id, c);
  }
  private dropConn(id: string) {
    if (!this.conns.has(id)) return;
    this.conns.delete(id);
    this.names.delete(id);
    this.broadcast({ t: 'leave', id });
    this.onPeerLeft?.(id);
  }
  private hostReceive(m: Msg, from: string) {
    if (m.t === 'hello') {
      this.names.set(from, m.name);
      const w = this.makeWelcome!(from);
      this.conns.get(from)?.send(w);
      this.broadcast({ t: 'join', id: from, name: m.name }, from);
      this.onMessage?.({ t: 'join', id: from, name: m.name }, from);
      return;
    }
    if (m.t === 'state') { m.s.id = from; this.broadcast(m, from); }
    if (m.t === 'edit') { m.from = from; this.broadcast(m, from); }
    if (m.t === 'chat') { m.from = from; this.broadcast(m, from); }
    this.onMessage?.(m, from);
  }
  /** host → all clients (optionally except one) */
  broadcast(m: Msg, except?: string) {
    for (const [id, c] of this.conns) if (id !== except) c.send(m);
  }

  // ------------------------------------------------------------------ client
  async join(code: string, name: string, color: number): Promise<void> {
    this.leave();
    this.code = code.toUpperCase().trim();
    this.role = 'client';
    this.setStatus(`Verbinde mit Raum ${this.code} …`);
    if (this.local) {
      this.myId = 'p' + Math.random().toString(36).slice(2, 8);
      this.bc = new BroadcastChannel(roomPeerId(this.code));
      this.bc.onmessage = (e) => this.onLocal(e.data);
      this.hostConn = { id: 'host', send: (m) => this.bc!.postMessage({ from: this.myId, to: 'host', m }), close: () => {} };
      this.hostConn.send({ t: 'hello', name, color });
      return;
    }
    const Peer = await this.loadPeer();
    await new Promise<void>((resolve, reject) => {
      const peer = new Peer({ debug: 1 });
      this.peer = peer;
      const timer = setTimeout(() => { this.setStatus('Raum nicht gefunden (Zeitüberschreitung)'); reject(new Error('timeout')); }, 15000);
      peer.on('open', (id: string) => {
        this.myId = id;
        const c = peer.connect(roomPeerId(this.code), { reliable: true });
        c.on('open', () => {
          clearTimeout(timer);
          this.hostConn = { id: 'host', send: (m) => c.open && c.send(m), close: () => c.close() };
          this.hostConn.send({ t: 'hello', name, color });
          resolve();
        });
        c.on('data', (d: any) => this.clientReceive(d as Msg));
        c.on('close', () => { this.setStatus('Verbindung zum Host getrennt'); this.role = 'off'; this.onPeerLeft?.('host'); });
      });
      peer.on('error', (err: any) => {
        clearTimeout(timer);
        this.setStatus(err?.type === 'peer-unavailable' ? `Raum ${this.code} nicht gefunden` : 'Netzwerkfehler: ' + (err?.type ?? err));
        reject(err);
      });
    });
  }
  private clientReceive(m: Msg) {
    if (m.t === 'welcome') { this.myId = m.you; for (const p of m.players) this.names.set(p.id, p.name); this.setStatus(`Verbunden mit Raum ${this.code}`); }
    if (m.t === 'join') this.names.set(m.id, m.name);
    if (m.t === 'leave') this.names.delete(m.id);
    this.onMessage?.(m, 'host');
  }
  send(m: Msg) {
    if (this.role === 'host') this.broadcast(m);
    else if (this.role === 'client') this.hostConn?.send(m);
  }

  // ------------------------------------------------------------------ local transport
  private onLocal(env: { from: string; to: string; m: Msg }) {
    if (this.role === 'host') {
      if (env.to !== 'host') return;
      if (!this.conns.has(env.from)) this.registerConn({ id: env.from, send: (m) => this.bc!.postMessage({ from: 'host', to: env.from, m }), close: () => {} });
      this.hostReceive(env.m, env.from);
    } else if (this.role === 'client') {
      if (env.to !== this.myId) return;
      this.clientReceive(env.m);
    }
  }

  leave() {
    if (this.role === 'client') this.hostConn?.close();
    for (const c of this.conns.values()) c.close();
    this.conns.clear();
    this.names.clear();
    this.hostConn = null;
    try { this.peer?.destroy(); } catch { /* ignore */ }
    this.peer = null;
    this.bc?.close();
    this.bc = null;
    this.role = 'off';
    this.setStatus('');
  }
}
