export {placePressureScene as placeChargeScene} from './pressure-scenes.js';

function charge(id,name,hint,defense,riders=3) {
  return {
    id,label:id+' · '+riders+' cavaliers contre '+name,hint,fitView:true,charge:true,
    attack:{troop:'cavalry',width:riders,depth:1,formation:'line'},defense,
    approach:10.65
  };
}

export const chargeScenes=[
  charge('H1','Ligne 9×1','Suivre les trois cavaliers rouges au centre de la Ligne bleue en Tenir, puis leur retour.',
    {width:9,depth:1,formation:'line'}),
  charge('H2','Bloc 5×3','Observer si les deux rangs de soutien empêchent le passage des cavaliers.',
    {width:5,depth:3,formation:'block'}),
  charge('H3','Piques 9×1','Même approche que H1. Les piquiers ont déjà planté leurs piques.',
    {width:9,depth:1,formation:'line',role:'pikeman'}),
  charge('H4','Ligne 17×1','Comparer les cavaliers du centre et des ailes sur un front plus large.',
    {width:17,depth:1,formation:'line'},9)
];

