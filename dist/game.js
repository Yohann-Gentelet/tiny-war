export const W = 48, H = 70, CASTLE_Z = H/2-4;
export const DEPLOY_LINE = H/6;
export const soldier = {hp:20, attack:4, speed:2.1, range:1.05, interval:.85, training:10, batch:4};
export const archer = {hp:12, attack:3, speed:1.9, range:5, interval:1.2, training:12, batch:2};
export const cavalry = {hp:26, attack:4, archerBonus:2, speed:4.2, range:1.35, interval:.9, training:15, batch:1};
export const troops = {soldier, archer, cavalry};

const castleBow = {range:7, damage:4, interval:1.5};
export const CASTLE_HP = 1000;
export const UPGRADE_DAMAGE = 200;
export function squadSize(type, level) {
  return 5 * (troops[type].batch + level - 1);
}
export const MAX_LEVEL = 3;
function newHouse() {
  return {level:1, stock:[], progress:0};
}
export function create() {
  const village = () => Object.fromEntries(Object.keys(troops).map(type=>[type,newHouse()]));
  return {time:0, hp:[CASTLE_HP,CASTLE_HP], upgradeDamage:[0,0], castleReady:[0,0], villages:[village(),village()], units:[], arrows:[], serial:0, winner:null};
}
export function upgrade(s,team,type) {
  if (s.winner!==null || ![0,1].includes(team) || !Object.hasOwn(troops,type)) return false;
  const house=s.villages[team][type];
  if (house.level>=MAX_LEVEL || s.upgradeDamage[team]<UPGRADE_DAMAGE) return false;
  house.level++;
  s.upgradeDamage[team]=0;
  return true;
}
export function openGround(team,x,z) {
  return Number.isFinite(x) && Number.isFinite(z) && Math.abs(x)<=W/2 && Math.abs(z)<=H/2
    && (team===0 ? z>=DEPLOY_LINE : z<=-DEPLOY_LINE) && !(Math.abs(x)<2.5 && Math.abs(Math.abs(z)-CASTLE_Z)<2.1);
}
export function deploy(s,team,x,z,type='soldier') {
  if (s.winner!==null || ![0,1].includes(team) || !Object.hasOwn(troops,type) || !openGround(team,x,z)) return false;
  const house=s.villages[team][type], count=house.stock[0];
  if (!count) return false;
  const cols=Math.ceil(Math.sqrt(count)), rows=Math.ceil(count/cols);
  const colMargin=(cols-1)*.95/2;
  const cx=Math.max(-W/2+colMargin,Math.min(W/2-colMargin,x));
  const rowMargin=(rows-1)*.95/2;
  const depth=Math.max(DEPLOY_LINE+rowMargin,Math.min(H/2-rowMargin,Math.abs(z)));
  const positions=[];
  for (let i=0;i<count;i++) {
    const row=Math.floor(i/cols), rowSize=Math.min(cols,count-row*cols);
    const px=cx+(i%cols-(rowSize-1)/2)*.95;
    let pz=(depth+(row-(rows-1)/2)*.95)*(team===0?1:-1);
    if (!openGround(team,px,pz)) pz=(CASTLE_Z-2.2-row*.95)*(team===0?1:-1);
    positions.push([px,pz]);
  }
  house.stock.shift();
  for (const [px,pz] of positions) s.units.push({id:++s.serial,type,team,x:px,z:pz,hp:troops[type].hp,hit:0,heading:team?0:Math.PI});
  return true;
}
function fireArrow(s,team,target,x,z,toX,toZ,damage,height=1) {
  const flight=Math.max(.18,Math.hypot(toX-x,toZ-z)/14);
  s.arrows.push({id:++s.serial,team,target,x,z,toX,toZ,damage,height,start:s.time,end:s.time+flight});
}

function defendCastles(s) {
  for (const team of [0,1]) {
    if (s.time+1e-8<s.castleReady[team] || s.hp[team]<=0) continue;
    const z=team===0?CASTLE_Z:-CASTLE_Z;
    let target=null, nearest=castleBow.range**2;
    for (const unit of s.units) {
      if (unit.team===team) continue;
      const distance=unit.x**2+(unit.z-z)**2;
      if (distance<=nearest) {target=unit;nearest=distance;}
    }
    if (!target) continue;
    const towerX=target.x<0?-1.9:1.9;
    const towerZ=z+(target.z<z?-1.05:1.05);
    fireArrow(s,team,target.id,towerX,towerZ,target.x,target.z,castleBow.damage,3.3);
    s.castleReady[team]=s.time+castleBow.interval;
  }
}

export function step(s, dt) {
  if (s.winner!==null) return;
  s.time += dt;
  for (const village of s.villages) for (const [type,house] of Object.entries(village)) {
    const duration=troops[type].training;
    house.progress+=dt;
    while (house.progress+1e-8>=duration) {
      house.stock.push(squadSize(type,house.level));
      house.progress=Math.max(0,house.progress-duration);
    }
  }
  defendCastles(s);
  const damage = new Map(), bases = [0,0];
  function strike(target, enemy, amount) {
    if (target===null) bases[enemy] += amount;
    else damage.set(target,(damage.get(target)||0)+amount);
  }
  for (const u of s.units) {
    const stats = troops[u.type ?? 'soldier'];
    let foe=null, best=36, nearestArcher=null, archerDistance=36;
    for (const v of s.units) {
      if (u.team===v.team) continue;
      const d=(u.x-v.x)**2+(u.z-v.z)**2;
      if (u.type==='cavalry' && v.type==='archer' && d<archerDistance) {nearestArcher=v; archerDistance=d;}
      if (d<best) {best=d; foe=v;}
    }
    // A rider can pursue a bowman until another enemy engages it in melee.
    if (nearestArcher && best>stats.range**2) foe=nearestArcher;
    const enemy=1-u.team, x=foe?.x??0, z=foe?.z??(enemy===0?CASTLE_Z:-CASTLE_Z);
    const dx=x-u.x, dz=z-u.z, distance=Math.hypot(dx,dz);
    const reach=stats.range+(foe?0:.95);
    u.heading=Math.atan2(dx,dz);
    u.hit=Math.max(0,u.hit-dt);
    if (distance>reach+1e-7) {
      const move=Math.min(dt*stats.speed,distance-reach);
      u.x+=dx/distance*move;
      u.z+=dz/distance*move;
    } else if (u.hit===0) {
      u.hit=stats.interval;
      if (u.type==='archer') {
        fireArrow(s,u.team,foe?.id??null,u.x,u.z,x,z,archer.attack);
      } else {
        const bonus=u.type==='cavalry' && foe?.type==='archer' ? cavalry.archerBonus : 0;
        strike(foe?.id??null,enemy,stats.attack+bonus);
      }
    }
  }
  s.arrows=s.arrows.filter(arrow=>{
    if (s.time<arrow.end) return true;
    strike(arrow.target,1-arrow.team,arrow.damage);
    return false;
  });
  const dealt = [0,0];
  for (const u of s.units) {
    const loss=Math.min(u.hp,damage.get(u.id)||0);
    u.hp-=loss;
    dealt[1-u.team]+=loss;
  }
  for (const team of [0,1]) {
    const enemy=1-team;
    dealt[team]+=Math.min(s.hp[enemy],bases[enemy]);
    s.upgradeDamage[team]=Math.min(UPGRADE_DAMAGE,s.upgradeDamage[team]+dealt[team]);
  }
  s.units=s.units.filter(u=>u.hp>0);
  s.hp=s.hp.map((v,i)=>Math.max(0,v-bases[i]));
  if (s.hp.includes(0)) s.winner=s.hp.every(v=>v===0)?2:(s.hp[0]===0?1:0);
}
