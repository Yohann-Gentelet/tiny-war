export const MAX_VILLAGE_SEED=0xffffffff;
export const VILLAGE_PROFILE_KEY='tiny-war-village-profile';
export const VILLAGE_DRILLS=['long-shot','close-the-gap','striking-distance','cavalry-charge'];
const profileChange='tiny-war-village-profile-change';
const battleResults=['victory','defeat','draw'];

export const villageLevels=[
  {level:1,name:'Camp',marks:0},
  {level:2,name:'Hamlet',marks:1},
  {level:3,name:'Village',marks:3},
  {level:4,name:'Citadel',marks:6},
  {level:5,name:'Fortified city',marks:10}
];

// Both permanent upgrades cost one mark. Counting them back in also gives
// existing saves their full progress without a second counter to synchronize.
export function villageProgress({marks=0,archeryResearch,lodgeLevel}) {
  const earned=marks+Number(!!archeryResearch)+Number(lodgeLevel===2);
  const stage=villageLevels.findLast(stage=>earned>=stage.marks);
  return {...stage,earned,next:villageLevels[stage.level]};
}

export function newVillageProfile(seed=Math.floor(Math.random()*2**32)) {
  return {
    version:1, seed, marks:0, drills:[], archeryResearch:false, lodgeLevel:1,
    supplies:false, lastBattle:null
  };
}

function isInteger(value,min,max) {
  return Number.isInteger(value) && value>=min && value<=max;
}

export function validVillageProfile(profile) {
  return profile?.version===1
    && isInteger(profile.seed,0,MAX_VILLAGE_SEED)
    && isInteger(profile.marks,0,Number.MAX_SAFE_INTEGER)
    && Array.isArray(profile.drills)
    && new Set(profile.drills).size===profile.drills.length
    && profile.drills.every(drill=>VILLAGE_DRILLS.includes(drill))
    && (profile.archeryResearch===true || profile.archeryResearch===false && !profile.drills.includes('close-the-gap'))
    && isInteger(profile.lodgeLevel,1,2)
    && (profile.supplies===false || profile.supplies===true && profile.lodgeLevel===2)
    && (profile.lastBattle===null || battleResults.includes(profile.lastBattle));
}

function readProfile() {
  try {
    const profile=JSON.parse(window.localStorage.getItem(VILLAGE_PROFILE_KEY));
    if (validVillageProfile(profile)) return profile;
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
    case 'long-shot':
    case 'close-the-gap':
    case 'striking-distance':
    case 'cavalry-charge':
      if (profile.drills.includes(action) || action==='close-the-gap' && !profile.archeryResearch) return profile;
      return {...profile,drills:[...profile.drills,action]};
    case 'research':
      if (profile.archeryResearch || profile.marks<1) return profile;
      return {...profile,marks:profile.marks-1,archeryResearch:true};
    case 'workshop':
      if (profile.lodgeLevel===2 || profile.marks<1) return profile;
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
