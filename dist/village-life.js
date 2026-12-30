import {DAY_MINUTES_PER_SECOND,MINUTES_PER_DAY} from './day-night.js?v=seasons4';
import {isRain} from './weather.js?v=storm-forecast1';
import {villageResidents} from './village-routines.js?v=growth1';
import {wardPoints,wardStalls,wardWells} from './village-wards.js?v=houses1';

const goods={
  bucket:'water',basket:'a basket',sack:'grain',apples:'apples',bread:'loaves',
  cloth:'linen',herbs:'herbs',pots:'bowls',tools:'tools',satchel:'a satchel'
};
const names={
  market:'the market',well:'the well',gardens:'the gardens',chapel:'the chapel',
  cottages:'home',barracks:'the barracks',castle:'the inner gate',gate:'the citadel gate',
  cityGate:'the outer gate',workshop:'the workshop',stables:'the stables'
};
for (const [id,lot] of Object.entries(wardPoints)) names[id]='the '+lot.name.toLowerCase();
for (const id of Object.keys(wardStalls)) names[id]='the '+id.replace('Stall',' stall');
for (const id of wardWells) names[id]='the well';

const leisure={
  green:'Watching a game under the tree',inn:'Sharing a meal',chapel:'Lighting a candle',
  bakery:'Buying a warm roll',orchard:'Resting under the apple trees',flowerStall:'Smelling the lavender',
  cheeseStall:'Sampling cheese',fishStall:'Asking about the catch',clothStall:'Looking at ribbons',
  toolStall:'Looking over the wares',fruitStall:'Choosing an apple',washWell:'Stopping for a drink',
  schoolWell:'Cooling off at the well',bellWell:'Stopping for a drink',forgeWell:'Washing up',
  pottery:'Browsing bowls',apothecary:'Picking up a remedy',weaver:'Looking at new patterns',
  shopper:'Browsing the produce',doctor:'Stopping in for a checkup',smithy:'Asking about repairs',
  washhouse:'Collecting clean laundry',school:'Checking on a pupil',granary:'Checking grain prices'
};
const conversations={
  green:['Trading village news','Catching up'],inn:['Sharing a table','Telling a story'],
  school:['Comparing sums','Sharing a slate'],orchard:['Discussing the harvest','Comparing apples'],
  washhouse:['Catching up over the wash'],market:['Haggling over the price of greens'],
  chapel:['Exchanging quiet greetings'],gardens:['Comparing seedlings']
};
const service={
  doctor:['Checking on','Seeing'],school:['Helping','Taking a lesson with'],
  smithy:['Discussing repairs with','Discussing a repair with'],
  inn:['Serving a meal to','Ordering a meal from'],bakery:['Taking an order from','Ordering bread from'],
  apothecary:['Preparing a remedy for','Consulting'],weaver:['Showing fabric to','Choosing cloth with'],
  pottery:['Showing glazed bowls to','Choosing bowls with']
};
const supplies={apothecary:'herbs',bakery:'bread',granary:'sack',orchard:'apples',
  pottery:'pots',smithy:'tools',washhouse:'cloth',weaver:'cloth'};

function onDuty(person,hour) {
  const {start,end}=person;
  return start<end ? hour>=start && hour<end : hour>=start || hour<end;
}

function headingTo(person,x,depth) {
  return Math.atan2(x-person.x,person.depth-depth);
}

// Keep encounters mutual. Both participants finish the exchange before
// leaving, and the parcel changes hands only once, halfway through.
function meet(a,b,now) {
  const venue=a.venue;
  const host=[a,b].find(p=>p.stop===venue+'Work' || p.stop==='seller' || (p.shop && p.stop===p.home));
  const visitor=host===a ? b : a;
  const delivery=host && visitor.cargo && visitor.visit.cargo && visitor.cargo!=='bucket' &&
    visitor.stop!=='shopper' && (!host.shop || !['tools','satchel'].includes(visitor.cargo));
  const pickup=host && !visitor.cargo && !visitor.visit.cargo &&
    visitor.nextLoad && visitor.nextLoad===supplies[venue];
  const exchange=!!(delivery || pickup);
  const giver=delivery ? visitor : host;
  const item=delivery ? visitor.cargo : visitor.nextLoad;
  const duration=exchange ? 3.8 : 4.5+a.random()*3;
  const end=now+duration;
  const topics=conversations[venue]??['Catching up','Exchanging news','Sharing a joke'];
  const topic=topics[Math.floor(a.random()*topics.length)];
  for (const [person,other] of [[a,b],[b,a]]) {
    let line=topic+' with '+other.name;
    if (exchange) line=(person===giver ? 'Handing '+goods[item]+' to ' : 'Accepting '+goods[item]+' from ')+other.name;
    else if (host && service[venue]) line=service[venue][person===host ? 0 : 1]+' '+other.name;
    person.talk={partner:other.name,start:now,end,line,first:person===a,
      heading:headingTo(person,other.x,other.depth),item:exchange ? item : undefined,giving:person===giver};
    person.leave=Math.max(person.leave,end+.6);
    person.socialAfter=end+9+person.random()*11;
    person.lastPartner=other.id;
  }
}

// A fixed village clock keeps decisions independent of display refresh rate.
// Only route at departures. The renderer consumes poses and never assigns work.
export function createVillageLife({map,dayStart,layout,time:openingTime=0},walk) {
  const {stops,errands,doorsteps,streetDistance}=layout;
  function open(id) {
    if (!id) return true;
    const {venue}=stops[id];
    if (venue==='cottages') return !stops[id].closed && layout.level>=(layout.homes[id] ? 5 : 3);
    if (venue.startsWith('row')) return layout.level===5;
    if (wardStalls[venue]) return layout.level===5 && !!layout.locations.market;
    if (wardWells.includes(venue)) return layout.level===5 && !!layout.locations.well;
    return !!layout.locations[venue] || venue==='campfire' && layout.level<=2 ||
      venue==='gate' && layout.level>=4 || venue==='cityGate' && layout.level===5;
  }
  const people=villageResidents(layout).filter(person=>
    open(person.home) && open(person.shop) && person.round.every(visit=>open(visit.stop))
  ).map(profile=>{
    let state=(map.seed^Math.imul(profile.id,0x9e3779b1))>>>0;
    const random=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
    const start=profile.opens+random()*.72, end=profile.closes+random()*.75;
    const index=profile.shop ? Math.floor(random()*profile.round.length) : 0;
    return {...profile,random,start,end,speed:.48+.15*random(),index,rounds:0,
      stop:profile.round.at(-1).stop??profile.home,asleep:!onDuty({start,end},dayStart/60),
      socialAfter:random()*3,breakAt:45+random()*65,lunch:12+random()*1.25};
  });

  // One reservation per physical spot, including people on the way. The
  // counter stays available to its keeper even when both sides are busy.
  const occupied=new Set();
  function available(id,guest=false) {
    if (!guest && !occupied.has(id)) return id;
    return [id+'Left',id+'Right',id+'Side'].find(key=>stops[key] && !occupied.has(key));
  }

  function arrive(person,now) {
    const {position:[x,depth],face}=stops[person.stop];
    person.x=x;
    person.depth=depth;
    person.path=null;
    person.facing=headingTo(person,...face);
    person.leave=now+person.visit.seconds*(.82+.36*person.random());
    if (person.visit.retire) {
      person.asleep=true;
      occupied.delete(person.stop);
    }
  }

  function depart(person,visit,destination,now,opening=false) {
    const from=person.stop;
    const waking=person.asleep;
    if (!waking && !opening) occupied.delete(from);
    occupied.add(destination);
    person.asleep=false;
    person.stop=destination;
    person.venue=stops[destination].venue;
    person.visit=visit;
    person.waitSince=undefined;
    person.cargo=visit.cargo;
    person.nextLoad=visit.stroll || visit.retire ? undefined : person.round[person.index].cargo;
    person.path=from===destination ? null : errands(from,destination);
    person.distance=0;
    person.spacing=1;
    person.pace=person.speed*(.94+.10*person.random())*(visit.cargo ? .94 : 1);
    // At opening people are already partway through their shifts. New shifts
    // start at the actual doorstep, with no inherited pose from the night before.
    if (opening && person.path && (person.id===-1 || (!destination.endsWith('Work') && person.random()<.66))) {
      person.distance=person.path.length*(.12+person.random()*.8);
      Object.assign(person,walk(person.path,person.distance));
    } else if (waking && person.path) {
      Object.assign(person,walk(person.path,0));
      person.facing=person.heading;
    } else if (opening || !person.path) {
      arrive(person,now);
      if (opening) person.leave*=.25+.75*person.random();
    }
    person.heading??=person.facing;
  }

  // Sample free porches in the neighborhood. A resident may visit a shop
  // on the way back, but never block its regular workers or their deliveries.
  function neighbor(person,nearby=false) {
    const origin=nearby ? person.stop : person.home;
    const [x,z]=stops[origin].position;
    let best, cost=Infinity;
    const start=Math.floor(person.random()*doorsteps.length);
    for (let i=0;i<doorsteps.length;i++) {
      const id=doorsteps[(start+i)%doorsteps.length];
      if (id===person.home || occupied.has(id) || stops[id].venue===stops[person.stop].venue) continue;
      const [a,b]=stops[id].position;
      const gap=(x-a)**2+(z-b)**2;
      if (gap<1 || gap>(cost+2)**2) continue;
      const distance=streetDistance(origin,id);
      if (distance>=cost) continue;
      best=id;
      cost=distance;
      if (cost<(nearby ? 2 : 7)) break;
    }
    return best;
  }

  function work(person,now,hour,opening=false) {
    const visit=person.round[person.index];
    let destination;
    if (visit.stop) destination=!opening && !person.asleep && person.stop===visit.stop ? person.stop : available(visit.stop);
    else {
      if (!visit.cargo && hour>=7 && hour<20 && person.random()<.23) {
        if (streetDistance(person.stop,person.shop)<12) destination=available(person.shop,true);
      }
      destination??=neighbor(person);
    }
    if (!destination) return false;
    person.index=(person.index+1)%person.round.length;
    if (!person.index) person.rounds++;
    depart(person,visit,destination,now,opening);
    if (opening && person.shop && !person.path) person.leave+=person.random()*3;
    if (person.shop && person.venue===person.shop) {
      person.visit={...visit,task:leisure[person.shop]};
    }
    return true;
  }

  function stroll(person,now,wet,meal) {
    const choices=[];
    for (const [id,task] of Object.entries(leisure)) {
      if (!open(id)) continue;
      if (stops[id].venue===person.venue || id===person.lastBreak) continue;
      const destination=available(id,!!person.shop);
      if (!destination) continue;
      const distance=streetDistance(person.stop,id);
      if (distance>14) continue;
      const indoors=['inn','bakery','chapel','pottery','weaver','apothecary'].includes(id);
      if (wet && !indoors) continue;
      const food=['inn','bakery','cheeseStall','fruitStall','green','shopper'].includes(id);
      const cost=(distance+4)*(meal && !food ? 4 : 1)*(.35+person.random());
      choices.push({id,destination,cost,task});
    }
    const choice=choices.sort((a,b)=>a.cost-b.cost)[0];
    if (!choice) return false;
    const {id,destination,task}=choice;
    person.lastBreak=id;
    depart(person,{stop:id,task:wet ? 'Sheltering from the weather' : task,
      seconds:meal ? 19 : 9+person.random()*8,gesture:'rest',stroll:true},destination,now);
    return true;
  }

  // Two neighbors may each be standing on the other's doorstep. After a
  // short wait, free this spot without advancing the unfinished errand.
  function waitForRoom(person,now) {
    person.waitSince??=now;
    person.leave=now+1+person.random();
    if (now-person.waitSince<4) return;
    const spot=layout.level===5 && neighbor(person,true);
    if (spot) depart(person,{task:'Taking a short break',seconds:4,gesture:'rest',stroll:true},spot,now);
  }

  function next(person,now,hour,day,wet) {
    const {random,home}=person;
    if (person.asleep) {
      if (!onDuty(person,hour)) return;
      person.index=0;
      person.stop=home;
      person.breakAt=now+50+random()*80;
      work(person,now,hour);
      return;
    }
    if (!onDuty(person,hour)) {
      if (person.look && hour>=15 && hour<21 && person.evening!==day) {
        person.evening=day;
        if (random()<.58 && stroll(person,now,wet,true)) return;
      }
      if (home===person.stop || available(home)) {
        depart(person,{stop:home,task:'Turning in',seconds:0,retire:true},home,now);
      } else waitForRoom(person,now);
      return;
    }

    // Finish a loaded trip before taking a break. Lunch and the evening
    // outing happen once per day, independently of the length of a round.
    const meal=hour>=person.lunch && hour<14.5 && person.ate!==day;
    if (hour>=7 && hour<20 && person.look && person.rounds && !person.nextLoad && !person.visit.stroll &&
        (meal || now>=person.breakAt)) {
      if (meal) person.ate=day;
      person.breakAt=now+65+random()*85;
      if (stroll(person,now,wet,meal)) return;
    }
    if (!work(person,now,hour)) waitForRoom(person,now);
  }

  // Open midway through independent rounds. Reserve work and home positions
  // before selecting visitors so no guest displaces a resident at startup.
  const starters=people.filter(person=>!person.asleep).sort((a,b)=>a.index-b.index);
  for (const person of starters) {
    if (person.shop && person.index!==1) person.stop=neighbor(person)??person.home;
    if (!work(person,0,dayStart/60,true)) person.asleep=true;
  }
  let tick=0;
  const rate=60;

  // Match a slower walker ahead on the same side of the street. Checking
  // nearby cells ten times a second is enough at village walking speeds.
  function spaceWalkers() {
    const cells=new Map();
    const cell=(x,z)=>Math.floor(x*2)+256*Math.floor(z*2);
    for (const person of people) {
      if (!person.path) continue;
      const key=cell(person.x,person.depth);
      if (!cells.has(key)) cells.set(key,[]);
      cells.get(key).push(person);
    }
    for (const [key,walkers] of cells) {
      for (const person of walkers) {
        const dx=Math.sin(person.heading), dz=-Math.cos(person.heading);
        let gap=.42;
        for (let i=-1;i<=1;i++) for (let j=-1;j<=1;j++) {
          const nearby=cells.get(key+i+256*j);
          if (!nearby) continue;
          for (const other of nearby) {
            const x=other.x-person.x, z=other.depth-person.depth;
            const ahead=x*dx+z*dz;
            if (ahead<=0 || ahead>=gap || Math.abs(x*dz-z*dx)>.18) continue;
            if (Math.cos(person.heading-other.heading)>.8) gap=ahead;
          }
        }
        // Keep moving through junctions even in a dense stream.
        person.spacing=Math.max(.24,1-3*(.42-gap));
      }
    }
  }

  function step(now,minutes,wet) {
    if (tick%6===0) spaceWalkers();
    const day=Math.floor(minutes/MINUTES_PER_DAY), hour=minutes%MINUTES_PER_DAY/60;
    const groups=tick%15===0 ? new Map() : null;
    for (const person of people) {
      if (person.asleep) {
        if (tick%rate===0) next(person,now,hour,day,wet);
        continue;
      }
      if (person.talk && now>=person.talk.end) {
        if (person.talk.item) person.cargo=person.talk.giving ? undefined : person.talk.item;
        person.talk=null;
      }
      if (person.path) {
        const {length}=person.path;
        const remaining=length-person.distance;
        const ease=Math.min(1,.48+Math.min(person.distance,remaining)*3);
        person.distance=Math.min(length,person.distance+person.pace*person.spacing*ease/rate);
        const point=walk(person.path,person.distance);
        person.x=point.x;
        person.depth=point.depth;
        person.facing=point.heading;
        if (person.distance>=length) arrive(person,now);
      } else if (now>=person.leave) next(person,now,hour,day,wet);

      const desired=person.talk?.heading??person.facing;
      const delta=desired-person.heading;
      if (Math.abs(delta)>.001) {
        person.heading+=Math.atan2(Math.sin(delta),Math.cos(delta))*.17;
        if (Math.abs(Math.sin(delta/2))<.001) person.heading=desired;
      }
      if (!groups || person.asleep || person.path || person.talk || !person.look ||
          person.venue==='cottages' || person.socialAfter>now || person.leave-now<1) continue;
      if (!groups.has(person.venue)) groups.set(person.venue,[]);
      const waiting=groups.get(person.venue);
      const index=waiting.findIndex(other=>
        Math.hypot(person.x-other.x,person.depth-other.depth)<.96 &&
        (person.lastPartner!==other.id || now>person.socialAfter+18));
      if (index<0) waiting.push(person);
      else meet(person,waiting.splice(index,1)[0],now);
    }
  }

  function pose(person) {
    const {id,name,job,look,x,depth,heading,venue,visit,talk}=person;
    const moving=!!person.path, now=tick/rate;
    const elapsed=talk ? now-talk.start : 0;
    const speaking=talk && (Math.floor(elapsed/1.65)%2===0)===talk.first;
    const holding=talk?.item ? talk.giving===(elapsed<(talk.end-talk.start)/2) : false;
    const cargo=talk?.item ? (holding ? talk.item : undefined) : person.cargo;
    const place=venue==='campfire' ? 'the campfire' : venue==='castle' && layout.level<=2
      ? 'the camp' : names[venue]??(person.stop===person.home ? 'home' : 'a neighbor’s house');
    let task=talk?.line??visit.task;
    if (moving) {
      const prefix=visit.stroll ? 'Strolling' : cargo ? 'Carrying '+goods[cargo] : 'Walking';
      task=visit.retire ? 'Heading home to rest' : prefix+(place==='home' ? ' home' : ' to '+place);
    }
    const gesture=moving ? 'walk' : talk ? (speaking ? 'speak' : 'listen') : visit.gesture;
    return {id,x,depth,heading,villager:look,militia:!look,cargo,
      activity:{name,job,venue,moving,task,gesture,partner:talk?.partner,exchange:talk?.item}};
  }

  return view=>{
    const target=Math.round((view.time-openingTime)*rate), wet=isRain(view.weather.kind) || view.weather.kind==='snow';
    while (tick<target) {
      const now=++tick/rate;
      step(now,view.dayStart+now*DAY_MINUTES_PER_SECOND,wet);
    }
    return people.filter(person=>!person.asleep).map(pose);
  };
}
