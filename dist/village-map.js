import {chooseSeason} from './seasons.js?v=seasons4';
import {castleScale,generateMap} from './terrain.js?v=forest-zones1';
import {MINUTES_PER_DAY,timeOfDay} from './day-night.js?v=seasons4';
import {advanceWeather,createWeather,refreshWeatherTemperature} from './weather.js?v=storm-forecast1';
import {CITY_RADIUS,VILLAGE_GATE_DEPTH,cityGate,lotPosition,generateWards,villageRandom,wardPoints} from './village-wards.js?v=wards2';
import {householdCount} from './village-routines.js?v=growth1';
import {createVillageLife} from './village-life.js?v=growth1';
import {villageProgress} from './village-profile.js?v=growth1';

export {VILLAGE_HALF_WIDTH} from './village-wards.js?v=wards2';
export {VILLAGE_GATE_DEPTH};
export const KEEP_FLAG_HEIGHT=8.55;
export const villageBuildings={
  castle:{name:'Castle',x:0,depth:-5.85,height:6.62},
  barracks:{name:'Barracks',x:-4.65,depth:-3.96,width:2.52,length:1.47,wallHeight:1.27,roofHeight:.67,height:2.02,roof:'#51616a'},
  archery:{name:'Archery lodge',x:3.30,depth:-.50,width:1.82,length:1.23,wallHeight:1.02,roofHeight:.59,height:1.64,roof:'#985e48',chimney:[.55,-.03,1.37]},
  workshop:{name:'Workshop',x:5.52,depth:1.47,width:2.08,length:1.36,wallHeight:1.01,roofHeight:.59,height:1.65,roof:'#705347',chimney:[.65,-.05,1.38]},
  stables:{name:'Stables',x:4.60,depth:-4.12,width:2.70,length:1.47,wallHeight:1.00,roofHeight:.52,height:1.63,roof:'#806049'},
  research:{name:'Research house',x:-5.10,depth:-.66,width:1.78,length:1.34,wallHeight:1.25,roofHeight:.68,height:2.02,roof:'#58675c'}
};

export const villagePoints={
  market:{name:'Market',x:-2.58,depth:2.17,height:1.15,
    description:'Gardeners bring their harvest here, where the stallholder sorts it and neighbors pick up food.'},
  well:{name:'Well',x:-1.32,depth:1.41,height:1.52,
    description:'Residents draw water for their homes and the kitchen gardens.'},
  gardens:{name:'Kitchen gardens',mapLabel:'Gardens',x:-5.86,depth:3.56,height:.65,
    description:'The lower ward grows greens for the market. Water from the well keeps the beds going.'},
  chapel:{name:'Chapel',x:-4.53,depth:1.98,height:3.7,
    description:'Villagers stop at the chapel between errands.'}
};

export const campfire={x:-.78,depth:-.66};
const tents={
  castle:{name:'Command tent',x:0,depth:-4.38,width:2.55,length:1.88,height:1.96,yaw:-.15},
  barracks:{name:'Infantry tent',x:-3.24,depth:-1.55,width:2,length:1.6,height:1.55,yaw:-1.18},
  archery:{name:'Archers’ tent',x:3.3,depth:-.5,width:1.88,length:1.47,height:1.53,yaw:1.44},
  stables:{name:'Riders’ tent',x:-1.85,depth:1.95,width:2.1,length:1.64,height:1.56,yaw:-2.76}
};

// Local, unreflected plots drive both construction and the map controls.
export function villagePlotsAtLevel(level) {
  if (level===1) return tents;
  if (level>=4) return {...villageBuildings,...villagePoints,...(level===5 ? wardPoints : {})};
  const hamlet=level===2;
  const plots=hamlet ? {well:villagePoints.well} : {...villagePoints};
  for (const [id,building] of Object.entries(villageBuildings)) {
    if (id==='castle') {
      plots[id]={name:hamlet ? 'Longhouse' : 'Village hall',x:0,depth:-4.95,
        width:hamlet ? 2.85 : 3.64,length:2,wallHeight:hamlet ? 1 : 1.65,
        roofHeight:hamlet ? .9 : 1.12,height:hamlet ? 2.3 : 4.5,roof:hamlet ? '#bf8e4a' : '#596f79'};
    } else if (hamlet && ['workshop','research'].includes(id)) {
      plots[id]={...building,name:id==='workshop' ? 'Craft tent' : 'Study tent',height:1.57,yaw:0};
    } else {
      plots[id]=hamlet ? {...building,wallHeight:.8,roofHeight:.66,height:1.76,roof:'#bc904e'} : building;
    }
  }
  return plots;
}

export const villageCottages=[
  {x:-1.85,depth:4.46,width:1.18,length:1.11,wallHeight:.56,roofHeight:.34,roof:'#8b5a44',facing:-1,chimney:[.31,-.12,.77]},
  {x:-3.23,depth:4.28,width:1.36,length:1.15,wallHeight:.54,roofHeight:.34,roof:'#9f8154',facing:-1,plaster:'#c5b495'},
  {x:-4.82,depth:4.12,width:1.36,length:1.02,wallHeight:.61,roofHeight:.36,roof:'#6d6255',facing:-1,plaster:'#b99d79'},
  {x:1.82,depth:4.65,width:1.17,length:1.08,wallHeight:.57,roofHeight:.33,roof:'#796246',facing:-1},
  {x:3.20,depth:4.44,width:1.34,length:1.22,wallHeight:.60,roofHeight:.36,roof:'#a1644c',facing:-1,plaster:'#c7b498',chimney:[.32,-.13,.85]},
  {x:4.83,depth:4.23,width:1.41,length:1.19,wallHeight:.52,roofHeight:.32,roof:'#a78859',facing:-1},
  {x:-6.61,depth:2.45,width:1.13,length:1.26,wallHeight:.57,roofHeight:.34,roof:'#93644f'},
  {x:-6.88,depth:.33,width:1.25,length:1.18,wallHeight:.52,roofHeight:.36,roof:'#8c7953',plaster:'#c4b397'},
  {x:6.99,depth:2.59,width:1.20,length:1.23,wallHeight:.55,roofHeight:.35,roof:'#806951'},
  {x:6.42,depth:-.75,width:1.34,length:1.13,wallHeight:.60,roofHeight:.36,roof:'#9c624a'},
  {x:2.46,depth:1.26,width:1.16,length:1.0,wallHeight:.59,roofHeight:.33,roof:'#77674f',plaster:'#cbb99c'}
];

export function villagePosition(map,x,depth,height=0) {
  const scale=castleScale(map);
  return {x:x*scale,z:map.castleDepth-depth*scale,y:height*scale};
}

const {market,well,gardens,chapel}=villagePoints;
const junction=[0,2.61], mainGate=[-.19,5.63], ward=[0,-1.65], innerWard=[0,-3];
const west=[-1.64,3.12], marketStreet=[-3.02,3.15], chapelStreet=[-4.58,3.13];
const gardenStreet=[-5.17,2.55], gardenEnd=[-5.67,2.56], east=[3.54,2.10], wellStreet=[0,1.51];

function stop(street,position,venue,face) {
  return {street,position,venue,face};
}

export function createVillageLayout(map,level=5) {
  const random=villageRandom(map.seed^0xb682be31);
  // A short walk across a block can become a long trip around a dead end.
  // Check real routes before accepting a street plan, using the same random
  // stream for a repeatable redraw when a neighborhood doesn't work.
  const neighbors=[['doctor','apothecary'],['washhouse','washWell'],['inn','cityGate'],
    ['weaver','clothStall'],['smithy','toolStall'],['bakery','fruitStall']];
  for (let attempt=0;attempt<24;attempt++) {
    const wards=generateWards(map,random);
    if (!wards) continue;
    const layout=connectVillage(wards);
    if (layout.doorsteps.length>=householdCount &&
        neighbors.every(([a,b])=>route(layout.villageRoute(a,b)).length<10)) {
      const plots=villagePlotsAtLevel(level);
      const locations={};
      for (const [id,plot] of Object.entries(plots)) {
        locations[id]=layout.points[id]??{...plot,x:layout.hand*plot.x};
      }
      const chimneys=level===1 ? [] : level===2 ? layout.innerChimneys.filter(chimney=>chimney.upgrade)
        : level===5 ? layout.chimneys : layout.innerChimneys;
      return {...layout,level,plots,locations,chimneys};
    }
  }
  throw new Error('Could not fit village on map '+map.seed);
}

function connectVillage(wards) {
  const {lots,homes,streets,hand}=wards;
  const stops={
    hearth:stop(ward,[-.54,-1.42],'campfire',[campfire.x,campfire.depth]),
    fireside:stop(wellStreet,[-.48,.06],'campfire',[campfire.x,campfire.depth]),
    command:stop(innerWard,[.28,-3.14],'castle',[0,-4.38]),
    lookout:stop(wellStreet,[.26,1.52],'castle',[0,-4.38]),
    gate:stop(mainGate,[-.54,5.53],'gate',[0,VILLAGE_GATE_DEPTH]),
    cityGate:stop([0,cityGate],[.62,cityGate-.58],'cityGate',[1.6,cityGate]),
    ward:stop(ward,[.34,-1.65],'castle',[0,-2.28]),
    barracks:stop([-4.89,-2.82],[-4.89,-3.00],'barracks',[-4.65,-3.96]),
    barracksWatch:stop([-4.28,-2.82],[-4.28,-3.00],'barracks',[-4.65,-3.96]),
    stables:stop([4.50,-2.89],[4.50,-2.89],'stables',[4.60,-4.12]),
    seller:stop([-1.76,2.25],[-1.76,2.25],'market',[market.x,market.depth]),
    delivery:stop(marketStreet,[-2.81,2.87],'market',[market.x,market.depth]),
    shopper:stop(west,[-2.26,2.86],'market',[market.x,market.depth]),
    well:stop(wellStreet,[-.67,1.52],'well',[well.x,well.depth]),
    wellNorth:stop(wellStreet,[-.78,.93],'well',[well.x,well.depth]),
    garden:stop(gardenEnd,[-5.67,2.83],'gardens',[gardens.x,gardens.depth]),
    gardenDelivery:stop(gardenStreet,[-5.19,2.82],'gardens',[-5.41,3.43]),
    gardenWater:stop([-5.43,2.56],[-5.43,2.80],'gardens',[-5.41,3.43]),
    chapel:stop(chapelStreet,[-4.56,2.69],'chapel',[chapel.x,chapel.depth]),
    westHome:stop(west,[-1.85,3.62],'cottages',[-1.85,4.46]),
    eastHome:stop(east,[3.57,3.50],'cottages',[3.20,4.44]),
    workshop:stop([5.58,3.34],[5.53,2.55],'workshop',[5.52,1.47])
  };

  const innerLanes=[
    [mainGate,[0,VILLAGE_GATE_DEPTH]],
    [mainGate,[0,3.54],junction,wellStreet,ward,innerWard],
    [junction,west,marketStreet,chapelStreet,gardenStreet,stops.gardenWater.street,gardenEnd],
    [junction,[-.95,2.32],stops.seller.street],
    [junction,[.95,2.13],east,[3.55,3.17],[4.17,3.19],[5.13,3.19],stops.workshop.street],
    [stops.barracks.street,stops.barracksWatch.street,[-1.92,-3],innerWard,[1.92,-3],stops.stables.street]
  ];

  const local=([x,z])=>[x ? x*hand : 0,z];
  for (const stop of Object.values(stops)) {
    if (stop.venue==='cityGate') continue;
    stop.position=local(stop.position);
    stop.street=local(stop.street);
    stop.face=local(stop.face);
  }

  for (const [id,lot] of Object.entries(lots)) {
    const position=lotPosition(lot,0,lot.length/2-.15);
    stops[id]={...stop(lot.street,position,id,[lot.x,lot.depth]),visits:lot.visits};
    // Visitors can approach from either side. The worker stands by the door.
    const place=(across,forward)=>lotPosition(lot,across,forward);
    if (wardPoints[id]) {
      const side=['bakery','pottery','apothecary'].includes(id) ? -1 : 1;
      stops[id+'Work']=stop(lot.street,place(0,.61),id,place(side*.71,.39));
      for (const sign of [-1,1]) {
        stops[id+(sign<0 ? 'Left' : 'Right')]=stop(lot.street,place(.43*sign,1.3),id,place(0,.61));
      }
    } else {
      stops[id+'Side']=stop(lot.street,place(.42,lot.length/2),id,position);
    }
  }
  for (const [id,lot] of Object.entries(homes)) {
    stops[id]=stop(lot.street,lotPosition(lot,0,.60),'cottages',[lot.x,lot.depth]);
  }

  // Short stretches of pavement outside the housing blocks provide meeting
  // places on both sides. Keep junctions and the approaches to shops clear.
  const doorsteps=[];
  const reserved=Object.values(stops).map(stop=>stop.position);
  const outerNodes=new Set();
  function streetLane({from,to,width,entrances}) {
    const [x,z]=from, dx=to[0]-x, dz=to[1]-z, length=Math.hypot(dx,dz);
    const links=entrances.slice();
    const count=Math.floor((length-.4)/1.04);
    for (let i=0;i<count;i++) {
      const t=(i+1)/(count+1);
      const street=[x+t*dx,z+t*dz];
      if (entrances.some(entry=>Math.abs(entry.t-t)*length<.12)) continue;
      links.push({t,street});
      for (const side of [-1,1]) {
        const across=side*(width/2-.055);
        const venue='row'+doorsteps.length;
        for (const along of [-.36,0,.36]) {
          const u=street[0]+(along*dx-across*dz)/length;
          const v=street[1]+(along*dz+across*dx)/length;
          if (entrances.some(entry=>Math.abs((entry.t-t)*length-along)<.32)) continue;
          if (Math.abs(u)<1.5 && v<VILLAGE_GATE_DEPTH+1.1 && v>0) continue;
          if (reserved.some(([a,b])=>(u-a)**2+(v-b)**2<.31**2)) continue;
          const id='door'+doorsteps.length;
          stops[id]=stop(street,[u,v],venue,[u-side*dz,v+side*dx]);
          reserved.push(stops[id].position);
          doorsteps.push(id);
        }
      }
    }
    const points=[from,...links.sort((a,b)=>a.t-b.t).map(entry=>entry.street),to];
    for (const point of points) outerNodes.add(point);
    return points;
  }

  const lanes=[...innerLanes.map(lane=>lane.map(local)),...streets.map(streetLane)];

  // A street junction can be shared by several lanes. Cache one shortest-path
  // tree per starting junction so hundreds of errands can reuse the same walks.
  const junctions=new Map();
  function streetNode(point) {
    const key=point.join(',');
    if (!junctions.has(key)) junctions.set(key,{point,edges:[]});
    return junctions.get(key);
  }
  for (const lane of lanes) {
    for (let i=1;i<lane.length;i++) {
      const a=streetNode(lane[i-1]), b=streetNode(lane[i]);
      const length=Math.hypot(a.point[0]-b.point[0],a.point[1]-b.point[1]);
      a.edges.push({to:b,length});
      b.edges.push({to:a,length});
    }
  }

  function routesFrom(start) {
    const pending=new Set([start]), best=new Map([[start,0]]), previous=new Map();
    while (pending.size) {
      let current;
      for (const node of pending) {
        if (!current || best.get(node)<best.get(current)) current=node;
      }
      pending.delete(current);
      for (const {to,length} of current.edges) {
        const distance=best.get(current)+length;
        if (distance>=(best.get(to)??Infinity)) continue;
        best.set(to,distance);
        previous.set(to,current);
        pending.add(to);
      }
    }
    return {previous,distance:best};
  }

  function streetDistance(fromId,toId) {
    const start=streetNode(stops[fromId].street), end=streetNode(stops[toId].street);
    return (start.routes??=routesFrom(start)).distance.get(end)??Infinity;
  }

  function villageRoute(fromId,toId) {
    const from=stops[fromId], to=stops[toId];
    const start=streetNode(from.street), end=streetNode(to.street);
    const {previous}=start.routes??=routesFrom(start);
    const path=[to.position];
    for (let node=end;node;node=previous.get(node)) {
      path.push(node.point);
      if (node===start) return [...path,from.position].reverse();
    }
    throw new Error(`No village route from ${from.venue} to ${to.venue}`);
  }

  // Offset the shared pavement, never the doors. A bisector joins successive
  // offsets around each bend, so opposing foot traffic can pass.
  function errands(from,to) {
    const path=villageRoute(from,to);
    const shifted=path.map(([x,z],i)=>{
      if (!i || i===path.length-1 || !outerNodes.has(path[i])) return [x,z];
      let sx=0, sz=0;
      for (const j of [i-1,i]) {
        if (!j || j===path.length-2) continue;
        const dx=path[j+1][0]-path[j][0], dz=path[j+1][1]-path[j][1];
        const length=Math.hypot(dx,dz);
        if (length>0) { sx-=dz/length; sz+=dx/length; }
      }
      const offset=.135/Math.max(1,Math.hypot(sx,sz));
      return [x+sx*offset,z+sz*offset];
    });
    return route(shifted);
  }

  const chimneys=[];
  for (const building of [villageBuildings.workshop,villageBuildings.archery,...villageCottages]) {
    if (!building.chimney) continue;
    const [dx,dz,height]=building.chimney;
    chimneys.push({x:hand*(building.x+dx),depth:building.depth+dz,height,upgrade:building===villageBuildings.archery});
  }
  const innerChimneys=chimneys.slice();
  for (const lot of Object.values(wards.points)) {
    if (!lot.chimney) continue;
    const [dx,dz,height]=lot.chimney;
    chimneys.push({x:lot.x+dx,depth:lot.depth+dz,height});
  }
  return {...wards,chimneys,innerChimneys,stops,doorsteps,villageRoute,errands,streetDistance};
}

function route(path) {
  let length=0;
  const segments=[];
  for (const [i,[x,depth]] of path.slice(0,-1).entries()) {
    const dx=path[i+1][0]-x, dd=path[i+1][1]-depth;
    const span=Math.hypot(dx,dd);
    if (span===0) continue;
    segments.push({x,depth,dx,dd,span,start:length});
    length+=span;
  }
  return {segments,length};
}

function walk(path,distance) {
  const distanceOnPath=Math.max(0,Math.min(distance,path.length));
  const {x,depth,dx,dd,span,start}=path.segments.find(segment=>distanceOnPath<segment.start+segment.span)
    ?? path.segments.at(-1);
  const fraction=(distanceOnPath-start)/span;
  return {x:x+dx*fraction,depth:depth+dd*fraction,heading:Math.atan2(dx,-dd)};
}

export function archeryTargets(level) {
  const [center,depth]=level===1 ? [2.41,-3.22] : [3.75,-2.02];
  return [-1,0,1].map(spacing=>[center+spacing*.49,depth]);
}

function drillArchers(level) {
  return archeryTargets(level).map(([x,z],i)=>{
    const approach=level===1 ? [[2.24,-.19-i*.35],[1.7,-1.28]] : [[3.29,.34],[1.59,.32],[1.62,-1.48]];
    return {id:-4-i,path:route([...approach,[x,z+.49]])};
  });
}

const openingKey='tiny-war-village-opening';

function villageOpening(season,random) {
  let previous;
  try {
    previous=JSON.parse(window.sessionStorage.getItem(openingKey));
  } catch { /* Private browsing can disable storage. */ }

  // Leave at least three hours between openings, including across midnight.
  const gap=3*60;
  const dayStart=Number.isInteger(previous?.dayStart)
    ? (previous.dayStart+gap+Math.floor(random()*(MINUTES_PER_DAY-2*gap)))%MINUTES_PER_DAY
    : Math.floor(random()*MINUTES_PER_DAY);
  let seed=Math.floor(random()*2**32);
  let weather=createWeather(seed,season);
  while (weather.kind===previous?.kind) {
    seed=(seed+0x9e3779b9)>>>0;
    weather=createWeather(seed,season);
  }
  try {
    window.sessionStorage.setItem(openingKey,JSON.stringify({dayStart,kind:weather.kind}));
  } catch { /* A fresh roll still works without remembering the last one. */ }
  return {dayStart,weather};
}

export function createVillageView(random=Math.random) {
  let view, lastFrame, life, archers;
  return function villageView(now,profile,drillTime,level=villageProgress(profile).level) {
    const {seed,lodgeLevel}=profile;
    if (view?.map.seed!==seed) {
      const map=generateMap(seed), season=chooseSeason(undefined,seed);
      // The home scene needs room for the outer wards and the terrain
      // transition beyond them. Keep the battlefield's castle placement intact.
      map.castleDepth=Math.max(0,map.castleDepth-CITY_RADIUS*castleScale(map));
      view={map,season,time:0,...villageOpening(season,random),winner:null,
        units:[],towers:[],squads:[],barricades:[],arrows:[]};
      refreshWeatherTemperature(view);
      lastFrame=now;
    }
    if (view.layout?.level!==level) {
      view.layout=createVillageLayout(view.map,level);
      archers=drillArchers(level);
      life=createVillageLife({...view,dayStart:timeOfDay(view)},walk);
    }
    view.time+=Math.max(0,Math.min(.1,(now-lastFrame)/1000));
    lastFrame=now;
    advanceWeather(view,view.time);
    view.lodgeLevel=lodgeLevel;
    view.units=life(view).map(({x,depth,...resident})=>({
      ...resident,team:0,type:'soldier',hp:1,hit:0,...villagePosition(view.map,x,depth)
    }));
    if (drillTime!=null) {
      for (const [index,{id,path}] of archers.entries()) {
        const distance=(drillTime/1000-index*.32)*2/castleScale(view.map);
        const {x,depth,heading}=walk(path,distance);
        view.units.push({id,team:0,type:'archer',hp:1,hit:0,...villagePosition(view.map,x*view.layout.hand,depth),
          heading:distance>=path.length ? 0 : heading*view.layout.hand});
      }
    }
    return view;
  };
}
