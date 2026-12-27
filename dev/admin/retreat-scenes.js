export const retreatScenes=[
  {label:'Défenseur isolé',hint:'Suivre le bleu entre deux rouges puis la première entrée rouge une tuile derrière son poste.'},
  {label:'Appui de face',support:true,hint:'Le second bleu regarde le contact. Comparer le premier pas du défenseur isolé.'},
  {label:'Appui de côté',support:true,sideways:true,hint:'Même appui tourné à gauche. Observer sa direction avant la première frappe.'},
  {label:'Trois rangs',support:true,depth:3,hint:'Même appui de face. Le troisième rang peut-il rejoindre le combat ?'},
  {label:'Attaque de flanc',flank:true,hint:'Le bleu regarde à gauche. Les rouges attaquent depuis son côté.'},
  {label:'Dos au mur',wall:true,hint:'Le mur touche presque le dos du bleu. Surveiller les déplacements latéraux.'},
  {label:'Pont simulé',bridge:true,hint:'Deux barricades délimitent un passage de 2,40 tuiles. Suivre la sortie des rouges.'},
  {label:'Percée vers la réserve',breach:true,hint:'Quatre rouges visent la réserve à cinq tuiles. Suivre le premier qui passe derrière le bleu.'},
  {label:'Piques face à la charge',pikes:true,hint:'Piques plantées après 2 s de préparation. Suivre les impacts des trois cavaliers.'},
  {label:'Contact prolongé',passiveHits:true,hint:'Coups différés de 100 s. Observer les allers-retours du bleu vers son poste.'},
  {label:'Neuf en Ligne',ranks:'line',hint:'Après 7,25 s de préparation, suivre le centre des neuf bleus face aux deux rouges.'},
  {label:'Neuf en Bloc',ranks:'block',hint:'Même cible et même préparation. Observer la place disponible devant les deux rangs arrière.'}
];

// Fresh solo training match only. The runner uses the same placement rules.
export function placeRetreatScene(game,scene,engine,executeOrder) {
  function order(team,command) {
    const result=executeOrder(game,team,command);
    if (!result.ok) throw new Error(scene.label+' · '+command.action+' · '+result.reason);
  }
  function deploy(team,x,z,count,troop='soldier',specialization) {
    const village=game.villages[team], house=village[troop];
    village[troop]={...house,stock:[{count}],level:specialization ? 3 : 1,specialization};
    try {
      const formation=team===0 && scene.ranks ? scene.ranks : 'line';
      order(team,{action:'deploy',troop,formation,spawn:'home',x,z});
    } finally { village[troop]=house; }
    const squad=game.squads.at(-1);
    const members=game.units.filter(u=>u.squad===squad.id);
    if (members.length!==count) throw new Error(scene.label+' · effectif incorrect');
    return {squad,members};
  }
  function faceLeft({squad,members}) {
    squad.angle=Math.PI/2;
    for (const unit of members) unit.heading=-Math.PI/2;
  }
  const start=scene.ranks==='block' ? 1.16 : scene.release==='waiting' ? 4 : 0;
  const count=scene.ranks ? 9 : scene.pikes ? 5 : 1;
  const blue=deploy(0,0,start,count,'soldier',scene.pikes ? 'pikeman' : undefined);
  if (scene.ranks) {
    for (let i=0;i<45;i++) engine.step(game,.05);
    if (scene.ranks==='line') order(0,{action:'resize',squad:blue.squad.id,columns:9});
    for (let i=0;i<100;i++) engine.step(game,.05);
  }
  // The replay also compares a completed march with a fresh post at identical match time.
  if (scene.release) {
    if (scene.release==='waiting') order(0,{action:'rally',squads:[blue.squad.id],x:0,z:0});
    for (let i=0;i<100;i++) engine.step(game,.05);
  }
  const front={squad:blue.squad,members:blue.members.filter(u=>u.z<.1)};
  const center=front.members.find(u=>Math.abs(u.x)<.01);
  if (!center) throw new Error(scene.label+' · centre absent');
  if (scene.flank) faceLeft(front);
  for (let row=1;row<(scene.depth??(scene.support ? 2 : 1));row++) {
    const support=deploy(0,0,1.4+(row-1)*1.16,1);
    if (scene.sideways) faceLeft(support);
  }
  const target=scene.breach ? deploy(0,0,5,1).members[0] : center;
  const enemies=scene.pikes ? deploy(1,0,-9,3,'cavalry') : deploy(1,0,-1.08,scene.breach ? 4 : 2);
  function wall(x,z,halfWidth,halfDepth) {
    game.barricades.push({id:++game.serial,team:0,x,z,halfWidth,halfDepth,hp:100});
  }
  if (scene.wall) wall(0,1.14,6,.60);
  if (scene.bridge) for (const x of [-7.2,7.2]) wall(x,0,6,6);
  if (scene.passiveHits) for (const unit of game.units) unit.hit=100;
  if (scene.pikes) {
    order(0,{action:'pikes',squad:front.squad.id,planted:true});
    for (let i=0;i<40;i++) engine.step(game,.05);
    order(1,{action:'charge',squad:enemies.squad.id,target:center.id});
  } else {
    const squads=[enemies.squad.id];
    order(1,{action:'posture',squads,posture:'assault'});
    order(1,{action:'attack',squads,target:target.id});
  }
  return {front:front.members,attackers:enemies.members,center};
}
