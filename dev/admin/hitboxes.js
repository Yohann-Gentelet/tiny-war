import {reliefMarkers, troops} from '../../dist/game.js';
import {cavalryDebugVisible, drawCavalryDebug} from './cavalry-debug.js';
import {drawCombatZones} from './combat-zones.js';
import {drawRetreat} from './retreat-view.js';
import {drawPressure,pressureVisible,comparingPressure} from './pressure-view.js';

let showUnits=false, showSquads=false, showRelief=false, showCover=false, showRange=false;

export function setHitboxVisibility(units,squads,relief=false,cover=false,range=false) {
  showUnits=units;
  showSquads=squads;
  showRelief=relief;
  showCover=cover;
  showRange=range;
}

function drawRelief(context,view,game,side,showAll,scale) {
  let members;
  context.save();
  context.setTransform(scale,0,0,scale,0,0);
  for (const gap of reliefMarkers(game.squads??[],side,showAll)) {
    const point=view.project(gap.x,gap.z);
    if (!point) continue;
    context.beginPath();
    context.arc(point.x,point.y,5,0,2*Math.PI);
    stroke(context,scale,'#ff7388');
    if (gap.reserve===undefined) continue;
    members??=new Map(game.units.map(unit=>[unit.id,unit]));
    const unit=members.get(gap.reserve);
    const from=unit && view.project(unit.x,unit.z);
    if (!from) continue;
    context.beginPath();
    context.moveTo(from.x,from.y);
    context.lineTo(point.x,point.y);
    stroke(context,scale,'#91ff97');
  }
  context.restore();
}

function drawHitboxes(context,overlay,canvas,view,game,side,preview) {
  const scale=window.devicePixelRatio || 1;
  const width=Math.round(canvas.clientWidth*scale), height=Math.round(canvas.clientHeight*scale);
  if (overlay.width!==width) overlay.width=width;
  if (overlay.height!==height) overlay.height=height;
  context.resetTransform();
  context.clearRect(0,0,width,height);
  if (showCover || showRange) drawCombatZones(context,view,game,scale,showCover,showRange);
  if (showRelief) drawRelief(context,view,game,side,preview?.showAllTroops,scale);
  if (preview?.showAllTroops) {
    if (comparingPressure(game)) drawPressure(context,view,game,scale,stroke);
    else if (showUnits) drawRetreat(context,view,game,scale,stroke);
  }
  if (!showUnits && !showSquads && !cavalryDebugVisible()) return;

  // The battlefield camera is orthographic. Three projected points map the ground plane.
  const origin=view.project(0,0,0,false);
  const right=view.project(1,0,0,false), forward=view.project(0,1,0,false);
  context.setTransform((right.x-origin.x)*scale,(right.y-origin.y)*scale,
    (forward.x-origin.x)*scale,(forward.y-origin.y)*scale,origin.x*scale,origin.y*scale);
  const bounds=new Map();
  context.beginPath();
  for (const unit of game.units) {
    if (unit.hp<=0) continue;
    const {x,z,squad}=unit, radius=troops[unit.type??'soldier'].radius;
    if (showUnits) {
      context.moveTo(x+radius,z);
      context.arc(x,z,radius,0,2*Math.PI);
    }
    if (!showSquads || squad===undefined) continue;
    const box=bounds.get(squad);
    if (box) {
      box.left=Math.min(box.left,x-radius);
      box.right=Math.max(box.right,x+radius);
      box.near=Math.min(box.near,z-radius);
      box.far=Math.max(box.far,z+radius);
    } else bounds.set(squad,{left:x-radius,right:x+radius,near:z-radius,far:z+radius});
  }
  if (showUnits) stroke(context,scale,'#72f4ff');
  if (showSquads) {
    context.beginPath();
    for (const {left,right,near,far} of bounds.values()) context.rect(left,near,right-left,far-near);
    stroke(context,scale,'#ffc45c');
  }
  if (cavalryDebugVisible()) drawCavalryDebug(context,view,game,scale,stroke);
}

function stroke(context,scale,color) {
  context.save();
  context.resetTransform();
  context.strokeStyle='#17221f';
  context.lineWidth=3*scale;
  context.stroke();
  context.strokeStyle=color;
  context.lineWidth=1.5*scale;
  context.stroke();
  context.restore();
}

export function withHitboxes(canvas,view) {
  let overlay, context;
  return {...view,draw(game,...args) {
    view.draw(game,...args);
    const visible=showUnits || showSquads || showRelief || showCover || showRange || cavalryDebugVisible() ||
      (args[1]?.showAllTroops && pressureVisible(game));
    if (visible && !overlay) {
      overlay=document.createElement('canvas');
      overlay.className='tiny-dev-hitboxes';
      overlay.setAttribute('aria-hidden','true');
      context=overlay.getContext('2d');
      if (context) canvas.after(overlay);
    }
    if (overlay) overlay.hidden=!visible;
    if (visible && context) drawHitboxes(context,overlay,canvas,view,game,args[0],args[1]);
  }};
}
