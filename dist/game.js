export const W = 64, H = 120, CASTLE_Z = H/2-4;
export const CASTLE_WIDTH = 5.4, CASTLE_DEPTH = 3.7;
export const DEPLOY_LINE = H/6;
export const soldier = {hp:20, attack:4, speed:2.1, range:1.05, interval:.85, training:15, batch:4, radius:.52};
export const archer = {hp:12, attack:3, speed:1.9, range:10, holdRange:16, interval:1.2, training:18, batch:2, radius:.50};
export const cavalry = {hp:26, attack:4, archerBonus:2, speed:4.2, range:1.35, interval:.9, training:23, batch:1, radius:.74};
export const troops = {soldier, archer, cavalry};

const castleHalfWidth = CASTLE_WIDTH/2, castleHalfDepth = CASTLE_DEPTH/2;
const castleCenters = [CASTLE_Z,-CASTLE_Z];
const clamp = (value,min,max) => Math.max(min,Math.min(max,value));
const radiusOf = unit => troops[unit.type??'soldier'].radius;

const castleBow = {range:7, damage:4, interval:1.5};
const archerAccuracy = {guaranteedRange:5, falloffPerTile:.04, cavalryFalloffPerTile:.06};
export const CASTLE_HP = 1000;
const BASE_UPGRADE_DAMAGE = 600;
const UPGRADE_DAMAGE_PER_LEVEL = 50;
export const MAX_LEVEL = 10;
export const UPGRADE_LIMIT = Math.floor(Object.keys(troops).length*MAX_LEVEL*2/3);

const upgrades = {
  soldier: {training:.25, attack:.1, resistance:.027},
  archer: {training:.6, attack:.28, resistance:.018, range:.3},
  cavalry: {training:.8, attack:.5, resistance:.024}
};

const troopLevels = Object.fromEntries(Object.entries(troops).map(([type,base])=>{
  const gain=upgrades[type];
  return [type,Array.from({length:MAX_LEVEL},(_,rank)=>{
    const rangeGain=rank*(gain.range??0);
    return {
      ...base,
      size:base.batch*5+rank,
      training:base.training-rank*gain.training,
      attack:base.attack+rank*gain.attack,
      resistance:rank*gain.resistance,
      range:base.range+rangeGain,
      holdRange:type==='archer'?base.holdRange+rangeGain:undefined
    };
  })];
}));

export function troopStats(type,level=1) {
  return troopLevels[type][level-1];
}

export function squadSize(type,level) {
  return troopStats(type,level).size;
}

export function squadCount(squad) {
  return typeof squad==='number' ? squad : squad?.count??0;
}

function newHouse() {
  return {level:0, stock:[], progress:0};
}
export function create() {
  const village = () => Object.fromEntries(Object.keys(troops).map(type=>[type,newHouse()]));
  return {time:0, hp:[CASTLE_HP,CASTLE_HP], upgradeCharge:[BASE_UPGRADE_DAMAGE,BASE_UPGRADE_DAMAGE], castleReady:[0,0], villages:[village(),village()], units:[], arrows:[], serial:0, winner:null};
}
export function upgradesRemaining(s,team) {
  const spent=Object.values(s.villages[team]).reduce((total,house)=>total+house.level,0);
  return Math.max(0,UPGRADE_LIMIT-spent);
}
export function upgradeCost(upgradesLeft) {
  if (upgradesLeft===0) return 0;
  return BASE_UPGRADE_DAMAGE+(UPGRADE_LIMIT-upgradesLeft)*UPGRADE_DAMAGE_PER_LEVEL;
}
export function upgrade(s,team,type) {
  if (s.winner!==null || ![0,1].includes(team) || !Object.hasOwn(troops,type)) return false;
  const house=s.villages[team][type];
  const cost=upgradeCost(upgradesRemaining(s,team));
  if (house.level>=MAX_LEVEL || cost===0 || s.upgradeCharge[team]<cost) return false;
  if (house.level>0) {
    house.progress*=troopStats(type,house.level+1).training/troopStats(type,house.level).training;
  }
  house.level++;
  s.upgradeCharge[team]=0;
  return true;
}
export function openGround(team,x,z) {
  return Number.isFinite(x) && Number.isFinite(z) && Math.abs(x)<=W/2 && Math.abs(z)<=H/2
    && (team===0 ? z>=DEPLOY_LINE : z<=-DEPLOY_LINE) && !insideCastle(x,z,0);
}
function insideCastle(x,z,radius) {
  const center=castleCenters[z<0?1:0], halfDepth=castleHalfDepth+radius;
  return Math.abs(x)<castleHalfWidth+radius && z>center-halfDepth && z<center+halfDepth;
}
function overlapsUnit(x,z,radius,unit) {
  const clearance=radius+radiusOf(unit);
  return (x-unit.x)**2+(z-unit.z)**2<clearance**2;
}
export function deploy(s,team,x,z,type='soldier',hold=false) {
  if (s.winner!==null || ![0,1].includes(team) || !Object.hasOwn(troops,type) || !openGround(team,x,z)) return false;
  const house=s.villages[team][type], count=squadCount(house.stock[0]);
  if (house.level===0 || !count) return false;
  const {radius}=troops[type], spacing=2*radius+.12, side=team===0?1:-1;
  const cols=Math.ceil(Math.sqrt(count)), rows=Math.ceil(count/cols);
  const colMargin=(cols-1)*spacing/2, rowMargin=(rows-1)*spacing/2;
  const cx=clamp(x,-W/2+radius+colMargin,W/2-radius-colMargin);
  const depth=clamp(Math.abs(z),DEPLOY_LINE+radius+rowMargin,H/2-radius-rowMargin);
  const positions=[];
  function tryPlace(px,pDepth) {
    if (positions.length===count || Math.abs(px)>W/2-radius || pDepth<DEPLOY_LINE+radius || pDepth>H/2-radius) return;
    const pz=pDepth*side;
    if (insideCastle(px,pz,radius) || s.units.some(u=>overlapsUnit(px,pz,radius,u))
      || positions.some(u=>overlapsUnit(px,pz,radius,u))) return;
    positions.push({x:px,z:pz,type});
  }
  for (let i=0;i<count;i++) {
    const row=Math.floor(i/cols), rowSize=Math.min(cols,count-row*cols);
    tryPlace(cx+(i%cols-(rowSize-1)/2)*spacing,depth+(row-(rows-1)/2)*spacing);
  }
  // Fill blocked formation slots on nearby open ground before spending the squad.
  tryPlace(cx,depth);
  const maxRing=Math.ceil(W/spacing);
  for (let ring=1;positions.length<count && ring<=maxRing;ring++) {
    for (let offset=-ring;offset<=ring;offset++) {
      tryPlace(cx+offset*spacing,depth-ring*spacing);
      tryPlace(cx+offset*spacing,depth+ring*spacing);
    }
    for (let offset=1-ring;offset<ring;offset++) {
      tryPlace(cx-ring*spacing,depth+offset*spacing);
      tryPlace(cx+ring*spacing,depth+offset*spacing);
    }
  }
  if (positions.length<count) return false;
  house.stock.shift();
  const holding=type==='archer' && hold===true;
  for (const {x:px,z:pz} of positions) s.units.push({id:++s.serial,type,level:house.level,team,x:px,z:pz,hp:troops[type].hp,hit:0,heading:team?0:Math.PI,hold:holding});
  return true;
}

function keepOnGround(unit) {
  const radius=radiusOf(unit);
  unit.x=clamp(unit.x,-W/2+radius,W/2-radius);
  unit.z=clamp(unit.z,-H/2+radius,H/2-radius);
  if (!insideCastle(unit.x,unit.z,radius)) return;
  const center=castleCenters[unit.z<0?1:0];
  const sideX=(castleHalfWidth+radius)*(unit.x<0?-1:1);
  const sideZ=center+(castleHalfDepth+radius)*(unit.z<center?-1:1);
  if (Math.abs(sideX-unit.x)<Math.abs(sideZ-unit.z)) unit.x=sideX;
  else unit.z=sideZ;
}

function crossesCastle(x,z,toX,toZ,halfWidth,minZ,maxZ) {
  let enter=0, leave=1;
  for (const [from,to,min,max] of [[x,toX,-halfWidth,halfWidth],[z,toZ,minZ,maxZ]]) {
    if (from===to) {
      if (from<=min || from>=max) return false;
      continue;
    }
    const a=(min-from)/(to-from), b=(max-from)/(to-from);
    enter=Math.max(enter,Math.min(a,b));
    leave=Math.min(leave,Math.max(a,b));
    if (enter>=leave-1e-8) return false;
  }
  return true;
}

function castleDetour(unit,x,z,targetCastle) {
  const radius=radiusOf(unit), halfWidth=castleHalfWidth+radius, halfDepth=castleHalfDepth+radius;
  for (const [team,center] of castleCenters.entries()) {
    const minZ=center-halfDepth, maxZ=center+halfDepth;
    if (team===targetCastle || Math.min(unit.z,z)>=maxZ || Math.max(unit.z,z)<=minZ
      || Math.min(unit.x,x)>=halfWidth || Math.max(unit.x,x)<=-halfWidth) continue;
    if (!crossesCastle(unit.x,unit.z,x,z,halfWidth,minZ,maxZ)) continue;
    const corners=[[-halfWidth,minZ],[halfWidth,minZ],[halfWidth,maxZ],[-halfWidth,maxZ]];
    let waypoint=null, shortest=Infinity;
    for (const [entryX,entryZ] of corners) {
      const approach=Math.hypot(entryX-unit.x,entryZ-unit.z);
      if (approach<1e-8 || crossesCastle(unit.x,unit.z,entryX,entryZ,halfWidth,minZ,maxZ)) continue;
      for (const [exitX,exitZ] of corners) {
        if (crossesCastle(exitX,exitZ,x,z,halfWidth,minZ,maxZ)) continue;
        const around=Math.abs(exitX-entryX)+Math.abs(exitZ-entryZ);
        const length=approach+around+Math.hypot(x-exitX,z-exitZ);
        if (length<shortest) {
          waypoint=[entryX,entryZ];
          shortest=length;
        }
      }
    }
    if (waypoint) return waypoint;
  }
  return null;
}

function separateUnits(units) {
  for (const unit of units) keepOnGround(unit);
  const cellSize=3, columns=Math.ceil(W/cellSize)+1;
  const cellX=x=>Math.floor((x+W/2)/cellSize);
  const cellZ=z=>Math.floor((z+H/2)/cellSize);
  for (let pass=0;pass<6;pass++) {
    const cells=new Map();
    let overlap=false;
    for (const unit of units) {
      const column=cellX(unit.x), row=cellZ(unit.z), radius=radiusOf(unit);
      for (let r=row-1;r<=row+1;r++) for (let c=column-1;c<=column+1;c++) {
        const nearby=cells.get(r*columns+c);
        if (!nearby) continue;
        for (const other of nearby) {
          let dx=unit.x-other.x, dz=unit.z-other.z;
          const clearance=radius+radiusOf(other);
          const distanceSq=dx*dx+dz*dz;
          if (distanceSq>=(clearance-1e-6)**2) continue;
          const distance=Math.sqrt(distanceSq);
          if (distance<1e-8) {
            const angle=(unit.id+other.id)*2.4;
            dx=Math.cos(angle);
            dz=Math.sin(angle);
          } else {
            dx/=distance;
            dz/=distance;
          }
          // A holding archer yields only to another holding archer.
          const holding=unit.hold===true, otherHolding=other.hold===true;
          const share=holding===otherHolding ? .5 : holding ? 0 : 1;
          const correction=clearance-distance;
          unit.x+=dx*correction*share;
          unit.z+=dz*correction*share;
          other.x-=dx*correction*(1-share);
          other.z-=dz*correction*(1-share);
          overlap=true;
        }
      }
      const key=cellZ(unit.z)*columns+cellX(unit.x);
      const cell=cells.get(key);
      if (cell) cell.push(unit);
      else cells.set(key,[unit]);
    }
    if (!overlap) break;
    for (const unit of units) keepOnGround(unit);
  }
}

function fireArrow(s,team,target,x,z,toX,toZ,damage,{height=1,missed=false}={}) {
  if (missed) {
    const dx=toX-x, dz=toZ-z;
    const offset=(Math.random()<.5 ? -2 : 2)/Math.hypot(dx,dz);
    toX+=dz*offset;
    toZ-=dx*offset;
  }
  const flight=Math.max(.18,Math.hypot(toX-x,toZ-z)/14);
  s.arrows.push({id:++s.serial,team,target,x,z,toX,toZ,damage,height,missed,start:s.time,end:s.time+flight});
}

function defendCastles(s) {
  for (const team of [0,1]) {
    if (s.time+1e-8<s.castleReady[team] || s.hp[team]<=0) continue;
    const z=castleCenters[team];
    let target=null, nearest=castleBow.range**2;
    for (const unit of s.units) {
      if (unit.team===team) continue;
      const distance=unit.x**2+(unit.z-z)**2;
      if (distance<=nearest) {target=unit;nearest=distance;}
    }
    if (!target) continue;
    const towerX=target.x<0?-1.9:1.9;
    const towerZ=z+(target.z<z?-1.05:1.05);
    fireArrow(s,team,target.id,towerX,towerZ,target.x,target.z,castleBow.damage,{height:3.3});
    s.castleReady[team]=s.time+castleBow.interval;
  }
}

export function step(s, dt) {
  if (s.winner!==null) return;
  s.time += dt;
  for (const village of s.villages) for (const [type,house] of Object.entries(village)) {
    if (house.level===0) continue;
    const {size,training}=troopStats(type,house.level);
    house.progress+=dt;
    while (house.progress+1e-8>=training) {
      house.progress=Math.max(0,house.progress-training);
      house.stock.push({count:size,trainedAt:s.time-house.progress});
    }
  }
  defendCastles(s);
  const damage = new Map(), bases = [0,0];
  function strike(target, enemy, amount) {
    if (target===null) bases[enemy] += amount;
    else damage.set(target,(damage.get(target)||0)+amount);
  }
  for (const u of s.units) {
    const stats = troopStats(u.type??'soldier',u.level);
    const holding=u.type==='archer' && u.hold===true;
    const range=holding ? stats.holdRange : stats.range;
    let foe=null, best=(holding ? range+1e-7 : Math.max(6,range+1e-7))**2, nearestArcher=null, archerDistance=36;
    for (const v of s.units) {
      if (u.team===v.team) continue;
      const d=(u.x-v.x)**2+(u.z-v.z)**2;
      if (u.type==='cavalry' && v.type==='archer' && d<archerDistance) {nearestArcher=v; archerDistance=d;}
      if (d<best) {best=d; foe=v;}
    }
    // A rider can pursue a bowman until another enemy engages it in melee.
    if (nearestArcher && best>stats.range**2) foe=nearestArcher;
    const enemy=1-u.team, center=castleCenters[enemy];
    const x=foe?.x??clamp(u.x,-castleHalfWidth,castleHalfWidth);
    const z=foe?.z??clamp(u.z,center-castleHalfDepth,center+castleHalfDepth);
    const dx=x-u.x, dz=z-u.z, distance=Math.hypot(dx,dz);
    const reach=foe ? Math.max(range,stats.radius+radiusOf(foe)+.08) : range;
    u.heading=Math.atan2(dx,dz);
    u.hit=Math.max(0,u.hit-dt);
    if (distance>reach+1e-7) {
      if (holding) continue;
      const waypoint=castleDetour(u,x,z,foe ? null : enemy);
      if (waypoint) {
        const wx=waypoint[0]-u.x, wz=waypoint[1]-u.z;
        const fraction=Math.min(1,dt*stats.speed/Math.hypot(wx,wz));
        u.heading=Math.atan2(wx,wz);
        u.x=waypoint[0]-wx*(1-fraction);
        u.z=waypoint[1]-wz*(1-fraction);
      } else {
        const move=Math.min(dt*stats.speed,distance-reach);
        u.x+=dx/distance*move;
        u.z+=dz/distance*move;
      }
    } else if (u.hit===0) {
      u.hit=stats.interval;
      if (u.type==='archer') {
        const falloff=foe?.type==='cavalry' ? archerAccuracy.cavalryFalloffPerTile : archerAccuracy.falloffPerTile;
        const missChance=(distance-archerAccuracy.guaranteedRange)*falloff;
        const missed=missChance>0 && Math.random()<missChance;
        fireArrow(s,u.team,foe?.id??null,u.x,u.z,x,z,stats.attack,{missed});
      } else {
        const bonus=u.type==='cavalry' && foe?.type==='archer' ? stats.archerBonus : 0;
        strike(foe?.id??null,enemy,stats.attack+bonus);
      }
    }
  }
  s.arrows=s.arrows.filter(arrow=>{
    if (s.time<arrow.end) return true;
    if (!arrow.missed) strike(arrow.target,1-arrow.team,arrow.damage);
    return false;
  });
  const dealt = [0,0];
  for (const u of s.units) {
    const incoming=damage.get(u.id);
    if (!incoming) continue;
    const {resistance}=troopStats(u.type??'soldier',u.level);
    const loss=Math.min(u.hp,incoming*(1-resistance));
    u.hp-=loss;
    dealt[1-u.team]+=loss;
  }
  for (const team of [0,1]) {
    const cost=upgradeCost(upgradesRemaining(s,team));
    if (cost===0) {
      s.upgradeCharge[team]=0;
      continue;
    }
    const enemy=1-team;
    dealt[team]+=Math.min(s.hp[enemy],bases[enemy]);
    const earned=s.upgradeCharge[team]+dealt[team];
    s.upgradeCharge[team]=earned+1e-8>=cost ? cost : earned;
  }
  s.units=s.units.filter(u=>u.hp>0);
  separateUnits(s.units);
  s.hp=s.hp.map((v,i)=>Math.max(0,Math.round((v-bases[i])*100)/100));
  if (s.hp.includes(0)) s.winner=s.hp.every(v=>v===0)?2:(s.hp[0]===0?1:0);
}
