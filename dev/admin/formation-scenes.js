import {executeOrder} from '../../dist/duel-orders.js';
import {step,troops} from '../../dist/game.js';
import {formationSlots,rankStep} from '../../dist/formations.js';

const spacing=rankStep(troops.soldier.radius);
const timing='Les coups sont différés de 100 s pour isoler la course. Suivre la place centrale en rose et la réserve bleue.';
const width='Les coups sont différés de 100 s. Le cavalier rouge vise l’archer derrière le front bleu.';
const infantry='Observer les ailes rouges et la profondeur des réserves bleues à effectif égal.';
const shields='Les archers visent le soldat au centre. Comparer les interceptions de face et de côté dans le journal.';
const cavalry='Comparer les premiers impacts et les cavaliers qui atteignent la cible derrière la brèche.';
const obstacle='Comparer les itinéraires et l’écart entre les premières et les dernières arrivées.';
const screens=[['shield-wall','Mur'],['circle','Cercle']];
const mounted=[['line','Ligne'],['column','Colonne'],['skein','Coin']];

export const formationScenes=[
  {label:'Deux contre un · Assaut',isolated:true,hint:'Le rouge le plus proche fixe le défenseur. Suivre la course du second vers son flanc.'},
  ...[['assault','Assaut'],['engage','Engager'],['hold','Tenir']].map(([posture,name])=>({
    label:'Percée · '+name,posture,hint:'Deux rouges attaquent la Ligne. Le garde central tombe au premier coup. Suivre la course du premier rouge et du remplaçant bleu.'
  })),
  ...[3,1.4,1.05].map(distance=>({
    label:'Relève · départ à '+distance.toLocaleString('fr-FR')+' tuiles',hint:timing,distance
  })),
  ...['front intact','une perte','trois pertes'].map((name,i)=>({
    label:'Cavalier · '+name,hint:width,losses:[0,1,3][i]
  })),
  {label:'Plaine · Ligne',hint:infantry,defense:'line'},
  {label:'Plaine · Bloc',hint:infantry,defense:'block'},
  {label:'Passage · Ligne',hint:infantry,defense:'line',passage:true},
  {label:'Passage · Bloc',hint:infantry,defense:'block',passage:true},
  {label:'Aile · Ligne en Engager',hint:'Suivre les soldats bleus de gauche qui débordent les rouges.',defense:'line',wing:true},
  {label:'Aile · Bloc en Engager',hint:'Suivre les soldats bleus de gauche qui débordent les rouges.',defense:'block',wing:true},
  ...screens.map(([cover,name])=>({label:'Feu frontal · '+name,hint:shields,cover,frontal:true})),
  ...screens.map(([cover,name])=>({label:'Feux croisés · '+name,hint:shields,cover})),
  ...screens.map(([cover,name])=>({label:'Pivot · '+name,cover,pivot:true,
    hint:'Ordre de pivot à 2,10 s sous deux axes de tir. Suivre la cible bleue et les porteurs en mouvement.'})),
  {label:'Obstacle · Ligne',hint:obstacle,archers:'line'},
  {label:'Obstacle · Libre',hint:obstacle,archers:'free'},
  {label:'Obstacle · Ordre dispersé',hint:obstacle,archers:'loose'},
  ...mounted.map(([riders,name])=>({label:'Charge · '+name,hint:cavalry,riders})),
  ...mounted.map(([riders,name])=>({label:'Passage monté · '+name,riders,corridor:true,
    hint:'Ralliement sans charge. Compter les montures qui sortent du passage de 3,60 tuiles.'})),
  ...['face','flanc'].flatMap(pikes=>mounted.map(([riders,name])=>({
    label:'Piques de '+pikes+' · '+name,riders,pikes,
    hint:'La charge débute à 2,00 s, piques installées. Activer les repères de cavalerie et comparer les impacts.'
  })))
];

// Only run on a fresh solo training ground. Use the same placement and
// orders as the cards, with temporary lots for exact, comparable numbers.
export function placeFormationScene(game,scene) {
  function order(team,command) {
    const result=executeOrder(game,team,command);
    if (!result.ok) throw new Error(result.reason || 'Ordre refusé pour '+scene.label);
  }
  function deploy(team,x,z,count,formation='line',troop='soldier',role) {
    const village=game.villages[team], house=village[troop];
    village[troop]={...house,stock:[{count}],level:role ? 3 : 1,specialization:role};
    try {
      order(team,{action:'deploy',troop,formation,spawn:'home',x,z});
    } finally {
      village[troop]=house;
    }
    return game.squads.at(-1);
  }
  function attack(group,target,index=0) {
    order(group.team,{action:'attack',squads:[group.id],target:target.ids[index]});
  }
  function assault(group) {
    order(group.team,{action:'posture',squads:[group.id],posture:'assault'});
  }
  // Both side-on fixtures use a single rank facing -X, before any orders.
  function faceLeft(group) {
    group.angle=group.team ? -Math.PI/2 : Math.PI/2;
    for (const unit of game.units) if (unit.squad===group.id) {
      unit.z=group.z+(group.team ? 1 : -1)*(unit.x-group.x);
      unit.x=group.x;
      unit.heading=-Math.PI/2;
    }
  }
  if (scene.isolated) {
    const guard=deploy(0,0,0,1);
    const pair=deploy(1,spacing/2,-1.1,2);
    assault(pair);
    attack(pair,guard);
  } else if (scene.posture) {
    const front=deploy(0,0,spacing/2,18);
    const pair=deploy(1,spacing/2,-1.1,2);
    game.units.find(unit=>unit.id===front.ids[4]).hp=1;
    order(1,{action:'posture',squads:[pair.id],posture:scene.posture});
    attack(pair,front,4);
  } else if (scene.defense) {
    const line=scene.defense==='line';
    const front=deploy(0,0,(line ? .5 : 1.5)*spacing,16,scene.defense);
    const attackers=deploy(1,scene.wing ? 3*spacing : 0,-5-spacing/2,16);
    if (scene.wing) order(0,{action:'posture',squads:[front.id],posture:'engage'});
    if (scene.passage) for (const x of [-7.16,7.16]) {
      game.barricades.push({id:++game.serial,team:1,x,z:-2.7,halfWidth:6,halfDepth:1.5,hp:100});
    }
    attack(attackers,front,line ? 3 : 1);
  } else if (scene.cover) {
    const screen=deploy(0,1.7,-1.7,18,scene.cover,'soldier','shieldbearer');
    const target=deploy(0,0,0,1);
    const front=deploy(1,0,-8.1,3,'line','archer');
    const flank=deploy(1,scene.frontal ? 0 : 9.2,scene.frontal ? -9.2 : 0,3,'line','archer');
    if (!scene.frontal) faceLeft(flank);
    for (const unit of game.units) if (unit.team===1) unit.hit=2.2;
    attack(front,target);
    attack(flank,target);
    if (scene.pivot) {
      for (let i=0;i<42;i++) step(game,.05);
      order(0,{action:'turn',squad:screen.id,heading:Math.PI/2});
    }
  } else if (scene.archers) {
    const group=deploy(0,0,9,12,scene.archers,'archer');
    game.barricades.push({id:++game.serial,team:0,x:0,z:0,halfWidth:1.75,halfDepth:.6,hp:100});
    order(0,{action:'rally',squads:[group.id],x:0,z:-9});
  } else if (scene.riders) {
    // Equal run-up to the breach, measured from the first rider, not the anchor.
    const start=9+formationSlots(scene.riders,9,troops.cavalry.radius,1)[0][1];
    const group=deploy(1,0,-start,9,scene.riders,'cavalry');
    if (scene.corridor) {
      for (const x of [-13.8,13.8]) {
        game.barricades.push({id:++game.serial,team:1,x,z:0,halfWidth:12,halfDepth:1.5,hp:100});
      }
      order(1,{action:'rally',squads:[group.id],x:0,z:9});
      return;
    }
    let target;
    if (scene.pikes) {
      const flank=scene.pikes==='flanc';
      const guards=deploy(0,0,flank ? 2*spacing : 0,5,'line','soldier','pikeman');
      if (flank) faceLeft(guards);
      order(0,{action:'pikes',squad:guards.id,planted:true});
      for (let i=0;i<40;i++) step(game,.05);
      target=guards.ids[flank ? 4 : 2];
    } else {
      const front=deploy(0,0,0,5);
      for (const u of game.units) if (u.squad===front.id && Math.abs(u.x)<1.5*spacing) u.hp=0;
      target=deploy(0,0,5,1,'free','archer').ids[0];
    }
    order(1,{action:'charge',squad:group.id,target});
  } else {
    const race=scene.distance!==undefined;
    const front=deploy(0,0,race ? spacing/2 : 0,race ? 18 : 5);
    const target=deploy(0,0,5,1,'free','archer');
    const group=deploy(1,0,-(scene.distance??5),1,'free',race ? 'soldier' : 'cavalry');
    const losses=scene.losses??1;
    for (const unit of game.units) {
      if (unit.squad===front.id && Math.abs(unit.z)<.01 && Math.abs(unit.x)<losses*spacing/2) unit.hp=0;
      unit.hit=100;
    }
    assault(group);
    attack(group,target);
  }
}
