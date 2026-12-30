import {availableBuildings,canPlace,validPose,villageProgress} from './village-placement.js?v=houses1';
import {migrateVillageBuildings} from './village-map.js?v=houses1';
export {availableBuildings,villageProgress,villageLevels} from './village-placement.js?v=houses1';

export const MAX_VILLAGE_SEED=0xffffffff;
export const VILLAGE_PROFILE_KEY='tiny-war-village-profile';
const profileChange='tiny-war-village-profile-change';
const battleResults=['victory','defeat','draw'];

// Revalidate the exact preview against the most recent saved buildings.
export function buildVillage(profile,plan,id,pose) {
  if (profile.seed!==plan.seed || villageProgress(profile).level!==plan.level ||
      !canPlace(plan,profile.placements,id,pose)) return profile;
  const {x,depth,yaw}=pose;
  return {...profile,placements:{...profile.placements,[id]:{x,depth,yaw}}};
}

function validPlacements(placements) {
  const ids=availableBuildings(5);
  return !!placements && typeof placements==='object' && !Array.isArray(placements) &&
    Object.entries(placements).every(([id,pose])=>ids.includes(id) && validPose(pose));
}

export function newVillageProfile(seed=Math.floor(Math.random()*2**32)) {
  return {
    version:3, seed, marks:0, lodgeLevel:1,
    supplies:false, lastBattle:null, placements:{}
  };
}

function isInteger(value,min,max) {
  return Number.isInteger(value) && value>=min && value<=max;
}

export function validVillageProfile(profile) {
  return profile?.version===3
    && validPlacements(profile.placements)
    && isInteger(profile.seed,0,MAX_VILLAGE_SEED)
    && isInteger(profile.marks,0,Number.MAX_SAFE_INTEGER)
    && isInteger(profile.lodgeLevel,1,2)
    && (profile.supplies===false || profile.supplies===true && profile.lodgeLevel===2)
    && (profile.lastBattle===null || battleResults.includes(profile.lastBattle));
}

function readProfile() {
  try {
    let profile=JSON.parse(window.localStorage.getItem(VILLAGE_PROFILE_KEY));
    if (profile && profile.placements===undefined) profile.placements={};
    // Refund the mark spent on the retired archery exercise.
    if (profile?.version===1 && isInteger(profile.marks,0,Number.MAX_SAFE_INTEGER)) {
      const {archeryResearch,drills,...saved}=profile;
      const marks=Math.min(Number.MAX_SAFE_INTEGER,saved.marks+Number(archeryResearch===true));
      profile={...saved,version:2,marks};
    }
    if (validVillageProfile(profile)) return profile;
    // Legacy profiles assigned a building name to a plot or saved a free
    // pose. Imported buildings adopt a compatible house's street frontage.
    if ([2,3].includes(profile?.version) && validVillageProfile({...profile,version:3,placements:{}}) &&
        profile.placements && typeof profile.placements==='object' && !Array.isArray(profile.placements) &&
        Object.values(profile.placements).every(value=>typeof value==='string' || validPose(value))) {
      return {...profile,version:3,placements:migrateVillageBuildings(profile)};
    }
  } catch { /* The village can run with a profile kept in memory. */ }
}

export function createVillageStore() {
  const saved=readProfile();
  let current=saved??newVillageProfile(), persistent=Boolean(saved);
  const subscribers=new Set();

  function notify() {
    for (const subscriber of subscribers) subscriber(current,persistent);
  }

  function save(profile) {
    if (!validVillageProfile(profile)) throw new TypeError('Invalid village profile.');
    current=profile;
    try {
      window.localStorage.setItem(VILLAGE_PROFILE_KEY,JSON.stringify(profile));
      persistent=true;
    } catch { persistent=false; }
    notify();
    window.dispatchEvent(new CustomEvent(profileChange,{detail:{source:save,profile,persistent}}));
    return persistent;
  }

  if (!saved) save(current);
  window.addEventListener(profileChange,({detail})=>{
    if (detail.source===save || !validVillageProfile(detail.profile)) return;
    current=detail.profile;
    persistent=detail.persistent;
    notify();
  });
  window.addEventListener('storage',event=>{
    if (event.key!==VILLAGE_PROFILE_KEY) return;
    const updated=readProfile();
    if (!updated) return;
    current=updated;
    persistent=true;
    notify();
  });

  return {
    get profile() { return current; },
    get persistent() { return persistent; },
    save,
    update(change) {
      // Re-read before changing progress in case another tab just saved.
      const base=persistent ? readProfile()??current : current;
      const next=change(base);
      if (next!==base) return save(next);
      return persistent;
    },
    subscribe(listener) { subscribers.add(listener); }
  };
}

export function applyVillageAction(profile,action) {
  switch (action) {
    case 'workshop':
      if (profile.lodgeLevel===2 || profile.marks<1 ||
          !profile.placements.workshop || !profile.placements.archery) return profile;
      return {...profile,marks:profile.marks-1,lodgeLevel:2};
    case 'supplies':
      if (profile.lodgeLevel!==2) return profile;
      return {...profile,supplies:!profile.supplies};
    default:
      return profile;
  }
}

export function recordVillageBattle(profile,result,{solo=false,prepared=false}={}) {
  if (!battleResults.includes(result)) return profile;
  return {...profile,lastBattle:result,marks:Math.min(Number.MAX_SAFE_INTEGER,profile.marks+Number(solo)),
    supplies:prepared ? false : profile.supplies};
}
