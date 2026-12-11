import {chooseSeason} from './seasons.js?v=seasons4';
import {castleScale,generateMap} from './terrain.js?v=walkable-fog1';
import {advanceWeather,createWeather} from './weather.js?v=storm-forecast1';

export const VILLAGE_HALF_WIDTH=8.35;
export const VILLAGE_GATE_DEPTH=6.1;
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

export const villageCottages=[
  {x:-1.85,depth:4.46,width:1.18,length:1.11,wallHeight:.69,roofHeight:.48,roof:'#8b5a44',facing:-1,chimney:[.31,-.12,.96]},
  {x:-3.23,depth:4.28,width:1.36,length:1.15,wallHeight:.67,roofHeight:.49,roof:'#9f8154',facing:-1,plaster:'#c5b495'},
  {x:-4.82,depth:4.12,width:1.36,length:1.02,wallHeight:.76,roofHeight:.52,roof:'#6d6255',facing:-1,plaster:'#b99d79'},
  {x:1.82,depth:4.65,width:1.17,length:1.08,wallHeight:.71,roofHeight:.47,roof:'#796246',facing:-1},
  {x:3.20,depth:4.44,width:1.34,length:1.22,wallHeight:.74,roofHeight:.51,roof:'#a1644c',facing:-1,plaster:'#c7b498',chimney:[.32,-.13,1.05]},
  {x:4.83,depth:4.23,width:1.41,length:1.19,wallHeight:.65,roofHeight:.45,roof:'#a78859',facing:-1},
  {x:-6.61,depth:2.45,width:1.13,length:1.26,wallHeight:.71,roofHeight:.48,roof:'#93644f'},
  {x:-6.88,depth:.33,width:1.25,length:1.18,wallHeight:.65,roofHeight:.51,roof:'#8c7953',plaster:'#c4b397'},
  {x:6.99,depth:2.59,width:1.20,length:1.23,wallHeight:.68,roofHeight:.50,roof:'#806951'},
  {x:6.42,depth:-.75,width:1.34,length:1.13,wallHeight:.75,roofHeight:.52,roof:'#9c624a'},
  {x:2.46,depth:1.26,width:1.16,length:1.0,wallHeight:.73,roofHeight:.47,roof:'#77674f',plaster:'#cbb99c'}
];

export function villagePosition(map,x,depth,height=0) {
  const scale=castleScale(map);
  return {x:x*scale,z:map.castleDepth-depth*scale,y:height*scale};
}

const {market,well,gardens,chapel}=villagePoints;
const junction=[0,2.61], mainGate=[-.19,5.63], ward=[0,-1.65], innerWard=[0,-2.75];
const west=[-1.64,3.12], marketStreet=[-3.02,3.15], chapelStreet=[-4.58,3.13];
const gardenStreet=[-5.17,2.55], gardenEnd=[-5.92,2.56], east=[3.54,2.10], wellStreet=[0,1.51];

function stop(street,position,venue,face) {
  return {street,position,venue,face};
}

const stops={
  gate:stop(mainGate,[-.54,5.53],'gate',[0,6.1]),
  ward:stop(ward,[.54,-1.65],'castle',[0,-2.28]),
  barracks:stop([-4.89,-2.82],[-4.89,-3.00],'barracks',[-4.65,-3.96]),
  barracksWatch:stop([-4.28,-2.82],[-4.28,-3.00],'barracks',[-4.65,-3.96]),
  stables:stop([4.50,-2.89],[4.50,-2.89],'stables',[4.60,-4.12]),
  seller:stop([-1.76,2.25],[-1.76,2.25],'market',[market.x,market.depth]),
  delivery:stop(marketStreet,[-2.81,2.87],'market',[market.x,market.depth]),
  shopper:stop(west,[-2.26,2.86],'market',[market.x,market.depth]),
  well:stop(wellStreet,[-.67,1.52],'well',[well.x,well.depth]),
  wellNorth:stop(wellStreet,[-.78,.93],'well',[well.x,well.depth]),
  garden:stop(gardenEnd,[-5.92,2.83],'gardens',[gardens.x,gardens.depth]),
  gardenDelivery:stop(gardenStreet,[-5.19,2.82],'gardens',[-5.41,3.43]),
  gardenWater:stop([-5.56,2.56],[-5.56,2.80],'gardens',[-5.41,3.43]),
  chapel:stop(chapelStreet,[-4.56,2.69],'chapel',[chapel.x,chapel.depth]),
  westHome:stop(west,[-1.85,3.62],'cottages',[-1.85,4.46]),
  eastHome:stop(east,[3.57,3.50],'cottages',[3.20,4.44]),
  workshop:stop([5.58,3.34],[5.53,2.55],'workshop',[5.52,1.47])
};

// Each lane is a chain of connected street waypoints. Stops branch off the
// lanes so a resident at work leaves room for others to walk past.
const lanes=[
  [mainGate,[0,3.54],junction,wellStreet,ward,innerWard],
  [junction,west,marketStreet,chapelStreet,gardenStreet,stops.gardenWater.street,gardenEnd],
  [junction,[-.95,2.32],stops.seller.street],
  [junction,[.95,2.13],east,[3.65,3.27],[4.17,3.49],[5.13,3.49],stops.workshop.street],
  [stops.barracks.street,stops.barracksWatch.street,[-1.40,-2.96],[-.75,-2.84],innerWard,
    [.75,-2.84],[1.42,-2.94],stops.stables.street]
];

const streetNeighbors=new Map();
for (const lane of lanes) {
  for (const [index,waypoint] of lane.entries()) {
    if (!streetNeighbors.has(waypoint)) streetNeighbors.set(waypoint,[]);
    streetNeighbors.get(waypoint).push(...[lane[index-1],lane[index+1]].filter(Boolean));
  }
}

function streetRoute(from,to) {
  const paths=[[from.street]], visited=new Set([from.street]);
  for (const path of paths) {
    const tail=path.at(-1);
    if (tail===to.street) return [from.position,...path,to.position];
    for (const next of streetNeighbors.get(tail)) {
      if (visited.has(next)) continue;
      visited.add(next);
      paths.push([...path,next]);
    }
  }
  throw new Error(`No village route from ${from.venue} to ${to.venue}`);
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

function routine(id,name,look,speed,offset,agenda) {
  const legs=agenda.map(([destination,goal,activity,dwell,cargo],index)=>{
    const from=stops[agenda.at(index-1)[0]], to=stops[destination];
    const path=route(streetRoute(from,to)), travel=path.length/speed;
    const [x,depth]=to.position;
    return {path,travel,duration:travel+dwell,x,depth,
      heading:Math.atan2(to.face[0]-x,depth-to.face[1]),venue:to.venue,goal,activity,cargo};
  });
  return {id,name,look,speed,offset,legs,period:legs.reduce((time,leg)=>time+leg.duration,0)};
}

const residents=[
  routine(-1,'Rowan',null,.65,13,[
    ['gate','Heading to the gate','Watching the gate',6],
    ['ward','Making the rounds','Checking the inner gate',4],
    ['barracks','Returning to the barracks','Reporting to the barracks',5]
  ]),
  routine(-2,'Ada',null,.60,8,[
    ['stables','Heading to the stables','Checking the stable doors',8],
    ['barracksWatch','Crossing the inner ward','Standing watch at the barracks',9]
  ]),
  routine(-7,'Mara','ochre',.56,17,[
    ['seller','Taking supplies to the market','Sorting produce at the stall',24,'basket'],
    ['workshop','Heading to the workshop','Picking up supplies',6]
  ]),
  routine(-8,'Tobin','green',.60,5,[
    ['gardenDelivery','Heading out to harvest','Picking greens',8,'basket'],
    ['delivery','Delivering greens to the market','Dropping off the harvest',6,'basket']
  ]),
  routine(-9,'Elsie','blue',.57,5,[
    ['well','Fetching water at the well','Drawing water',7,'bucket'],
    ['gardenWater','Taking water to the gardens','Watering the beds',7,'bucket'],
    ['westHome','Returning home','Resting at home',6]
  ]),
  routine(-10,'Hugh','rust',.58,8,[
    ['chapel','Walking to the chapel','Visiting the chapel',9],
    ['shopper','Shopping for supper','Choosing food at the market',6,'basket'],
    ['eastHome','Taking food home','Dropping off the shopping',7,'basket']
  ]),
  routine(-11,'Nell','green',.52,16,[
    ['garden','Bringing water to the gardens','Tending the beds',20,'bucket'],
    ['wellNorth','Heading to the well','Drawing water',6,'bucket']
  ])
];

function residentAt(resident,map,time) {
  let phase=(time+resident.offset)%resident.period;
  for (const leg of resident.legs) {
    if (phase>=leg.duration) {
      phase-=leg.duration;
      continue;
    }
    const moving=phase<leg.travel;
    const {x,depth,heading}=moving ? walk(leg.path,phase*resident.speed) : leg;
    return {
      id:resident.id,team:0,type:'soldier',hp:1,hit:0,militia:!resident.look,
      ...villagePosition(map,x,depth),heading,villager:resident.look,cargo:leg.cargo,
      activity:{name:resident.name,venue:leg.venue,moving,task:moving ? leg.goal : leg.activity}
    };
  }
}

const drillArchers=[-1,0,1].map((spacing,index)=>({
  id:-4-index,path:route([[3.29,.34],[1.59,.32],[1.62,-1.48],[3.75+spacing*.49,-1.53]])
}));

export function createVillageView() {
  let view, lastFrame;
  return function villageView(now,{seed,lodgeLevel},drillTime) {
    if (view?.map.seed!==seed) {
      const map=generateMap(seed), season=chooseSeason(undefined,seed);
      view={map,season,time:0,dayStart:690,weather:createWeather(seed,season),winner:null,
        units:[],towers:[],squads:[],barricades:[],arrows:[]};
      lastFrame=now;
    }
    view.time+=Math.max(0,Math.min(.1,(now-lastFrame)/1000));
    lastFrame=now;
    advanceWeather(view,view.time);
    view.lodgeLevel=lodgeLevel;
    view.units=residents.map(resident=>residentAt(resident,view.map,view.time));
    if (drillTime!=null) {
      for (const [index,{id,path}] of drillArchers.entries()) {
        const distance=(drillTime/1000-index*.32)*2/castleScale(view.map);
        const {x,depth,heading}=walk(path,distance);
        view.units.push({id,team:0,type:'archer',hp:1,hit:0,...villagePosition(view.map,x,depth),
          heading:distance>=path.length ? 0 : heading});
      }
    }
    return view;
  };
}
