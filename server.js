const http = require('http');
const fs = require('fs');
const path = require('path');
const { WebSocketServer } = require('ws');

const W = 1280, H = 720, DT = 1 / 60, WIN = 5;

// Mỗi bản đồ là danh sách bục [x, y, rộng, cao]
// s: bục [x, y, rộng, cao, 1 nếu là gai]; o: ['c', x, y] thùng đẩy, ['r', xTreo, yTreo, dàiDây] thùng treo
const saw = (x, y, r) => [x - r, y - r, r * 2, r * 2, 2];
const MAPS = [
  { s: [[0,670,240,80],[1040,670,240,80],[340,590,100,100],[840,590,100,100],[540,500,200,50],[90,480,130,30],[1060,480,130,30],[620,230,40,130],saw(640,660,55)],
    o: [['r',390,120,270],['r',890,120,270]] },
  { s: [[0,670,200,60],[1080,670,200,60],[270,580,140,140],[870,580,140,140],[490,480,60,240],[730,480,60,240],[580,380,120,40],saw(640,630,55)],
    o: [['c',310,510],['c',910,510]] },
  { s: [[0,670,260,50],[1020,670,260,50],[330,570,90,90],[860,570,90,90],[500,620,280,60],[540,480,200,40],[180,460,70,70],[1030,460,70,70],saw(640,250,65)],
    o: [['c',545,560],['c',675,560]] },
  { s: [[0,670,300,60],[980,670,300,60],[390,600,70,200],[820,600,70,200],[540,540,200,200],[240,500,110,30],[930,500,110,30],[450,410,100,30],[730,410,100,30],saw(345,700,40),saw(935,700,40)],
    o: [['r',640,60,270]] },
  { s: [[0,670,220,60],[1060,670,220,60],[300,620,90,30],[890,620,90,30],[470,570,90,30],[720,570,90,30],[590,480,100,100]],
    o: [['r',640,80,250]] },
  { s: [[0,670,300,60],[980,670,300,60],[330,570,60,200],[890,570,60,200],[440,500,400,40],[180,470,90,30],[1010,470,90,30],saw(640,690,50)],
    o: [['c',500,440],['c',720,440]] },
  { s: [[0,670,260,60],[1020,670,260,60],[590,420,100,250],[490,510,300,50],[300,590,100,40],[880,590,100,40],[150,490,120,30],[1010,490,120,30]],
    o: [['r',390,80,250],['r',890,80,250]] },
  { s: [[0,670,240,60],[1040,670,240,60],[320,580,130,30],[830,580,130,30],[560,620,160,110],[540,470,200,30],saw(640,200,55)],
    o: [['r',270,60,270],['r',1010,60,270]] },
];

// [tên, mô tả, chỉ số]; khóa có dấu * là nhân, còn lại là cộng
const CARDS = `Đếm ngược bóng tối|Đứng yên để tạo khiên bóng tối|shadow:1
Mưa đạn|Bắn nhiều đạn cùng lúc|count:4 spread:0.08 ammo:5 dmg*:0.3 reload:0.25
Đạn to|Đạn lớn hơn|size:5 reload:0.25
Thả bom|Chặn: thả bom nhỏ|bombs:3 hp*:1.3 blockCd:0.25
Đạn nảy|Nảy thêm 2 lần|bounce:2 dmg*:1.25 reload:0.25
Cận chiến|+200 máu 3 giây sau khi gây sát thương|temp:200
Bắn tỏa|Như súng săn|count:4 spread:0.15 ammo:5 dmg*:0.4 reload:0.25
Liên thanh|Bắn liên tiếp|burst:2 ammo:3 dmg*:0.4 reload:0.25
Tính toán kỹ|Rất mạnh, rất chậm|dmg*:2 cd*:2.5 reload:0.5
Truy đuổi|Chạy về phía địch nhanh 60%|chase:0.6 hp*:1.3
Hơi lạnh|Địch ở gần bị chậm|cold:1 hp*:1.25
Đạn làm chậm|Trúng làm chậm|slow:1.5 reload:0.25
Hợp nhất sức mạnh|Sát thương x2, ít đạn|dmg*:2 ammo:-2 reload:0.5
Đạn choáng|Trúng làm choáng|stun:0.4 reload:0.25
Phân tán sát thương|Mất máu từ từ|defer:1 hp*:1.5
Người bảo vệ|Hồi chặn nhanh|blockCd*:0.7 hp*:1.3
Khế ước máu|Tốn máu để bắn rất nhanh|blood:10 cd*:0.2 ammo:9 boom:40 reload:0.25
Đạn khoan|Xuyên tường một đoạn|pierce:1 reload:0.25
Phản hồi phòng thủ|Chặn thêm lần thứ hai|echo:0.7 hp*:1.3 blockCd:0.25
Xung điện từ|Chặn: làm chậm quanh mình|emp:1 hp*:1.3 blockCd:0.25
Cường hóa|Chặn trúng đạn: phát sau mạnh|empower:1 blockCd:0.25
Đạn nổ|Nổ khi va chạm|boom:80 cd*:2 reload:0.25
Cầu lửa nhanh|Đạn cực nhanh|bspeed*:3.5 cd*:1.5 reload:0.25
Phi thẳng|Đạn nhanh, nạp nhanh|bspeed*:2 reload*:0.7 grav:-600
Sóng băng|Chặn: làm chậm địch gần|frost:1 hp*:1.3 blockCd:0.25
Pháo thủ thủy tinh|Sát thương x2, máu giảm nửa|dmg*:2 hp*:0.5 reload:0.25
Đạn lớn dần|Bay xa càng đau|dist:1 reload:0.25
Trường hồi phục|Chặn: tạo vùng hồi máu|healzone:1 hp*:1.3 blockCd:0.25
Đạn truy đuổi|Tự đuổi đối thủ|homing:4 dmg*:0.75 cd*:1.5 reload:0.25
Cơ thể khổng lồ|+80% máu|hp*:1.8
Hút mục tiêu|Chặn: kéo địch lại|pull:1 hp*:1.5 blockCd:0.25
Hút máu bằng đạn|Đạn hút máu|steal:0.75 hp*:1.3
Hút sinh lực|Hút máu địch ở gần|drain:8 hp*:1.25
Siêu nảy|Nảy thêm 5 lần|bounce:5 dmg*:0.85 reload:0.5
Áp đảo|Chặn: gây 15% máu tối đa|crush:0.15 hp*:1.3 blockCd:0.25
Đạn ký sinh|Gây độc và hút máu|poison:8 steal:0.5 hp*:1.25 dmg*:1.25 reload:0.25
Phượng hoàng|Hồi sinh 1 lần|revive:1 hp*:0.65
Đạn độc|Gây độc 3 giây|poison:12 ammo:-1 dmg*:1.7 reload*:0.7
Kiên trì hoàn hảo|Thêm 400 máu đầu vòng|perfect:400
Nạp đạn nhanh|Nạp nhanh hơn 70%|reload*:0.3
Đạn tốc độ cao|Đạn bay nhanh|bspeed*:2.5 reload:0.25
Khóa mục tiêu|Chặn: tự bắn địch ở gần|lock:1 hp*:1.3 blockCd:0.25
Ánh sáng bức xạ|Nạp đạn phát sóng sát thương|rad:15 hp*:1.3
Làm mới phòng thủ|Gây sát thương hồi chặn|refresh:1
Đạn điều khiển|Lái đạn bằng chuột|remote:6 bspeed*:0.6 reload:0.25
Nảy tốc độ|Nảy và bắn nhanh hơn|bounce:2 cd*:0.8 reload:0.25
Lưỡi cưa|Chặn: cưa xoay quanh mình|saws:3 hp*:1.3 blockCd:0.25
Thu thập đạn|Gây sát thương thì nạp đầy đạn|scavenge:1 reload:0.5
Lao tới|Chặn: lao tới rồi chặn tiếp|charge:1 blockCd:0.25
Lá chắn tự động|Hết đạn tự chặn|autoblock:1 reload:0.5 blockCd:0.5
Sóng xung kích|Chặn: đẩy địch ra xa|wave:1 hp*:1.5 blockCd:0.25
Phá phòng thủ|Chặn: địch gần không chặn được|silence:3 hp*:1.25 blockCd:0.25
Đạn lách|Đạn lách qua mặt đất|avoid:3 reload:0.25
Phun đạn|Bắn cực nhanh|cd*:0.1 ammo:12 dmg*:0.25 reload:0.25
Trường điện|Chặn: vùng điện gây chậm|static:1 blockCd:0.25
Đạn vững|Đạn nhanh, thêm máu|bspeed*:2 hp*:1.4 reload:0.25
Siêu tân tinh|Chặn: hút rồi làm choáng|nova:1 hp*:1.5 blockCd:0.5
Nạp chiến thuật|Chặn: nạp đầy đạn|refill:1 blockCd:0.25
Xe tăng|Máu x2, bắn chậm|hp*:2 cd*:1.25 reload:0.5
Nảy truy đuổi|Nảy xong đuổi địch|bounce:1 bhome:5 dmg*:0.8 reload:0.25
Hương vị máu|Gây sát thương được chạy nhanh|taste:0.5 steal:0.3
Dịch chuyển|Chặn: dịch về trước|tp:160 blockCd*:0.7
Đạn đẩy lùi|Hất văng đối thủ|knock:700 reload:0.25
Bom hẹn giờ|Gắn bom nổ sau nửa giây|timebomb:25 dmg*:0.85 reload:0.25
Đám mây độc|Để lại khí độc|cloud:1 cd*:1.2 reload:0.5
Nảy tăng lực|Mỗi lần nảy +80% sát thương|bounce:2 bdmg:0.8 dmg*:0.8 reload:0.5
Lên dây cót|Nhanh, mạnh, bắn chậm|bspeed*:2 dmg*:1.6 cd*:2 reload:0.5`.split('\n').map(l => {
  const [n, d, m] = l.split('|');
  return [n, d, m.split(' ').map(x => x.split(':'))];
});

const apply = (s, mods) => mods.forEach(([k, v]) => k.endsWith('*')
  ? s[k.slice(0, -1)] *= +v : s[k] = (s[k] || 0) + +v);

const LABEL = { dmg:'sát thương', hp:'máu', cd:'thời gian giữa 2 phát', reload:'thời gian nạp',
  bspeed:'tốc độ đạn', blockCd:'thời gian hồi chặn', ammo:'đạn trong băng', count:'viên mỗi phát', bounce:'lần nảy' };
// [dòng chữ, có lợi hay không]
const stats = mods => mods.flatMap(([key, v]) => {
  const mul = key.endsWith('*'), k = mul ? key.slice(0, -1) : key;
  if (!LABEL[k]) return [];
  const n = mul ? Math.round((v - 1) * 100) : +v;
  const unit = mul ? '%' : k === 'reload' || k === 'blockCd' ? (k === 'reload' ? ' giây' : '') : '';
  const value = !mul && k === 'blockCd' ? Math.round(v * 100) / 100 + ' giây' : n + unit;
  return [[(n > 0 ? '+' : '') + value + ' ' + LABEL[k], ['cd', 'reload', 'blockCd'].includes(k) ? n < 0 : n > 0]];
});

const base = () => ({ hp:100, dmg:55, cd:0.3, speed:260, jump:660, jumps:1, bounce:0, count:1,
  burst:0, spread:0.1, size:5, bspeed:1100, steal:0, blockCd:4, ammo:3, reload:2, grav:600, r:18 });

const far = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
const heal = (p, n) => { if (p.health < p.s.hp) p.health = Math.min(p.s.hp, p.health + n); };
const zone = (room, z) => room.zones.push({ life: 0.25, dps: 0, ...z });

function hurt(t, d, a) {
  if (t.inv > 0) return false;
  if (t.s.defer) t.pending += d; else t.health -= d;
  if (a) {
    heal(a, d * a.s.steal);
    if (a.s.temp) { if (a.tempT <= 0) { a.health += a.s.temp; a.tempHp = a.s.temp; } a.tempT = 3; }
    if (a.s.scavenge) { a.ammo = a.s.ammo; a.reloadT = 0; }
    if (a.s.taste) a.tasteT = 3;
    if (a.s.refresh) a.blockT -= 1;
  }
  return true;
}
function shove(p, from, power) {
  const a = Math.atan2(p.y - from.y, p.x - from.x);
  send(p.ws, { t: 'push', vx: Math.cos(a) * power, vy: Math.sin(a) * power - 200 });
}
function explode(room, x, y, r, dmg, owner) {
  const e = room.p[1 - owner];
  if (far(e, { x, y }) < r + e.s.r) hurt(e, dmg, room.p[owner]);
  zone(room, { x, y, r, o: owner });
}
function fire(room, i, angle) {
  const p = room.p[i], s = p.s, power = p.power ? 2 : 1;
  p.power = false;
  for (let n = 0; n < s.count; n++) {
    const a = angle + (n - (s.count - 1) / 2) * s.spread;
    room.bullets.push({ id: room.next = (room.next || 0) + 1, o: i, x: p.x, y: p.y,
      vx: Math.cos(a) * s.bspeed * power, vy: Math.sin(a) * s.bspeed * power,
      r: s.size, bounce: s.bounce, avoid: s.avoid || 0, homing: s.homing || 0, dmg: s.dmg * power, life: 3, age: 0 });
  }
}
function block(room, i) {
  const p = room.p[i], e = room.p[1 - i], s = p.s, near = far(p, e) < 220;
  p.inv = p.blk = 0.35;
  if (s.frost && near) e.slowT = 2.5;
  if (s.emp && near) e.slowT = 3;
  if (s.frost || s.emp || s.wave || s.pull || s.crush) zone(room, { x: p.x, y: p.y, r: 220, o: i });
  if (s.healzone) zone(room, { x: p.x, y: p.y, r: 90, o: i, life: 4, heal: 12 });
  for (let n = 0; n < (s.bombs || 0); n++) zone(room, { x: p.x + (n - 1) * 45, y: p.y, r: 14, o: i, life: 1.5, bomb: 20 });
  if (s.wave && near) shove(e, p, 900);
  if (s.pull && near) shove(e, p, -800);
  if (s.crush && near) hurt(e, e.s.hp * s.crush, p);
  if (s.lock && far(p, e) < 400) fire(room, i, Math.atan2(e.y - p.y, e.x - p.x));
  if (s.silence && near) e.mute = s.silence;
  if (s.saws) p.sawT = s.saws;
  if (s.static) zone(room, { x: p.x, y: p.y, r: 140, o: i, life: 3, dps: 12 });
  if (s.nova) zone(room, { x: p.x, y: p.y, r: 180, o: i, life: 1, nova: true });
  if (s.refill) { p.ammo = s.ammo; p.reloadT = 0; }
  if (s.tp) send(p.ws, { t: 'tp', dx: Math.cos(p.angle) * s.tp });
  if (s.charge) send(p.ws, { t: 'push', vx: Math.cos(p.angle) * 900, vy: Math.sin(p.angle) * 500 });
}

const rooms = new Map();
const send = (ws, m) => ws && ws.readyState === 1 && !(m.t === 'state' && ws.bufferedAmount > 4000)
  && ws.send(JSON.stringify(m, (k, v) => typeof v === 'number' ? Math.round(v * 100) / 100 : v));
const all = (room, m) => room.p.forEach(p => p && send(p.ws, m));

function startRound(room) {
  room.map = ((room.map ?? -1) + 1 + Math.floor(Math.random() * (MAPS.length - 1))) % MAPS.length;
  room.bullets = [];
  room.zones = [];
  room.objs = MAPS[room.map].o.map(([k, x, y, len]) => k === 'c'
    ? { x, y, w: 60, h: 60, vx: 0, vy: 0 }
    : { ax: x, ay: y, len, q: x < W / 2 ? -0.15 : 0.15, spin: 0, w: 80, h: 80, x: x - 40, y: y + len - 40 });
  room.phase = 'play';
  room.wait = 0.8;
  room.round = (room.round || 0) + 1;
  room.p.forEach((p, i) => Object.assign(p, { x: i ? 1200 : 80, y: 650, vx: 0, vy: 0,
    health: p.s.hp + (p.s.perfect || 0), ammo: p.s.ammo, reloadT: 0, burst: 0, blockT: 0, blk: 0, mute: 0, slowT: 0, stunT: 0, poisonT: 0, pending: 0, tempT: 0, tempHp: 0, tasteT: 0, sawT: 0, still: 0, echoT: 0, bombT: 0, lives: p.s.revive || 0, power: false, shot: 0, hurtT: 0, inv: 0, left: p.s.jumps, held: false }));
  all(room, { t: 'round', map: MAPS[room.map].s, n: room.round });
}

function newMatch(room) {
  room.p.forEach(p => { p.s = base(); p.score = 0; p.cards = []; });
  startRound(room);
}

function endRound(room, win) {
  const winner = room.p[win], loser = 1 - win;
  winner.score++;
  if (winner.score >= WIN) {
    room.phase = 'over';
    return all(room, { t: 'over', win, score: room.p.map(p => p.score) });
  }
  room.phase = 'pick';
  room.loser = loser;
  room.offer = [...CARDS.keys()].sort(() => Math.random() - 0.5).slice(0, 5);
  send(room.p[loser].ws, { t: 'pick', cards: room.offer.map(i => [CARDS[i][0], CARDS[i][1], stats(CARDS[i][2])]) });
  send(winner.ws, { t: 'msg', text: 'Bạn thắng vòng này. Đối thủ đang chọn thẻ...' });
}

const hitRect = (x, y, r, [a, b, w, h]) => x + r > a && x - r < a + w && y + r > b && y - r < b + h;

function update(room) {
  if (room.phase !== 'play') return;
  if (room.wait > 0) { room.wait -= DT; return; }
  const map = MAPS[room.map].s;

  room.objs.forEach(o => {
    const push = room.p.reduce((sum, p) => {
      const r = p.s.r + 10, k = p.input;
      if (!hitRect(p.x, p.y, r, [o.x, o.y, o.w, o.h]) || p.y < o.y) return sum;
      return sum + (k.right && p.x < o.x + o.w / 2 ? 1 : 0) - (k.left && p.x > o.x + o.w / 2 ? 1 : 0);
    }, 0);
    if (o.len) {
      for (const p of room.p) {
        if (!hitRect(p.x, p.y, p.s.r + 10, [o.x, o.y, o.w, o.h])) { p.touch = p.touch === o ? null : p.touch; continue; }
        const side = p.x < o.x + o.w / 2 ? 1 : -1, k = p.input;
        if (p.touch !== o && o.spin * side < 0) o.spin *= -0.4;
        if (p.touch !== o && (side > 0 ? k.right : k.left || k.jump) && o.spin * side < 0.4) o.spin = side * 0.4;
        if ((side > 0 ? k.right : k.left) && o.spin * side < 0.6) o.spin += side * DT;
        p.touch = o;
      }
      o.spin -= 1500 / o.len * Math.sin(o.q) * DT;
      o.spin *= 0.992;
      o.q = Math.max(-1.3, Math.min(1.3, o.q + o.spin * DT));
      o.x = o.ax + Math.sin(o.q) * o.len - o.w / 2;
      o.y = o.ay + Math.cos(o.q) * o.len - o.h / 2;
      return;
    }
    const i = room.objs.indexOf(o);
    const pushed = room.p.find(p => p.input.rd === room.round && p.input.push === i);
    if (pushed) o.vx = pushed.input.side > 0 ? 270 : -270;
    if (!pushed) o.vx *= 0.9; o.vy += 1500 * DT;
    const hit = b => !b[4] && o.x < b[0] + b[2] && o.x + o.w > b[0] && o.y < b[1] + b[3] && o.y + o.h > b[1];
    const ox = o.x;
    const solids = map.concat(room.objs.filter(x => x !== o).map(x => [x.x, x.y, x.w, x.h]));
    o.x = Math.max(0, Math.min(W - o.w, o.x + o.vx * DT));
    if (solids.some(hit)) { o.x = ox; o.vx = 0; }
    o.y += o.vy * DT;
    const floor = solids.find(hit);
    if (floor) { o.y = o.vy > 0 ? floor[1] - o.h : floor[1] + floor[3]; o.vy = 0; }
  });

  room.objs.forEach((a, i) => room.objs.slice(i + 1).forEach(b => {
    const px = Math.min(a.x + a.w - b.x, b.x + b.w - a.x), py = Math.min(a.y + a.h - b.y, b.y + b.h - a.y);
    if (px <= 0 || py <= 0) return;
    const [m, other] = b.len ? [a, b] : [b, a];
    if (m.len) { a.spin *= -0.5; b.spin *= -0.5; return; }
    if (px < py) { m.x += m.x < other.x ? -px : px; m.vx = 0; }
    else { m.y += m.y < other.y ? -py : py; m.vy = 0; }
  }));

  room.p.forEach((p, i) => {
    const s = p.s, k = p.input, e = room.p[1 - i], d = far(p, e);
    for (const key of ['shot', 'inv', 'blk', 'blockT', 'mute', 'slowT', 'stunT', 'tasteT']) p[key] -= DT;
    if (k.rd === room.round && Number.isFinite(k.x) && Number.isFinite(k.y)) {
      p.x = Math.max(s.r, Math.min(W - s.r, k.x));
      p.y = k.y;
    }
    p.hurtT -= DT;
    if (p.y > H && p.hurtT <= 0) { p.hurtT = 0.7; p.health -= s.hp * 0.3; send(p.ws, { t: 'push', vx: 0, vy: -1300 }); }
    for (const b of map) {
      if (b[4] !== 2 || p.hurtT > 0) continue;
      const c = { x: b[0] + b[2] / 2, y: b[1] + b[3] / 2 };
      if (far(p, c) < s.r + b[2] / 2 + 4) { p.hurtT = 0.5; p.health -= s.hp * 0.2; shove(p, c, 850); }
    }
    p.angle = Math.atan2(k.my - p.y, k.mx - p.x) || 0;

    if (k.block && p.blockT <= 0 && p.mute <= 0 && p.stunT <= 0) {
      p.blockT = s.blockCd; block(room, i);
      if (s.echo || s.charge) p.echoT = s.echo || 0.3;
    }
    if (p.echoT > 0 && (p.echoT -= DT) <= 0) p.inv = p.blk = 0.35;

    if (p.reloadT > 0 && (p.reloadT -= DT) <= 0) p.ammo = s.ammo;
    if (p.stunT <= 0 && p.reloadT <= 0) {
      const again = p.burst > 0 && p.shot <= 0;
      if (again || (k.fire && p.shot <= 0 && p.burst <= 0)) {
        if (again) p.burst--; else { p.burst = s.burst; p.ammo--; if (s.blood) p.health = Math.max(1, p.health - s.blood); }
        p.shot = p.burst > 0 ? 0.08 : s.cd;
        fire(room, i, p.angle);
        if (p.ammo <= 0 && p.burst <= 0) {
          p.reloadT = s.reload;
          if (s.rad) explode(room, p.x, p.y, 170, s.rad, i);
          if (s.autoblock && p.mute <= 0) block(room, i);
        }
      }
    }

    if (s.cold && d < 200) e.slowT = Math.max(e.slowT, 0.1);
    if (s.elec && d < 140 && hurt(e, s.elec * DT)) e.slowT = Math.max(e.slowT, 0.1);
    if (s.drain && d < 130 && hurt(e, s.drain * DT)) heal(p, s.drain * DT);
    if (p.sawT > 0) { p.sawT -= DT; if (d < 75 + e.s.r) hurt(e, 35 * DT, p); }
    p.still = k.left || k.right || k.jump ? 0 : p.still + DT;
    if (s.shadow && p.still > 1.5) { p.still = 0; p.inv = p.blk = 0.6; explode(room, p.x, p.y, 150, 15, i); }
    if (p.poisonT > 0) { p.poisonT -= DT; p.health -= p.poisonDps * DT; }
    if (p.pending > 0) { const n = Math.min(p.pending, (p.pending / 4 + 3) * DT); p.pending -= n; p.health -= n; }
    if (p.tempT > 0 && (p.tempT -= DT) <= 0) { p.health = Math.max(1, p.health - p.tempHp); p.tempHp = 0; }
    if (p.bombT > 0 && (p.bombT -= DT) <= 0) { hurt(p, p.bombDmg, e); zone(room, { x: p.x, y: p.y, r: 70, o: 1 - i }); }

    const toward = (k.right && e.x > p.x) || (k.left && e.x < p.x);
    p.sp = p.stunT > 0 ? 0 : s.speed * (p.slowT > 0 ? 0.5 : 1) * (p.tasteT > 0 ? 1 + s.taste : 1) * (toward ? 1 + (s.chase || 0) : 1);
  });

  room.zones = room.zones.filter(z => {
    z.life -= DT;
    const p = room.p[z.o], e = room.p[1 - z.o], touch = far(e, z) < z.r + e.s.r;
    if (z.heal && far(p, z) < z.r) heal(p, z.heal * DT);
    if (z.dps && touch && hurt(e, z.dps * DT)) e.slowT = 0.2;
    if (z.bomb && (touch || z.life <= 0)) { explode(room, z.x, z.y, 70, z.bomb, z.o); return false; }
    if (z.nova) {
      if (touch) shove(e, z, -250);
      if (z.life <= 0 && touch) e.stunT = 1;
    }
    return z.life > 0;
  });

  room.bullets = room.bullets.filter(b => {
    const owner = room.p[b.o], enemy = room.p[1 - b.o], s = owner.s;
    b.life -= DT; b.age += DT;
    b.vy += s.grav * DT;
    if (s.remote) {
      const v = Math.hypot(b.vx, b.vy), a = Math.atan2(owner.input.my - b.y, owner.input.mx - b.x) || 0;
      b.vx += (Math.cos(a) * v - b.vx) * s.remote * DT; b.vy += (Math.sin(a) * v - b.vy) * s.remote * DT - s.grav * DT;
    }
    if (b.homing && b.age > 0.1) {
      const v = Math.hypot(b.vx, b.vy), now = Math.atan2(b.vy, b.vx), want = Math.atan2(enemy.y - b.y, enemy.x - b.x);
      const turn = Math.atan2(Math.sin(want - now), Math.cos(want - now));
      const a = now + Math.max(-b.homing * DT, Math.min(b.homing * DT, turn));
      b.vx = Math.cos(a) * v; b.vy = Math.sin(a) * v;
    }
    const end = () => {
      if (s.boom) explode(room, b.x, b.y, s.boom, b.dmg * 0.6, b.o);
      if (s.cloud) zone(room, { x: b.x, y: b.y, r: 60, o: b.o, life: 3, dps: 8 });
      return false;
    };
    for (let n = 0; n < 4; n++) {
      const ox = b.x, oy = b.y;
      b.x += b.vx * DT / 4; b.y += b.vy * DT / 4;
      const obj = !(s.pierce && b.age < 0.3) && room.objs.find(o => hitRect(b.x, b.y, b.r, [o.x, o.y, o.w, o.h]));
      if (obj) {
        if (obj.len) obj.spin += b.vx * b.dmg * 0.000008;
        else obj.vx += b.vx * b.dmg * 0.004;
        return end();
      }
      for (const o of room.objs) {
        if (!o.len || b.cutDone) continue;
        const ex = o.x + o.w / 2, dx = ex - o.ax, dy = o.y - o.ay;
        const t = Math.max(0, Math.min(1, ((b.x - o.ax) * dx + (b.y - o.ay) * dy) / (dx * dx + dy * dy)));
        if (Math.hypot(b.x - o.ax - dx * t, b.y - o.ay - dy * t) > b.r + 3) continue;
        b.cutDone = true;
        o.hits = (o.hits || 0) + 1;
        if (o.hits >= 2) { o.vx = o.spin * o.len * Math.cos(o.q); o.vy = 0; o.len = 0; delete o.ax; delete o.ay; }
        return end();
      }
      const wall = !(s.pierce && b.age < 0.3) && map.find(m => hitRect(b.x, b.y, b.r, m));
      if (wall) {
        if (b.avoid > 0 && b.vy > 0) { b.avoid--; b.vy = -Math.abs(b.vy); }
        else if (b.bounce-- > 0) {
          if (hitRect(ox, b.y, b.r, wall)) b.vy *= -1; else b.vx *= -1;
          b.dmg *= 1 + (s.bdmg || 0); if (s.bhome) b.homing = s.bhome;
        } else return end();
        b.x = ox; b.y = oy;
      }
      if (far(b, enemy) < b.r + enemy.s.r) {
        if (enemy.blk > 0) { if (enemy.s.empower) enemy.power = true; return false; }
        if (enemy.inv > 0) continue;
        hurt(enemy, b.dmg * (s.dist ? 1 + Math.min(1, b.age * 1.5) : 1), owner);
        if (s.slow) enemy.slowT = s.slow;
        if (s.stun) enemy.stunT = s.stun;
        if (s.poison) { enemy.poisonT = 3; enemy.poisonDps = s.poison; }
        if (s.timebomb) { enemy.bombT = 0.5; enemy.bombDmg = s.timebomb; }
        if (s.knock) shove(enemy, { x: b.x - b.vx, y: b.y - b.vy }, s.knock);
        return end();
      }
    }
    return b.life > 0 && b.x > -50 && b.x < W + 50 && b.y < H + 50;
  });

  room.p.forEach(p => {
    if (p.health <= 0 && p.lives > 0) { p.lives--; p.health = p.s.hp * 0.5; p.inv = 1; }
  });
  const dead = room.p.findIndex(p => p.health <= 0);
  if (dead >= 0) endRound(room, 1 - dead);
}

const server = http.createServer((req, res) => {
  res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8' });
  fs.createReadStream(path.join(__dirname, 'index.html')).pipe(res);
});

new WebSocketServer({ server, maxPayload: 1024 }).on('connection', ws => {
  let room, me;
  ws.on('error', () => {});
  ws.on('message', raw => {
    let m;
    try { m = JSON.parse(raw); } catch { return; }
    if (!m) return;
    if (m.t === 'join' && !room) {
      const code = String(m.room).slice(0, 12);
      const r = rooms.get(code) || { code, p: [null, null], phase: 'wait' };
      const slot = r.p.indexOf(null);
      if (slot < 0) return send(ws, { t: 'msg', text: 'Phòng đã đủ người.' });
      room = r; rooms.set(code, r);
      me = r.p[slot] = { ws, input: {} };
      send(ws, { t: 'you', id: slot });
      if (r.p[0] && r.p[1]) newMatch(r);
      else send(ws, { t: 'msg', text: 'Đang chờ bạn vào cùng mã phòng...' });
    }
    if (!me) return;
    if (m.t === 'ping') send(ws, { t: 'pong', at: m.at, v: 22 });
    if (m.t === 'input') me.input = m;
    if (m.t === 'pick' && room.phase === 'pick' && room.p[room.loser] === me) {
      const id = room.offer[m.i];
      if (id === undefined) return;
      apply(me.s, CARDS[id][2]);
      me.s.ammo = Math.max(1, me.s.ammo);
      me.cards.push(CARDS[id][0]);
      startRound(room);
    }
    if (m.t === 'again' && room.phase === 'over') newMatch(room);
  });
  ws.on('close', () => {
    if (!room) return;
    room.p[room.p.indexOf(me)] = null;
    room.phase = 'wait';
    all(room, { t: 'msg', text: 'Đối thủ đã thoát. Đang chờ người mới...' });
    if (!room.p[0] && !room.p[1]) rooms.delete(room.code);
  });
});

let frame = 0;
setInterval(() => {
  frame++;
  for (const room of rooms.values()) {
    update(room);
    if (room.phase === 'play' && frame % 2 === 0) all(room, { t: 'state',
      p: room.p.map(p => ({ x: p.x, y: p.y, a: p.angle || 0, r: p.s.r, hp: p.health,
        max: p.s.hp, inv: p.inv > 0, sp: p.sp, jp: p.stunT > 0 ? 0 : p.s.jump, blk: p.blk > 0, saw: p.sawT > 0, ammo: p.reloadT > 0 ? 0 : p.ammo, jn: p.s.jumps, dc: p.s.dashCd, score: p.score, cards: p.cards })),
      b: room.bullets.map(b => [b.x, b.y, b.r, b.o, b.vx, b.vy, b.id]),
      z: room.zones.map(z => [z.x, z.y, z.r, z.o, z.heal ? 1 : z.dps ? 2 : 0]),
      o: room.objs.map(o => [o.x, o.y, o.w, o.h, o.ax, o.ay]) });
  }
}, 1000 * DT);

server.listen(process.env.PORT || 3000, () => console.log('Mở http://localhost:3000'));
