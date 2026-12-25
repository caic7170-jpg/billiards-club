/**
 * 3D 多人線上撞球俱樂部 - Express + Socket.IO 伺服器
 */
import express from 'express';
import http from 'node:http';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Server } from 'socket.io';
import { RoomManager } from './roomManager.js';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const ROOT_DIR = path.resolve(__dirname, '..');

export function createServer({ port = Number(process.env.PORT) || 3000 } = {}) {
  const app = express();
  app.set('trust proxy', 1);
  const httpServer = http.createServer(app);
  const io = new Server(httpServer, {
    cors: { origin: '*' },
    pingTimeout: 30000,
    pingInterval: 15000
  });

  // 提供前端靜態檔案、共用規則／物理模組，以及本地 Three.js（免外部 CDN，附帶 no-cache 確保雲端更新立即生效！）
  const noCacheStatic = {
    setHeaders(res) {
      res.setHeader('Cache-Control', 'no-cache');
    }
  };
  app.use('/shared', express.static(path.join(ROOT_DIR, 'shared'), noCacheStatic));
  app.use('/vendor/three/jsm', express.static(path.join(ROOT_DIR, 'node_modules/three/examples/jsm')));
  app.use('/vendor/three', express.static(path.join(ROOT_DIR, 'node_modules/three/build')));
  app.use(express.static(path.join(ROOT_DIR, 'public'), noCacheStatic));

  app.get('/api/health', (_req, res) => {
    res.json({ ok: true, rooms: roomManager.rooms.size });
  });

  const roomManager = new RoomManager(io);

  io.on('connection', (socket) => {
    socket.on('create_room', (opts, cb) => {
      const res = roomManager.createRoom(socket, opts);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('join_room', (opts, cb) => {
      const res = roomManager.joinRoom(socket, opts);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('leave_room', (cb) => {
      roomManager.leaveCurrentRoom(socket);
      if (typeof cb === 'function') cb({ ok: true });
    });

    socket.on('update_settings', (patch, cb) => {
      const res = roomManager.updateSettings(socket, patch);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('toggle_role', (cb) => {
      const res = roomManager.toggleRole(socket);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('start_match', (optsOrCb, maybeCb) => {
      const opts = typeof optsOrCb === 'function' ? {} : (optsOrCb || {});
      const cb = typeof optsOrCb === 'function' ? optsOrCb : maybeCb;
      const res = roomManager.startMatch(socket, opts);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('switch_team', (cb) => {
      const res = roomManager.switchTeam(socket);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('fill_doubles_ai', (cb) => {
      const res = roomManager.fillDoublesAI(socket);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('use_extension', (cb) => {
      const res = roomManager.useExtension(socket);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('load_challenge', (challengeId, cb) => {
      const res = roomManager.loadChallenge(socket, challengeId);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('retry_challenge', (cb) => {
      const res = roomManager.retryChallenge(socket);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('tournament_next_round', (cb) => {
      const res = roomManager.advanceTournamentNextMatch(socket);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('report_career', (profile, cb) => {
      const res = roomManager.reportCareerProfile(socket, profile);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('get_leaderboard', (cb) => {
      if (typeof cb === 'function') cb({ ok: true, leaderboard: roomManager.getLeaderboard() });
    });

    socket.on('list_public_rooms', (cb) => {
      if (typeof cb === 'function') cb({ ok: true, rooms: roomManager.getPublicRooms() });
    });

    socket.on('spectator_cheer', (payload) => {
      roomManager.triggerSpectatorCheer(socket, payload);
    });

    socket.on('return_to_lobby', (cb) => {
      const res = roomManager.returnToLobby(socket);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('set_placing_mode', (enabled, cb) => {
      const res = roomManager.setPlacingMode(socket, enabled);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('place_cue_ball', (pos, cb) => {
      const res = roomManager.placeCueBall(socket, pos);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('aim_update', (payload) => {
      roomManager.updateAim(socket, payload);
    });

    socket.on('avatar_move', (payload) => {
      roomManager.updateAvatar(socket, payload);
    });

    socket.on('update_appearance', (payload, cb) => {
      const res = roomManager.updateAppearance(socket, payload);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('call_pocket', (pocketId, cb) => {
      const res = roomManager.callPocket(socket, pocketId);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('snooker_foul_choice', (action, cb) => {
      const res = roomManager.handleSnookerFoulChoice(socket, action);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('nineball_push_declare', (cb) => {
      const res = roomManager.declareNineBallPush(socket);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('nineball_push_choice', (action, cb) => {
      const res = roomManager.handleNineBallPushChoice(socket, action);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('chalk_rub', () => {
      roomManager.triggerChalkRub(socket);
    });

    socket.on('request_replay', (cb) => {
      const res = roomManager.requestReplay(socket);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('shoot', (payload, cb) => {
      const res = roomManager.shoot(socket, payload);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('undo_shot', (cb) => {
      const res = roomManager.undoShot(socket);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('concede_frame', (cb) => {
      const res = roomManager.concedeFrame(socket);
      if (typeof cb === 'function') cb(res);
    });

    socket.on('chat_send', (text) => {
      roomManager.sendChat(socket, text);
    });

    socket.on('chalk_toss', (payload) => {
      roomManager.tossChalk(socket, payload);
    });

    socket.on('avatar_taunt', (payload) => {
      roomManager.triggerTaunt(socket, payload);
    });

    socket.on('avatar_smoke', () => {
      roomManager.triggerSmoke(socket);
    });

    socket.on('disconnect', () => {
      roomManager.leaveCurrentRoom(socket);
    });
  });

  function getLanUrls(actualPort) {
    const urls = [];
    const nets = os.networkInterfaces();
    for (const ifaces of Object.values(nets)) {
      for (const iface of ifaces || []) {
        if (iface.family === 'IPv4' && !iface.internal) {
          urls.push(`http://${iface.address}:${actualPort}`);
        }
      }
    }
    return urls;
  }

  return {
    app,
    httpServer,
    io,
    roomManager,
    start() {
      return new Promise((resolve) => {
        httpServer.listen(port, '0.0.0.0', () => {
          const actualPort = httpServer.address().port;
          console.log('\n================================================');
          console.log(' 🎱  3D 多人撞球俱樂部伺服器已啟動！');
          console.log(` 本機遊玩：http://localhost:${actualPort}`);
          for (const lan of getLanUrls(actualPort)) {
            console.log(` 區網連線：${lan}`);
          }
          console.log('================================================\n');
          resolve(actualPort);
        });
      });
    }
  };
}

// 直接執行時自動啟動伺服器
if (process.argv[1] && path.resolve(process.argv[1]) === __filename) {
  const srv = createServer();
  srv.start();
}
