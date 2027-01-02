// Host-Authoritative WebRTC P2P Squad Manager (1-4 Human Co-op vs up to 80 Bots)
// Uses bundled PeerJS (vendor/peerjs.min.js) with public Google STUN servers — zero dedicated backend!

const ROOM_PREFIX = 'grapital-rumble-squad-';
const CODE_CHARS = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
export const MAX_SQUAD = 4;

const ICE_CONFIG = {
  iceServers: [
    { urls: 'stun:stun.l.google.com:19302' },
    { urls: 'stun:stun1.l.google.com:19302' },
  ],
};

function generateRoomCode() {
  let code = '';
  for (let i = 0; i < 6; i++) {
    code += CODE_CHARS[Math.floor(Math.random() * CODE_CHARS.length)];
  }
  return code;
}

export class SquadNetwork {
  constructor() {
    this.peer = null;
    this.role = 'solo'; // 'solo' | 'host' | 'client'
    this.roomCode = '';
    this.myPeerId = '';
    this.myProfile = { name: 'OYUNCU', charId: 'komando_kaya', modelId: 'Soldier', outfitId: 'grapital_gold' };

    this.conns = new Map(); // host: peerId -> DataConnection
    this.hostConn = null;   // client: DataConnection to host
    this.members = [];      // [{ peerId, name, charId, modelId, outfitId, isHost }]

    // Event hooks wired by RumbleverseGame
    this.onStatus = null;
    this.onRosterChange = null;
    this.onStartMatch = null;
    this.onPlayerState = null;
    this.onPlayerAction = null;
    this.onWorldSnap = null;
    this.onHostEvent = null;
  }

  isMultiplayer() {
    return this.role !== 'solo' && this.members.length > 1;
  }

  isHost() {
    return this.role === 'host';
  }

  isClient() {
    return this.role === 'client';
  }

  getRoomCode() {
    return this.roomCode;
  }

  getMyPeerId() {
    return this.myPeerId;
  }

  _emitStatus(text, tone = 'info') {
    this.onStatus?.(text, tone);
  }

  _emitRoster() {
    this.onRosterChange?.([...this.members]);
  }

  _hasPeerJS() {
    if (typeof window === 'undefined' || typeof window.Peer !== 'function') {
      this._emitStatus('Ağ kütüphanesi (PeerJS) yüklenemedi.', 'error');
      return false;
    }
    return true;
  }

  createRoom(profile) {
    if (!this._hasPeerJS()) return;
    this.leaveRoom(true);
    this.myProfile = { ...this.myProfile, ...profile };

    const code = generateRoomCode();
    const peerId = ROOM_PREFIX + code;
    this.role = 'host';
    this.roomCode = code;
    this.myPeerId = peerId;
    this._emitStatus('Oda kuruluyor...', 'info');

    let peer;
    try {
      peer = new window.Peer(peerId, { config: ICE_CONFIG });
    } catch (err) {
      this.role = 'solo';
      this.roomCode = '';
      this._emitStatus('Oda oluşturulamadı: internet bağlantısını kontrol et.', 'error');
      return;
    }
    this.peer = peer;

    peer.on('open', (id) => {
      this.myPeerId = id;
      this.members = [{
        peerId: id,
        name: this.myProfile.name,
        charId: this.myProfile.charId || 'komando_kaya',
        modelId: this.myProfile.modelId,
        outfitId: this.myProfile.outfitId,
        isHost: true,
      }];
      this._emitStatus(`Oda hazır! Kod: ${code} (Arkadaşlarını davet et)`, 'ok');
      this._emitRoster();
    });

    peer.on('connection', (conn) => this._handleHostIncoming(conn));

    peer.on('error', (err) => {
      if (err?.type === 'unavailable-id') {
        this._emitStatus('Oda kodu çakıştı, tekrar deneniyor...', 'warn');
        this.leaveRoom(true);
        this.createRoom(profile);
        return;
      }
      this._emitStatus(`Bağlantı hatası: ${err?.type || 'bilinmiyor'}`, 'error');
    });

    peer.on('disconnected', () => {
      if (this.role === 'host') {
        this._emitStatus('Sinyal sunucusuyla bağlantı kesildi.', 'warn');
      }
    });
  }

  _handleHostIncoming(conn) {
    conn.on('open', () => {
      if (this.conns.size >= MAX_SQUAD - 1) {
        try { conn.send({ t: 'room_full' }); } catch (_) {}
        setTimeout(() => conn.close(), 150);
        return;
      }
      this.conns.set(conn.peer, conn);
    });

    conn.on('data', (msg) => {
      if (!msg || typeof msg !== 'object') return;
      if (msg.t === 'hello' || msg.t === 'profile') {
        const prof = msg.profile || {};
        const entry = {
          peerId: conn.peer,
          name: String(prof.name || 'OYUNCU').slice(0, 14),
          charId: prof.charId || 'komando_kaya',
          modelId: prof.modelId || 'Soldier',
          outfitId: prof.outfitId || 'grapital_gold',
          isHost: false,
        };
        const idx = this.members.findIndex((m) => m.peerId === conn.peer);
        if (idx >= 0) this.members[idx] = entry;
        else if (this.members.length < MAX_SQUAD) this.members.push(entry);
        else {
          try { conn.send({ t: 'room_full' }); } catch (_) {}
          conn.close();
          return;
        }
        this._broadcastRoster();
        this._emitRoster();
        if (msg.t === 'hello') {
          this._emitStatus(`${entry.name} takıma katıldı! (${this.members.length}/${MAX_SQUAD})`, 'ok');
        }
      } else if (msg.t === 'p_state') {
        this.onPlayerState?.(conn.peer, msg.data);
      } else if (msg.t === 'p_action') {
        this.onPlayerAction?.(conn.peer, msg.action);
      }
    });

    const onDrop = () => {
      if (!this.conns.has(conn.peer)) return;
      const leaving = this.members.find((m) => m.peerId === conn.peer);
      this.conns.delete(conn.peer);
      this.members = this.members.filter((m) => m.peerId !== conn.peer);
      this._broadcastRoster();
      this._emitRoster();
      this.onHostEvent?.({ kind: 'peer_left', peerId: conn.peer, name: leaving?.name || 'Oyuncu' });
      this._emitStatus(`${leaving?.name || 'Oyuncu'} ayrıldı. (${this.members.length}/${MAX_SQUAD})`, 'warn');
    };
    conn.on('close', onDrop);
    conn.on('error', onDrop);
  }

  joinRoom(rawCode, profile) {
    if (!this._hasPeerJS()) return;
    const code = String(rawCode || '').trim().toUpperCase().replace(/[^A-Z0-9]/g, '');
    if (code.length < 4) {
      this._emitStatus('Geçerli bir 6 haneli oda kodu gir.', 'warn');
      return;
    }

    this.leaveRoom(true);
    this.myProfile = { ...this.myProfile, ...profile };
    this.role = 'client';
    this.roomCode = code;
    this._emitStatus(`${code} odasına bağlanılıyor...`, 'info');

    let peer;
    try {
      peer = new window.Peer(undefined, { config: ICE_CONFIG });
    } catch (err) {
      this.role = 'solo';
      this.roomCode = '';
      this._emitStatus('Bağlantı başlatılamadı.', 'error');
      return;
    }
    this.peer = peer;

    peer.on('open', (id) => {
      this.myPeerId = id;
      const conn = peer.connect(ROOM_PREFIX + code, { reliable: true });
      this.hostConn = conn;

      conn.on('open', () => {
        conn.send({ t: 'hello', profile: this.myProfile });
        this._emitStatus(`Takıma bağlandın! (${code}) Liderin başlatması bekleniyor...`, 'ok');
      });

      conn.on('data', (msg) => {
        if (!msg || typeof msg !== 'object') return;
        if (msg.t === 'room_full') {
          this._emitStatus('Oda dolu (maksimum 4 kişi).', 'error');
          this.leaveRoom(true);
        } else if (msg.t === 'roster') {
          this.members = Array.isArray(msg.members) ? msg.members : [];
          this._emitRoster();
        } else if (msg.t === 'start_match') {
          this.onStartMatch?.(msg.config);
        } else if (msg.t === 'world_snap') {
          this.onWorldSnap?.(msg.snap);
        } else if (msg.t === 'host_event') {
          this.onHostEvent?.(msg.evt);
        }
      });

      conn.on('close', () => {
        if (this.role === 'client') {
          this._emitStatus('Oda lideriyle bağlantı koptu.', 'warn');
          this.leaveRoom(true);
        }
      });

      conn.on('error', () => {
        if (this.role === 'client') {
          this._emitStatus('Odaya bağlanılamadı.', 'error');
        }
      });
    });

    peer.on('error', (err) => {
      if (err?.type === 'peer-unavailable') {
        this._emitStatus('Oda bulunamadı! Kodu kontrol et.', 'error');
      } else {
        this._emitStatus(`Bağlantı hatası: ${err?.type || 'bilinmiyor'}`, 'error');
      }
      this.leaveRoom(true);
    });
  }

  leaveRoom(silent = false) {
    if (this.hostConn) {
      try { this.hostConn.close(); } catch (_) {}
      this.hostConn = null;
    }
    for (const c of this.conns.values()) {
      try { c.close(); } catch (_) {}
    }
    this.conns.clear();
    if (this.peer) {
      try { this.peer.destroy(); } catch (_) {}
      this.peer = null;
    }
    this.role = 'solo';
    this.roomCode = '';
    this.myPeerId = '';
    this.members = [];
    this._emitRoster();
    if (!silent) {
      this._emitStatus('Solo moddasın. İstersen oda kur veya kodla katıl.', 'info');
    }
  }

  updateProfile(profile) {
    this.myProfile = { ...this.myProfile, ...profile };
    if (this.role === 'host') {
      const me = this.members.find((m) => m.peerId === this.myPeerId);
      if (me) {
        me.name = this.myProfile.name;
        me.charId = this.myProfile.charId || 'komando_kaya';
        me.modelId = this.myProfile.modelId;
        me.outfitId = this.myProfile.outfitId;
        this._broadcastRoster();
        this._emitRoster();
      }
    } else if (this.role === 'client' && this.hostConn?.open) {
      try { this.hostConn.send({ t: 'profile', profile: this.myProfile }); } catch (_) {}
    }
  }

  _broadcast(payload) {
    for (const c of this.conns.values()) {
      if (c.open) {
        try { c.send(payload); } catch (_) {}
      }
    }
  }

  _broadcastRoster() {
    this._broadcast({ t: 'roster', members: this.members });
  }

  broadcastStartMatch(config) {
    if (this.role !== 'host') return;
    this._broadcast({ t: 'start_match', config });
  }

  broadcastWorldSnap(snap) {
    if (this.role !== 'host' || this.conns.size === 0) return;
    this._broadcast({ t: 'world_snap', snap });
  }

  broadcastHostEvent(evt) {
    if (this.role !== 'host' || this.conns.size === 0) return;
    this._broadcast({ t: 'host_event', evt });
  }

  sendPlayerState(data) {
    if (this.role !== 'client' || !this.hostConn?.open) return;
    try { this.hostConn.send({ t: 'p_state', data }); } catch (_) {}
  }

  sendPlayerAction(action) {
    if (this.role !== 'client' || !this.hostConn?.open) return;
    try { this.hostConn.send({ t: 'p_action', action }); } catch (_) {}
  }
}
