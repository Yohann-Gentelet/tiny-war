import {ARCHER_ELEVATION, archerReach, elevationRangeBonus, elevationReachLimit, troopStats} from '../../dist/game.js';
import {SHIELD_HALF_WIDTH, SHIELD_MIN_DEPTH, SHIELD_MIN_FRONT, SHIELD_REACH} from '../../dist/specializations.js';
import {hasBow} from '../../dist/troop-types.js';

// Local coordinates are lateral distance and depth behind the bearer.
const width=SHIELD_HALF_WIDTH, near=SHIELD_MIN_DEPTH, far=SHIELD_REACH;
const frontal=[[-width,near],[-width,far],[width,far],[width,near]];
function rotate([x,z],angle) {
  const c=Math.cos(angle), s=Math.sin(angle);
  return [x*c+z*s,z*c-x*s];
}

// Sweep the interception rectangle through all allowed incoming headings.
// The far corners trace the outer arc, the nearest point traces the inner arc.
function envelope() {
  const limit=Math.acos(SHIELD_MIN_FRONT), end=limit+Math.atan2(width,far);
  const points=[rotate(frontal[0],-limit)];
  for (let i=0;i<=40;i++) points.push(rotate([0,Math.hypot(width,far)],end*(i/20-1)));
  points.push(rotate(frontal[3],limit));
  for (let i=0;i<=12;i++) points.push(rotate([0,near],limit*(1-i/6)));
  return points;
}
const possible=envelope();

function trace(ctx,view,points,x,z,heading=0) {
  const c=Math.cos(heading), s=Math.sin(heading);
  let first=true;
  for (const [across,behind] of points) {
    // Project every vertex onto the terrain, including off-screen endpoints.
    const p=view.project(x+c*across-s*behind,z-s*across-c*behind,0,false);
    if (first) ctx.moveTo(p.x,p.y);
    else ctx.lineTo(p.x,p.y);
    first=false;
  }
  ctx.closePath();
}

const directions=Array.from({length:72},(_,i)=>rotate([0,1],i*Math.PI/36));
const contours=new WeakMap();
function rangeContour(game,unit) {
  const {x,z}=unit, bow=hasBow(unit.type);
  const base=bow ? archerReach(game,unit,unit) : troopStats(unit.type,unit.level).range;
  const known=contours.get(unit);
  if (known && known.map===game.map && known.x===x && known.z===z && known.base===base) return known.points;
  const relief=bow && game.map?.relief;
  const min=base-ARCHER_ELEVATION.maxClimb*ARCHER_ELEVATION.tilesPerHeight;
  const max=base+(relief ? elevationReachLimit(game,unit) : 0);
  const target={};
  const points=directions.map(([dx,dz])=>{
    let radius=base;
    if (relief) {
      // The target height changes along each ray. Refine the boundary to ~0.02 tile.
      let low=min, high=max;
      for (let i=0;i<9;i++) {
        const r=(low+high)/2;
        target.x=x+dx*r;
        target.z=z-dz*r;
        if (r<=base+elevationRangeBonus(game,unit,target)) low=r;
        else high=r;
      }
      radius=(low+high)/2;
    }
    return [dx*radius,dz*radius];
  });
  contours.set(unit,{map:game.map,x,z,base,points});
  return points;
}

// Use only the units already supplied to the renderer. Fill overlapping areas
// in one operation so that an entire rank does not obscure the battlefield.
export function drawCombatZones(ctx,view,game,scale,cover,range) {
  ctx.save();
  ctx.setTransform(scale,0,0,scale,0,0);
  ctx.lineJoin='round';
  if (cover) {
    for (const shape of [possible,frontal]) {
      ctx.beginPath();
      for (const u of game.units) {
        if (u.hp>0 && u.role==='shieldbearer' && Number.isFinite(u.heading)) trace(ctx,view,shape,u.x,u.z,u.heading);
      }
      ctx.fillStyle=shape===possible ? '#53ef9629' : '#53ef9640';
      ctx.fill();
      if (shape===frontal) {
        ctx.strokeStyle='#92ffbc';
        ctx.lineWidth=1.3;
        ctx.stroke();
      }
    }
  }
  if (range) {
    for (const team of [0,1]) {
      ctx.beginPath();
      for (const u of game.units) {
        if (u.team!==team || u.hp<=0 || !(hasBow(u.type) || u.type==='catapult')) continue;
        trace(ctx,view,rangeContour(game,u),u.x,u.z);
      }
      ctx.strokeStyle='#10202960';
      ctx.lineWidth=2.5;
      ctx.stroke();
      ctx.strokeStyle=team ? '#ff8b89df' : '#79cbffdf';
      ctx.lineWidth=1.15;
      ctx.stroke();
    }
  }
  ctx.restore();
}
