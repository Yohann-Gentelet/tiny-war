import {formationColumns,rankStep} from '../../dist/formations.js';
import {soldier} from '../../dist/game.js';

const pitch=rankStep(soldier.radius);
const contact=2*soldier.radius;
const line=(width,depth=1)=>({width,depth,formation:'line'});
const block=(width,depth)=>({width,depth,formation:'block'});
const triple=line(3,3);
const size=shape=>shape.width+'×'+shape.depth;
const rowsHint='Témoin composé de Lignes autonomes de trois soldats, une escouade par rang.';

function scene(id,name,hint,attack=triple,defense=line(3)) {
  return {id,label:id+' · '+name,hint,attack,defense};
}

export const observationScenes=[
  ...[[1,1],[2,1],[3,1],[4,1],[3,3],[6,3]].map(([red,blue],i)=>
    scene('A'+(i+1),'Ligne 3×'+red+' contre 3×'+blue,
      (red>1 ? rowsHint : 'Une Ligne de chaque côté.')+' Suivre les trois contacts du front.',line(3,red),line(3,blue))),
  ...[[3,3,9,1],[4,3,6,2],[4,4,8,2],[4,4,16,1]].map(([w,d,x,z],i)=>
    scene('B'+(i+1),'Bloc '+size(block(w,d))+' contre Ligne '+size(line(x,z)),
      i===3 ? 'Observer les deux passages entre les ailes et le centre repoussé. Comparer à G1–G4.'
        : 'À effectif égal, suivre les ailes bleues au-delà du Bloc rouge.',block(w,d),line(x,z))),
  scene('B5','Ligne 3×3 contre Bloc 3×3',rowsHint,triple,block(3,3)),
  scene('B6','Ligne 6×3 contre Mur 6×3','Les deux formations ont les mêmes porteurs de bouclier.',
    {...line(6,3),role:'shieldbearer'},{...line(6,3),formation:'shield-wall',role:'shieldbearer'}),
  scene('C1','Rangs espacés','Trois Lignes rouges séparées de deux pas de rang.'),
  scene('C2','Deuxième rang de dos','Le deuxième rang rouge commence dos au contact. Suivre son pivot.'),
  scene('C3','Troisième rang détaché','Une Ligne rouge reste à trois pas derrière le deuxième rang.'),
  scene('C4','Attaque de flanc','Les rouges arrivent de gauche sur le côté du carré bleu.',triple,triple),
  scene('C5','Face et flanc','Deux groupes attaquent simultanément le front et le côté gauche des bleus.',line(3,2),triple),
  scene('C6','Perte au deuxième rang','Le rouge central du deuxième rang est déjà tombé. Observer la file centrale.'),
  scene('D1','Passage étroit','Deux barricades encadrent le Bloc 3×3 et la Ligne 3×3 en trois rangs autonomes.',block(3,3),triple),
  scene('D2','Dos au mur','Une barricade ferme le recul des trois défenseurs.'),
  scene('D3','Réserve alliée','Trois alliés au poste touchent le dos des défenseurs.'),
  scene('D4','Piques plantées','Six Lignes de trois attaquent les piques déjà installées.',line(3,6),{...line(3),role:'pikeman'}),
  scene('D5','Percée vers les archers','Les rouges visent les archers à cinq tuiles derrière le front.'),
  scene('D6','Renfort en marche','Une Ligne rouge arrive de quatre tuiles derrière le front et rejoint les deux premières.',line(3,2))
];

export const largeScenes=[
  scene('F1','36 contre 36 · centre','Bloc 6×6 contre Ligne 18×2. Suivre les six files du centre et les ailes libres.',block(6,6),line(18,2)),
  scene('F2','36 contre 36 · front large','Deux Lignes 18×2. Comparer à F1 en étalant les mêmes rouges sur tout le front.',line(18,2),line(18,2)),
  scene('F3','108 contre 108 · trois Blocs','Trois Blocs 6×6 par camp. Chaque Bloc rouge attaque celui qui lui fait face. Suivre les jonctions.',
    {...block(18,6),sections:3},{...block(18,6),sections:3}),
  scene('F4','36 contre 36 · dos au mur','Rejouer F1 avec une barricade derrière le deuxième rang bleu. Examiner les refus au centre.',block(6,6),line(18,2))
].map(scene=>({...scene,fitView:true}));

export const breakthroughScenes=[
  scene('G1','Ligne 16×1 contre Ligne 16×1','Témoin de B4. Étaler les mêmes seize rouges face aux seize bleus en Tenir.',line(16),line(16)),
  {...scene('G2','Bloc 4×4 décalé contre Ligne 16×1','Rejouer B4 avec le Bloc décalé d’un quart de tuile vers la droite. Suivre les quatre contacts.',block(4,4),line(16)),offset:.25},
  scene('G3','Bloc 4×4 contre Ligne 16×1 en Engager','Rejouer B4 en Engager. Suivre les ailes bleues et les quatre gardes du centre.',block(4,4),line(16)),
  {...scene('G4','Bloc 4×4 en marche contre Ligne 16×1','Même affrontement que B4. Les rouges doivent parcourir quatre tuiles avant le choc.',block(4,4),line(16)),approach:4}
].map(scene=>({...scene,fitView:true}));

export const pressureScenes=[
  ...observationScenes,
  scene('E1','Bloc 3×4 contre Bloc 3×2','Suivre les deux rangs bleus et observer quand les rouges occupent le terrain cédé.',block(3,4),block(3,2)),
  scene('E2','Bloc 3×4 contre Bloc 3×2 au mur','Même contact que E1. Une barricade ferme le dos du deuxième rang.',block(3,4),block(3,2)),
  scene('E3','Lignes 3×4 contre 3×2',rowsHint+' Comparer à E1 à effectif et profondeur identiques.',line(3,4),line(3,2)),
  scene('E4','Bloc 3×3 contre Ligne 9×1 en Engager','Comparer à B1. Observer la réponse des ailes bleues au contact central.',block(3,3),line(9)),
  ...largeScenes,
  ...breakthroughScenes
];

// Resize on clear training ground, then move the settled fixture as a whole
// to first contact. The two sides never fight during the resize.
export function placePressureScene(game,scene,engine,executeOrder,options={}) {
  const {id,attack,defense}=scene;
  const red=options.swap ? 0 : 1, blue=1-red;
  const sign=red ? 1 : -1;
  const offset=options.offset??scene.offset??0;
  const separation=options.separation??0;
  function order(team,command) {
    const result=executeOrder(game,team,command);
    if (!result.ok) throw new Error(scene.label+' · '+command.action+' · '+result.reason);
  }
  const groups=[];
  function deploy(team,shape,x,z,angle=0,kind='main') {
    const {width,depth,formation,role,troop='soldier'}=shape;
    const count=width*depth;
    const village=game.villages[team], house=village[troop];
    village[troop]={...house,stock:[{count}],level:role ? 3 : 1,specialization:role};
    try {
      // Neighbouring Blocs need separate staging areas before resizing.
      const parallel=(team===red ? attack : defense).sections;
      const row=parallel ? 0 : groups.filter(g=>g.team===team).length;
      order(team,{action:'deploy',troop,formation,spawn:'home',x:parallel ? x : 0,z:(team ? -1 : 1)*(10+4*row)});
    } finally { village[troop]=house; }
    const squad=game.squads.at(-1);
    const members=game.units.filter(u=>u.squad===squad.id);
    if (members.length!==count) throw new Error(scene.label+' · effectif incorrect');
    groups.push({squad,members,team,shape,x,z,angle,kind});
  }
  function ranks(team,shape,flank=false) {
    const {width,depth,formation,sections=1}=shape;
    const columns=width/sections;
    const part=sections===1 ? shape : block(columns,depth);
    const autonomous=formationColumns(formation,columns*depth,columns)!==columns;
    const side=team===red ? -1 : 1;
    const gap=(scene.charge ? engine.cavalry.range : Math.sqrt(contact**2-offset**2))+(scene.approach??0);
    for (let i=0;i<(autonomous ? depth : 1);i++) {
      let distance=(autonomous ? i : (depth-1)/2)*pitch;
      if (id==='C1') distance*=2;
      if (id==='C3' && i===2) distance+=2*pitch;
      const row=autonomous ? {...part,depth:1} : part;
      if (flank) deploy(team,row,-(defense.width-1)*pitch/2-contact-distance,pitch,sign*Math.PI/2,'flank');
      else for (let j=0;j<sections;j++) {
        const x=(j-(sections-1)/2)*columns*pitch+(team===red ? offset : 0);
        const z=side*(distance+(team===red ? gap : 0)+separation/2);
        deploy(team,row,x,z,id==='C2' && i===1 ? Math.PI : 0);
      }
    }
  }
  for (const team of options.reverse ? [red,blue] : [blue,red]) {
    if (team===blue) ranks(team,defense);
    else {
      if (id!=='C4') ranks(team,attack);
      if (id==='C4' || id==='C5') ranks(team,attack,true);
    }
  }
  if (id==='D3') deploy(blue,line(3),0,contact,0,'reserve');
  if (id==='D5') deploy(blue,{...line(3),troop:'archer'},0,5,0,'reserve');
  if (id==='D6') deploy(red,line(3),offset,-4,0,'reinforcement');
  function settle(ticks) {
    for (let i=0;i<ticks;i++) engine.step(game,.05);
  }
  settle(45);
  for (const {squad,shape,team} of groups) {
    if (formationColumns(shape.formation,squad.ids.length)!==shape.width) {
      order(team,{action:'resize',squad:squad.id,columns:shape.width});
    }
  }
  // Plant only once the resized pike line has taken its new places.
  if (scene.charge && defense.role==='pikeman') settle(45);
  for (const {squad,shape,team} of groups) {
    if (shape.role==='pikeman') order(team,{action:'pikes',squad:squad.id,planted:true});
  }
  settle(100);
  for (const {squad,members,x,z,angle} of groups) {
    const cos=Math.cos(angle), sin=Math.sin(angle);
    // Remove the normal arrival tolerance so all files start exactly aligned.
    for (const u of members) {
      const [dx,dz]=squad.slots[squad.ids.indexOf(u.id)];
      if (squad.reforming || Math.hypot(u.x-squad.x-dx,u.z-squad.z-dz)>.13) {
        throw new Error(scene.label+' · rang non stabilisé');
      }
      u.x=x+dx*cos+dz*sin;
      u.z=sign*z+dz*cos-dx*sin;
      u.heading=(squad.team ? 0 : Math.PI)+angle;
    }
    Object.assign(squad,{x,z:sign*z,defendX:x,defendZ:sign*z,angle});
  }
  function wall(x,z,halfWidth,halfDepth) {
    game.barricades.push({id:++game.serial,team:blue,x,z:sign*z,halfWidth,halfDepth,hp:100});
  }
  if (id==='D1') for (const x of [-7.8,7.8]) wall(x,0,6,6);
  if (id==='D2') wall(0,1.14,6,.60);
  if (id==='E2') wall(0,pitch+1.14,6,.60);
  if (id==='F4') wall(0,pitch+1.14,defense.width*pitch/2,.60);
  const attackers=groups.filter(g=>g.team===red).flatMap(g=>g.members);
  const defenders=groups.filter(g=>g.team===blue && g.kind==='main').flatMap(g=>g.members);
  const front=defenders.filter(u=>Math.abs(u.z-sign*separation/2)<.01).sort((a,b)=>a.x-b.x);
  const center=front[Math.floor((front.length-1)/2)];
  const reserve=groups.find(g=>g.kind==='reserve')?.members??[];
  if (id==='C6') groups.filter(g=>g.team===red)[1].members.find(u=>Math.abs(u.x-offset)<.01).hp=0;
  if (options.deferred) for (const unit of game.units) unit.hit=100;
  const squads=groups.filter(g=>g.team===red).map(g=>g.squad.id);
  if (id==='E4' || id==='G3') order(blue,{action:'posture',squads:[center.squad],posture:'engage'});
  order(red,{action:'posture',squads,posture:'assault'});
  if (scene.charge) order(red,{action:'charge',squad:squads[0],target:center.id});
  else if (attack.sections) {
    for (const {squad,x} of groups.filter(g=>g.team===red)) {
      const target=front.reduce((a,b)=>Math.abs(a.x-x+offset)<=Math.abs(b.x-x+offset) ? a : b);
      order(red,{action:'attack',squads:[squad.id],target:target.id});
    }
  } else order(red,{action:'attack',squads,target:id==='D5' ? reserve[1].id : center.id});
  return {groups,attackers,defenders,front,center,reserve,red,blue,sign};
}
