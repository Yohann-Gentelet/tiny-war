import {wardPoints,plot,overlaps,lotPosition} from './village-wards.js?v=houses1';

export const villageLevels=[
  {level:1,name:'Camp',marks:0},
  {level:2,name:'Hamlet',marks:1},
  {level:3,name:'Village',marks:3},
  {level:4,name:'Citadel',marks:6},
  {level:5,name:'Fortified city',marks:10}
];

export function villageProgress({marks=0,lodgeLevel}) {
  const earned=marks+Number(lodgeLevel===2);
  const stage=villageLevels.findLast(stage=>earned>=stage.marks);
  return {...stage,earned,next:villageLevels[stage.level]};
}

const unlocks=[
  ['barracks','archery','stables'],
  ['workshop','research','well'],
  ['market','gardens','chapel'],
  [],
  Object.keys(wardPoints)
];

export function availableBuildings(level) {
  return unlocks.slice(0,level).flat();
}

export const castlePose={x:0,depth:-5.85,yaw:0};
export const campfire={x:-.78,depth:-.66};
export const shopScale=.8;

// Stepped D-shaped reservation for the fixed main seat so Level 5's wide
// multi-building castle fits cleanly inside the curved northern citadel wall.
export function castleBoxes(padding=0) {
  const {x,depth}=castlePose, p=padding*2;
  return [
    plot(x,depth-1.25,6.4+p,1.6+p),
    plot(x,depth-.15,8.6+p,1.7+p),
    plot(x,depth+.90,9.4+p,1.8+p),
    plot(x,depth+2.30,2.2+p,1.25+p)
  ];
}

// Allow for overhangs, entrances and every upgrade.
const sizes={
  castle:[6.45,4.35],barracks:[2.85,2.1],archery:[2.22,1.98],stables:[3,2.1],
  workshop:[2.42,2.08],research:[2.1,2.04],well:[1.32,1.14],
  market:[1.45,1.24],gardens:[1.96,1.5],chapel:[2.38,3.05]
};

export function footprint(id) {
  const [width,length]=sizes[id]??[2.72*shopScale,2.72*shopScale];
  return {width,length};
}

export function validPose(pose) {
  return !!pose && Number.isFinite(pose.x) && Number.isFinite(pose.depth) &&
    Math.hypot(pose.x,pose.depth)<26 && Number.isFinite(pose.yaw) && Math.abs(pose.yaw)<=2*Math.PI;
}

export function buildingBox(id,pose,padding=0) {
  const {width,length}=footprint(id);
  return plot(pose.x,pose.depth,width+padding*2,length+padding*2,pose.yaw);
}

// Keep the front edge on the house's street. A deeper building extends
// into the block, never into the street. Reserve all future upgrades now.
export function housePose(house,id) {
  const {street,yaw,apron}=house;
  const [x,depth]=lotPosition({x:street[0],depth:street[1],yaw},0,-apron-footprint(id).length/2);
  return {x,depth,yaw};
}

export function houseFor(plan,id,pose) {
  return plan.houses.find(h=>{
    if (h.yaw!==pose.yaw || h.outer && plan.level<5) return false;
    const site=housePose(h,id);
    return Math.hypot(site.x-pose.x,site.depth-pose.depth)<1e-8;
  });
}

export function canPlace(plan,placements,id,pose) {
  if (!validPose(pose) || !availableBuildings(plan.level).includes(id)) return false;
  const house=houseFor(plan,id,pose);
  if (!house) return false;
  const box=buildingBox(id,pose,.09);
  if (plan.infrastructure.some(other=>overlaps(box,other))) return false;
  for (const [other,placed] of Object.entries(placements)) {
    if (other===id) continue;
    const taken=buildingBox(other,placed,.09);
    if (overlaps(box,taken) || overlaps(house.box,taken)) return false;
  }
  return true;
}

export function replacedHouses(houses,id,pose) {
  const box=buildingBox(id,pose,.09);
  return houses.filter(home=>overlaps(box,home.box));
}

export function snapBuilding(plan,placements,id,point) {
  if (!point || !Number.isFinite(point.x+point.depth)) return;
  let nearest, distance=1.1;
  for (const home of plan.houses) {
    if (home.outer && plan.level<5) continue;
    const gap=Math.hypot(home.x-point.x,home.depth-point.depth);
    if (gap>=distance) continue;
    nearest=home;
    distance=gap;
  }
  const pose=nearest ? housePose(nearest,id) : {x:point.x,depth:point.depth,yaw:0};
  const valid=!!nearest && plan.remainingHouses.includes(nearest) && canPlace(plan,placements,id,pose);
  return {id,valid,pose,house:nearest,replaced:valid ? replacedHouses(plan.remainingHouses,id,pose) : []};
}

export function entrance(id,pose,across=0) {
  return lotPosition(pose,across,footprint(id).length/2+.1);
}
