// Arrival tasks are local to the destination. A load is carried on the way
// there, so neighboring visits describe a pickup followed by a delivery.
function visit(stop,task,seconds,cargo,gesture='work') {
  return {stop,task,seconds,cargo,gesture};
}

function resident(id,name,job,look,home,round,opens=7,closes=18) {
  return {id,name,job,look,home,round,opens,closes};
}

export const villagers=[
  resident(-1,'Rowan','Gate guard',null,'barracks',[
    visit('gate','Watching the gate',6),visit('ward','Checking the inner gate',4),
    visit('barracks','Reporting to the barracks',5)
  ]),
  resident(-2,'Ada','Stable guard',null,'barracksWatch',[
    visit('stables','Checking the stable doors',8),visit('barracksWatch','Standing watch',9)
  ]),
  resident(-7,'Mara','Greengrocer','ochre','westHome',[
    visit('seller','Sorting produce at the stall',28,'basket'),
    visit('workshop','Collecting repaired crates',6)
  ],6,17),
  resident(-8,'Tobin','Market gardener','green','westHome',[
    visit('gardenDelivery','Picking greens',8,'basket'),
    visit('delivery','Dropping off the harvest',6,'basket')
  ],6,17),
  resident(-9,'Elsie','Water carrier','blue','westHome',[
    visit('well','Drawing water',7,'bucket'),visit('gardenWater','Watering the beds',7,'bucket'),
    visit('westHome','Resting on the step',6,undefined,'rest')
  ]),
  resident(-10,'Hugh','Sexton','rust','eastHome',[
    visit('chapel','Tending the candles',12),visit('shopper','Choosing food for supper',6,'basket'),
    visit('eastHome','Putting away the shopping',7,'basket')
  ]),
  resident(-11,'Nell','Gardener','green','eastHome',[
    visit('garden','Tending the beds',20,'bucket'),visit('wellNorth','Drawing water',6,'bucket')
  ]),
  resident(-12,'Iris','Doctor','doctor','herbHouse',[
    visit('doctorWork','Preparing clean dressings',44),
    visit('apothecary','Collecting salves',8),visit('doctorWork','Putting away remedies',14,'herbs'),
    visit('herbHouse','Making a house call',9,'satchel')
  ],8,20),
  resident(-13,'Bryn','Apothecary','teal','herbHouse',[
    visit('apothecaryWork','Grinding dried herbs',47),visit('flowerStall','Choosing fresh lavender',7),
    visit('apothecaryWork','Hanging herbs to dry',17,'herbs'),visit('doctor','Delivering a prescription',8,'herbs')
  ]),
  resident(-14,'Kit','Baker','baker','millHouse',[
    visit('bakeryWork','Kneading dough',42),visit('granary','Collecting flour',6),
    visit('bakeryWork','Filling the flour bin',12,'sack'),visit('bakeryWork','Turning the loaves',24)
  ],5,16),
  resident(-15,'Otis','Grain keeper','ochre','millHouse',[
    visit('granaryWork','Weighing sacks of grain',35),visit('cityGate','Checking a cartload',8),
    visit('granaryWork','Stacking sacks',19,'sack')
  ],6,17),
  resident(-16,'Faye','Innkeeper','plum','gateHouse',[
    visit('innWork','Laying out bowls',43),visit('cheeseStall','Buying a round of cheese',6),
    visit('innWork','Setting out the cheese',28,'basket')
  ],10,23),
  resident(-17,'Alma','Schoolteacher','blue','schoolHouse',[
    visit('schoolWork','Reading a fable aloud',37,undefined,'teach'),
    visit('schoolWell','Refilling the water jug',8,'bucket'),
    visit('schoolWork','Setting out slates for sums',27,'bucket')
  ],8,16),
  resident(-18,'Edwin','Blacksmith','smith','smithHouse',[
    visit('smithyWork','Hammering out horseshoes',39,undefined,'hammer'),
    visit('forgeWell','Filling the quench tub',7,'bucket'),visit('smithyWork','Cooling a wheel rim',18,'bucket'),
    visit('toolStall','Dropping off sharpened shears',7,'tools')
  ],6,18),
  resident(-19,'Rose','Weaver','plum','clayHouse',[
    visit('weaverWork','Winding dyed yarn',40),visit('clothStall','Bringing out fresh cloth',9,'cloth'),
    visit('weaverWork','Threading the loom',28)
  ]),
  resident(-20,'Perrin','Potter','ochre','clayHouse',[
    visit('potteryWork','Shaping water jugs',34),visit('bellWell','Drawing water for clay',8,'bucket'),
    visit('potteryWork','Mixing clay',11,'bucket'),visit('potteryWork','Glazing bowls',24)
  ]),
  resident(-21,'Annis','Laundress','blue','linenHouse',[
    visit('washhouseWork','Scrubbing the inn’s sheets',26),visit('washWell','Fetching rinse water',7,'bucket'),
    visit('washhouseWork','Rinsing linen',12,'bucket'),visit('washhouseWork','Folding sheets',17)
  ],6,17),
  resident(-22,'Joss','Orchard keeper','green','appleHouse',[
    visit('orchardWork','Picking ripe apples',32),visit('school','Sharing apples with the class',7,'apples'),
    visit('schoolWell','Filling a pail for the saplings',6,'bucket'),visit('orchardWork','Watering young trees',12,'bucket')
  ],6,16),
  resident(-23,'Bess','Bread seller','ochre','marketHouse',[
    visit('bakery','Collecting warm loaves',7),visit('inn','Delivering bread for the kitchen',9,'bread'),
    visit('bellWell','Stopping for a drink',5,undefined,'rest')
  ],6,16),
  resident(-24,'Silas','Carter','rust','gateHouse',[
    visit('granary','Unloading grain',9,'sack'),visit('cityGate','Meeting a farm cart',11)
  ],6,18),
  resident(-25,'Win','Herb gatherer','green','linenHouse',[
    visit('doctor','Having a sore wrist checked',9),visit('flowerStall','Sorting bunches of mint',21),
    visit('apothecary','Bringing fresh cuttings',6,'herbs')
  ]),
  resident(-26,'Ida','Linen maid','teal','linenHouse',[
    visit('washhouse','Gathering folded linen',8),visit('doctor','Leaving fresh dressings',7,'cloth'),
    visit('washWell','Washing out a pail',6,'bucket')
  ]),
  resident(-27,'Tom','Pupil','ochre','schoolHouse',[
    visit('school','Practicing sums',25),visit('schoolWell','Taking a water break',7,undefined,'rest'),
    visit('orchard','Looking for windfalls',11)
  ],8,15),
  resident(-28,'Wren','Pupil','plum','appleHouse',[
    visit('orchard','Helping sort apples',12),visit('school','Practicing letters',28),
    visit('schoolWell','Playing by the well',8,undefined,'rest')
  ],8,15),
  resident(-29,'Vera','Tool merchant','blue','smithHouse',[
    visit('toolStall','Laying out knives and shears',27,'tools'),visit('smithy','Collecting repaired tools',10)
  ]),
  resident(-30,'Lin','Tailor','teal','bellHouse',[
    visit('weaver','Choosing thread',8),visit('clothStall','Fitting a sleeve',18,'cloth'),
    visit('green','Mending a coat in the shade',12)
  ]),
  resident(-31,'Oren','Kitchen porter','rust','bellHouse',[
    visit('pottery','Collecting new bowls',8),visit('inn','Carrying bowls to the kitchen',9,'pots'),
    visit('fishStall','Checking the catch',9)
  ],9,21),
  resident(-32,'May','Fruit seller','plum','marketHouse',[
    visit('fruitStall','Selling apples',29,'apples'),visit('orchard','Filling a crate with apples',9)
  ],7,17),
  resident(-33,'Ellis','Dairy farmer','ivory','millHouse',[
    visit('cheeseStall','Cutting cheese to order',26),visit('bakery','Trading cheese for bread',9,'basket'),
    visit('millHouse','Bringing lunch home',6,'bread')
  ],6,17),
  resident(-34,'Ned','Fishmonger','blue','gateHouse',[
    visit('fishStall','Wrapping the catch',25),visit('inn','Bringing fish for the stew',8,'basket'),
    visit('bellWell','Rinsing the basket',6,'bucket')
  ],6,17),
  resident(-35,'Pearl','Messenger','plum','bellHouse',[
    visit('green','Reading the notices',8,undefined,'rest'),visit('cityGate','Taking in letters',7),
    visit('school','Delivering a letter',8,'satchel'),visit('inn','Leaving a note for the carter',7,'satchel')
  ],8,19),
  resident(-36,'Ash','Smith’s apprentice','ochre','smithHouse',[
    visit('smithy','Learning to set rivets',14),visit('pottery','Repairing the kiln door',11,'tools'),
    visit('forgeWell','Fetching water',7,'bucket'),visit('smithy','Refilling the trough',7,'bucket')
  ]),
  resident(-37,'June','Cook','green','marketHouse',[
    visit('inn','Preparing stew',17),visit('fruitStall','Buying apples for a pie',6),
    visit('inn','Slicing apples',10,'apples'),visit('bakery','Checking the pie in the oven',7)
  ],9,21),
  resident(-38,'Elin','Dyer','rust','clayHouse',[
    visit('clothStall','Choosing linen to dye',8),visit('washhouse','Rinsing dyed cloth',12,'cloth'),
    visit('weaver','Showing the finished dye',8,'cloth')
  ]),
  resident(-39,'Finn','Lamplighter','ochre','gateHouse',[
    visit('green','Checking the lanterns',9),visit('inn','Trimming the wicks',7),
    visit('cityGate','Tending the gate lights',8),visit('granary','Checking the night watch',6)
  ],17,6),
  resident(-40,'Cora','Night watch',null,'barracks',[
    visit('cityGate','Keeping watch at the outer gate',20),visit('gate','Patrolling the citadel',12),
    visit('inn','Checking on late arrivals',10)
  ],19,7),
  resident(-41,'Sal','Night porter','plum','gateHouse',[
    visit('innWork','Making up beds for travelers',32),visit('cityGate','Meeting late arrivals',12),
    visit('innWork','Carrying a guest’s bag',16,'satchel')
  ],23,10),
  resident(-42,'Della','Midwife','doctor','herbHouse',[
    visit('doctorWork','Preparing for night calls',21),visit('linenHouse','Visiting a new family',17,'satchel'),
    visit('washhouse','Collecting clean linen',7),visit('doctorWork','Folding blankets',9,'cloth')
  ],20,8),
  resident(-43,'Abel','Kiln tender','rust','clayHouse',[
    visit('potteryWork','Banking the kiln fire',19),visit('smithy','Checking the embers',8),
    visit('forgeWell','Filling a fire bucket',7,'bucket'),visit('potteryWork','Setting water by the kiln',7,'bucket')
  ],18,6),
  resident(-44,'Orla','Night baker','baker','millHouse',[
    visit('bakeryWork','Mixing tomorrow’s dough',24),visit('granary','Collecting flour',8),
    visit('bakeryWork','Filling the flour bin',8,'sack')
  ],22,5),
  resident(-45,'Giles','Watchman',null,'smithHouse',[
    visit('smithy','Checking the forge shutters',7),visit('schoolWell','Walking the north wall',9),
    visit('orchard','Checking the orchard fence',7)
  ],18,7),
  resident(-46,'Ruth','Traveler','teal','gateHouse',[
    visit('inn','Asking for a room',12),visit('bellWell','Refilling a flask',8),
    visit('green','Resting under the tree',14,undefined,'rest')
  ],21,5)
];

// Before the outer wards open, use only rounds served by the inner lanes.
export function villageResidents({level,doorsteps,seed}) {
  if (level===5) return [...villagers,...households(doorsteps,seed)];
  if (level<=2) {
    const campers=[
      resident(-1,'Rowan','Scout',null,'command',[
        visit('hearth','Tending the fire',9),visit('command','Standing watch',6)
      ],5,21),
      resident(-40,'Cora','Night watch',null,'command',[
        visit('hearth','Banking the coals',7),visit('command','Keeping watch',10)
      ],20,6),
      resident(-9,'Elsie','Camp cook','blue','lookout',[
        visit('fireside','Cooking over the fire',12),visit('lookout','Sorting provisions',5,'basket')
      ],5,22)
    ];
    if (level===2) campers.push(villagers.find(person=>person.home==='barracksWatch'),
      resident(-7,'Mara','Carpenter','ochre','workshop',[
        visit('well','Drawing water',5),visit('workshop','Soaking the planks',9,'bucket')
      ]));
    return campers;
  }
  const homes=['westHome','eastHome','barracksWatch'];
  const locals=villagers.filter(person=>homes.includes(person.home));
  if (level===4) locals.push(villagers.find(person=>person.id===-1));
  locals.push(resident(-40,'Cora','Night watch',null,'barracks',[
    visit('well','Checking the well',8),visit('barracks','Reporting for duty',7)
  ],18,7));
  return locals;
}

// Households are stable across reloads. Given names and family names form
// unique pairs so a conversation always identifies its two participants.
const given='Agnes Bram Clara Davy Edith Felix Grace Hal Ivy Jasper Kate Lew Mabel Noel Olive Pip Robin Sybil Theo Una Violet Will Yara Zed Alden Beth Colin Dora Ewan Fern Gwen Henri'.split(' ');
const families='Brook Clay Dale Field Grove Hill Lake Marsh Moss North Oak Reed Stone Vale Wood'.split(' ');
const trades=[
  ['Carpenter','Cutting boards','Fitting a shutter','tools','smithy'],
  ['Baker’s helper','Preparing dough','Dropping off loaves','bread','bakery'],
  ['Seamstress','Sewing a hem','Delivering a coat','cloth','weaver'],
  ['Herbalist','Bundling mint','Delivering herbs','herbs','apothecary'],
  ['Farmhand','Sorting seed','Delivering grain','sack','granary'],
  ['Grocer','Weighing produce','Delivering groceries','basket','fruitStall'],
  ['Crockery merchant','Packing cups','Delivering bowls','pots','pottery'],
  ['Errand runner','Sorting letters','Delivering the post','satchel','inn'],
  ['Fruit grower','Sorting apples','Taking fruit to a neighbor','apples','orchard'],
  ['Well keeper','Checking the ropes','Bringing fresh water','bucket','bellWell'],
  ['Laundry worker','Folding clothes','Returning clean linen','cloth','washhouse'],
  ['Tutor','Reading a book','Visiting a pupil','satchel','school'],
  ['Caregiver','Preparing dressings','Making a house call','satchel','doctor'],
  ['Cobbler','Mending boots','Fitting a pair of shoes','tools','toolStall'],
  ['Florist','Making a wreath','Delivering flowers','herbs','flowerStall'],
  ['Cook','Chopping vegetables','Sharing a meal','basket','fishStall']
];
const nightTrades=[
  ['Watch keeper','Keeping watch','Checking the shutters',undefined,'green'],
  ['Night porter','Waiting for travelers','Carrying luggage','satchel','inn'],
  ['Lamplighter','Trimming a wick','Checking street lamps','tools','bellWell'],
  ['Night nurse','Preparing a dressing','Making a house call','satchel','doctor'],
  ['Oven tender','Stoking the oven','Fetching flour','sack','bakery'],
  ['Night courier','Checking addresses','Delivering a letter','satchel','inn']
];
const colors=['green','rust','teal','blue','plum','ochre','ivory'];

const day=360, night=96;
export const householdCount=day+night;

export function households(doorsteps,seed) {
  const doors=doorsteps.slice();
  let state=seed;
  const roll=n=>Math.floor(n*((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296));
  for (let i=doors.length-1;i>0;i--) {
    const j=roll(i+1);
    [doors[i],doors[j]]=[doors[j],doors[i]];
  }
  if (doors.length<householdCount) throw new Error('Insufficient village doorsteps');
  return doors.slice(0,householdCount).map((home,i)=>{
    const late=i>=day, jobs=late ? nightTrades : trades;
    const [job,task,delivery,cargo,shop]=jobs[roll(jobs.length)];
    const name=given[i%given.length]+' '+families[Math.floor(i/given.length)];
    const profile=resident(-100-i,name,job,colors[roll(colors.length)],home,[
      visit(home,task,10+roll(17)),visit(null,delivery,5+roll(8),cargo),
      visit(null,late ? 'Pausing on the rounds' : 'Visiting the neighbors',5+roll(10),undefined,'rest')
    ],late ? 17+roll(5) : 5+roll(6),late ? 6+roll(4) : 16+roll(6));
    return {...profile,shop};
  });
}
