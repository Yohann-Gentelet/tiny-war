import assert from 'node:assert/strict';

const rounded = value => Number(value.toFixed(5));
const distance = (a,b) => Math.hypot(a.x-b.x,a.z-b.z);
const angleError = (from,to) => Math.abs(Math.atan2(Math.sin(to-from),Math.cos(to-from)));
const bearing = (unit,target) => Math.atan2(target.x-unit.x,target.z-unit.z);
const center = units => ({x:units.reduce((sum,u)=>sum+u.x,0)/units.length,
  z:units.reduce((sum,u)=>sum+u.z,0)/units.length});

export function pikeScenario(degrees,action='attack') {
  const angle=degrees*Math.PI/180;
  const direction=degrees===0 ? 'front' : degrees===180 ? 'rear' : String(degrees);
  return {
    name:`pikes-${direction}${action==='charge' ? '-charge' : ''}`, steps:145,
    setup({game,team,reversed,deploy,place,order}) {
      const advance=team ? 1 : -1;
      const makePike=()=>deploy(team,{role:'pikeman',level:3});
      const makeAttacker=()=>deploy(1-team,{type:'cavalry'});
      const attackerSquad=reversed ? makeAttacker() : null;
      const pikeSquad=makePike();
      const riderSquad=attackerSquad??makeAttacker();
      const [pike]=place(pikeSquad,0,0);
      const [rider]=place(riderSquad,degrees===180 ? 0 : 7*Math.sin(angle),7*advance*Math.cos(angle));
      assert.equal(pike.role,'pikeman');
      // Start the rider facing its target in both cases, so reversing the approach
      // does not add a cavalry pivot to the observed defense time.
      rider.heading=bearing(rider,pike);
      riderSquad.angle=rider.heading-(rider.team ? 0 : Math.PI);
      const plantedHeading=pike.heading;
      const initialError=angleError(plantedHeading,bearing(pike,rider));
      assert.ok(Math.abs(initialError-Math.abs(angle))<1e-8);
      order(team,{action:'pikes',squad:pikeSquad.id,planted:true});

      let attackAt, firstBlow=null, firstReceived=null;
      let previousHeading=pike.heading, previousBearing=bearing(pike,rider);
      let previousPikeHp=pike.hp, previousRiderHp=rider.hp;
      const start={x:pike.x,z:pike.z};
      let maximumDisplacement=0;
      const contact=(loss)=>({delay:rounded(game.time-attackAt),loss:rounded(loss),
        headingBefore:rounded(previousHeading),headingAfter:rounded(pike.heading),
        turnFromPlantedBefore:rounded(angleError(plantedHeading,previousHeading)),
        turnFromPlantedAfter:rounded(angleError(plantedHeading,pike.heading)),
        targetErrorBefore:rounded(angleError(previousHeading,previousBearing)),
        targetErrorAfter:rounded(angleError(pike.heading,bearing(pike,rider))),
        distance:rounded(distance(pike,rider)), stagger:rounded(rider.stagger??0)});
      return {
        pike,rider,riderSquad,
        afterStep() {
          if (attackAt===undefined && pike.planted) {
            assert.equal(pike.hp,previousPikeHp);
            assert.equal(rider.hp,previousRiderHp);
            assert.ok(angleError(pike.heading,plantedHeading)<1e-8);
            assert.ok(angleError(rider.heading,bearing(rider,pike))<1e-8);
            attackAt=game.time;
            order(1-team,action==='charge' ? {action,squad:riderSquad.id,target:pike.id}
              : {action,squads:[riderSquad.id],target:pike.id});
          }
          if (attackAt!==undefined) {
            if (!firstBlow && rider.hp<previousRiderHp) firstBlow=contact(previousRiderHp-rider.hp);
            if (!firstReceived && pike.hp<previousPikeHp) firstReceived=contact(previousPikeHp-pike.hp);
          }
          maximumDisplacement=Math.max(maximumDisplacement,distance(start,pike));
          previousHeading=pike.heading;
          previousBearing=bearing(pike,rider);
          previousPikeHp=pike.hp;
          previousRiderHp=rider.hp;
        },
        result() {
          assert.ok(attackAt!==undefined,'The pikes must be installed before the attacking order');
          assert.ok(firstBlow || firstReceived,'The attacking order must produce melee contact');
          return {plantedAt:rounded(attackAt),plantedHeading:rounded(plantedHeading),initialTargetError:rounded(initialError),
            firstBlow,firstReceived,maximumDisplacement:rounded(maximumDisplacement),pikeStillPlanted:Boolean(pike.planted)};
        }
      };
    }
  };
}

function casualties(rear) {
  return {
    name:rear ? 'line-rear-losses' : 'line-front-losses', steps:60,singleSquad:true,
    setup({game,team,deploy,place}) {
      const squad=deploy(team,{count:18,formation:'line'});
      const units=place(squad,0,0);
      const slots=squad.slots.map(slot=>[...slot]);
      const originalAnchor={x:squad.x,z:squad.z};
      assert.equal(slots.length,18);
      assert.ok(slots.slice(0,9).every(([,z])=>z===slots[0][1]));
      assert.ok(slots.slice(9).every(([,z])=>z===slots[9][1]));
      assert.ok((slots[0][1]-slots[9][1])*(team ? 1 : -1)>0);
      const spacing=slots[1][0]-slots[0][0];
      assert.ok(spacing>0);
      const seatIds=[...squad.ids];
      const members=seatIds.map(id=>units.find(unit=>unit.id===id));
      const victims=[(rear ? 9 : 0)+3,(rear ? 9 : 0)+4];
      assert.ok(members.every((unit,i)=>distance(unit,{x:squad.x+slots[i][0],z:squad.z+slots[i][1]})<1e-8));
      // Controlled fatalities exercise the ordinary end-of-step removal of units and slots.
      // No opposing squad is present, so pursuit or another blow cannot move the surviving ranks.
      for (const i of victims) members[i].hp=0;

      const cellName=i=>`${i<9 ? 'front' : 'rear'}-${i%9+1}`;
      const sameSlot=(a,b)=>a[0]===b[0] && a[1]===b[1];
      function measure() {
        const survivors=game.units.filter(unit=>unit.squad===squad.id);
        const vacantSlots=slots.flatMap((slot,i)=>squad.slots.some(current=>sameSlot(current,slot)) ? [] : [cellName(i)]);
        const preservedAssignments=squad.ids.filter((id,i)=>sameSlot(squad.slots[i],slots[seatIds.indexOf(id)])).length;
        const occupancy=slots.map(([x,z])=>{
          const position={x:originalAnchor.x+x,z:originalAnchor.z+z};
          const occupant=survivors.find(unit=>distance(unit,position)<spacing/2);
          return occupant ? cellName(seatIds.indexOf(occupant.id)) : null;
        });
        return {survivors:survivors.length,assignedSlots:squad.slots.length,vacantSlots,preservedAssignments,
          physicalOccupancy:[occupancy.slice(0,9),occupancy.slice(9)],cohesive:squad.cohesive};
      }
      let firstStep;
      return {
        afterStep(tick) { if (tick===1) firstStep=measure(); },
        result() {
          assert.equal(members.filter(unit=>unit.hp===0).length,2);
          return {imposedLosses:victims.map(cellName),afterFirstStep:firstStep,afterThreeSeconds:measure()};
        }
      };
    }
  };
}

function interception(formation) {
  return {
    name:`arrows-with-${formation}`, steps:60,
    setup({engine,game,team,reversed,deploy,place,order}) {
      const advance=team ? 1 : -1;
      const makers=[()=>deploy(team,{type:'archer',level:3}),
        ()=>deploy(team,{role:'shieldbearer',level:3,x:7,formation}),
        ()=>deploy(1-team,{type:'archer'})];
      const squads=[];
      for (const index of reversed ? [2,1,0] : [0,1,2]) squads[index]=makers[index]();
      const [protectedSquad,shieldSquad,archerSquad]=squads;
      const protectedUnits=place(protectedSquad,0,0);
      const [shield]=place(shieldSquad,0,1.4*advance);
      const [archer]=place(archerSquad,0,9*advance);
      const [target]=protectedUnits;
      target.hit=60;
      assert.equal(target.type,'archer');
      assert.equal(shield.role,'shieldbearer');
      assert.ok(angleError(shield.heading,bearing(shield,archer))<1e-8);
      order(1-team,{action:'attack',squads:[archerSquad.id],target:target.id});

      const startingCenter=center(protectedUnits), shieldStart={x:shield.x,z:shield.z};
      const targetHp=target.hp, shieldHp=shield.hp;
      let shot,impact,oneSecond=null;
      const movement=()=>({protectedAdvance:rounded((center(protectedUnits).z-startingCenter.z)*advance),
        protectedDisplacement:rounded(distance(center(protectedUnits),startingCenter)),
        shieldAdvance:rounded((shield.z-shieldStart.z)*advance),shieldDisplacement:rounded(distance(shield,shieldStart)),
        protectedEngaged:protectedSquad.engaged,shieldEngaged:shieldSquad.engaged});
      return {
        afterStep() {
          if (!shot) {
            const arrow=game.arrows.find(arrow=>arrow.source===archer.id);
            if (arrow) {
              assert.equal(arrow.target,target.id,'The shot must aim at the same protected archer');
              assert.equal(arrow.missed,false,'The seeded shot must reach its target or an intercepting shield');
              shot={release:rounded(arrow.start),flight:rounded(arrow.end-arrow.start),distance:rounded(distance(arrow,target))};
              // Observe the response to a single actual projectile, without subsequent volleys.
              archer.hit=60;
            }
          }
          if (!impact && (target.hp<targetHp || shield.hp<shieldHp)) {
            impact={time:rounded(game.time),targetLoss:rounded(targetHp-target.hp),shieldLoss:rounded(shieldHp-shield.hp),...movement()};
          }
          if (impact && !oneSecond && game.time+1e-8>=impact.time+1) oneSecond=movement();
        },
        result(events) {
          assert.ok(shot && impact,'The real archer must fire and inflict a loss');
          assert.ok(oneSecond,'Observe one full second after the impact');
          const projectiles=events.filter(event=>event.type==='impact')
            .flatMap(event=>event.hits.filter(hit=>hit.kind==='projectile').map(hit=>({event,hit})));
          assert.equal(projectiles.length,1);
          const [{event,hit}]=projectiles;
          assert.equal(event.target.id,shield.id);
          assert.equal(hit.attacker.id,archer.id);
          assert.equal(hit.aimedTarget.id,target.id);
          assert.equal(hit.intercepted,true);
          assert.equal(impact.targetLoss,0);
          assert.equal(impact.shieldLoss,rounded(engine.troopStats(archer.type,archer.level).attack
            *(1-engine.troopStats(shield.type,shield.level).resistance)));
          assert.equal(oneSecond.protectedDisplacement,0);
          assert.equal(oneSecond.shieldDisplacement,0);
          assert.equal(movement().protectedDisplacement,0);
          assert.equal(movement().shieldDisplacement,0);
          return {shot,impact,oneSecondAfterImpact:oneSecond,atThreeSeconds:movement()};
        }
      };
    }
  };
}

export function defenseScenarios() {
  return [pikeScenario(0),pikeScenario(180),casualties(false),casualties(true),interception('free'),interception('shield-wall')];
}
