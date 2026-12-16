import {troopStats} from './game.js?v=battering-ram1';
import {applyVillageAction} from './village-profile.js?v=village1';
import {AI_DIFFICULTIES} from './opponent.js?v=battering-ram1';
import {createVillageView,villageBuildings,villagePoints,villagePosition} from './village-map.js?v=forest-zones1';

const locations=Object.entries({...villageBuildings,...villagePoints});
// Each character is one pixel. Dots are transparent.
const pinPalette={'+':'#ffe8b1','#':'#ebc476','-':'#c38d49'};
const pinIcons={
  castle:[
    '............',
    '.++.+..+.++.',
    '.##.#..#.##.',
    '.++++..++++.',
    '.###+..+###.',
    '.+###++###+.',
    '.#.######.#.',
    '.####++####.',
    '.####..####.',
    '.####..####.',
    '.----..----.',
    '............'
  ],
  barracks:[
    '............',
    '.....++.....',
    '...++##++...',
    '.++######++.',
    '.+###..###-.',
    '.+##....##-.',
    '.+###..###-.',
    '..+##..##-..',
    '...+####-...',
    '....+##-....',
    '.....--.....',
    '............'
  ],
  archery:[
    '............',
    '....++++....',
    '..++####++..',
    '..+......#..',
    '.+........#.',
    '.+...++...#.',
    '.#...##...-.',
    '.#........-.',
    '..#......-..',
    '..###-----..',
    '....----....',
    '............'
  ],
  workshop:[
    '............',
    '............',
    '.+++++++....',
    '.+######+++.',
    '..+######-..',
    '...######-..',
    '....###-....',
    '.....##.....',
    '....####....',
    '..++++++++..',
    '..--------..',
    '............'
  ],
  stables:[
    '............',
    '.+++....+++.',
    '.+##....##+.',
    '.#.#....#.#.',
    '.###....###.',
    '.##......##.',
    '.###....###.',
    '..#.#..#.#..',
    '..###--###..',
    '...######...',
    '....----....',
    '............'
  ],
  research:[
    '............',
    '............',
    '.+++....+++.',
    '.+##+..+##+.',
    '.+###++###+.',
    '.+#--++--#+.',
    '.+###++###+.',
    '.+#--++--#+.',
    '.+###++###+.',
    '.---#++#---.',
    '.....--.....',
    '............'
  ],
  market:[
    '............',
    '..++++++++..',
    '..+##++##+..',
    '.++##++##++.',
    '.+###++###+.',
    '.###.##.###.',
    '..+......+..',
    '..+......+..',
    '..++++++++..',
    '..########..',
    '..-......-..',
    '............'
  ],
  well:[
    '............',
    '.....++.....',
    '.....++.....',
    '....+###....',
    '....+###....',
    '...++###-...',
    '...+####-...',
    '....----....',
    '..+......+..',
    '.##......##.',
    '..--------..',
    '............'
  ],
  gardens:[
    '............',
    '............',
    '.......++++.',
    '.+++..++##+.',
    '.+##+.###-..',
    '..###.##-...',
    '...####-....',
    '.....##.....',
    '.....##.....',
    '...++++++...',
    '..--------..',
    '............'
  ],
  chapel:[
    '............',
    '.....++.....',
    '....++++....',
    '.....++.....',
    '.....++.....',
    '....+##+....',
    '...+####+...',
    '..+######+..',
    '...##++##...',
    '...##..##...',
    '..---..---..',
    '............'
  ]
};

const archer=troopStats('archer'), soldier=troopStats('soldier'), cavalry=troopStats('cavalry');
const drills={
  'long-shot':{
    title:'The long shot', lesson:'Hit the target from here.',
    type:'archer', distance:Math.round((archer.range+archer.holdRange)/2)
  },
  'close-the-gap':{
    title:'Close the gap', lesson:'Move into range and fire.',
    type:'archer', distance:archer.holdRange+3, marker:archer.holdRange+3-archer.range
  },
  'striking-distance':{
    title:'Striking distance', lesson:'Pick a target in melee reach.',
    type:'soldier'
  },
  'cavalry-charge':{
    title:'Cavalry charge', lesson:'Pick the target riders hurt most.',
    type:'cavalry'
  }
};

function node(tag,text,className) {
  const element=document.createElement(tag);
  if (text) element.textContent=text;
  if (className) element.className=className;
  return element;
}

function action(label,run,{disabled=false,primary=false}={}) {
  const button=node('button',label,primary ? 'home-primary' : '');
  button.type='button';
  button.disabled=disabled;
  button.addEventListener('click',run);
  return button;
}

function pinIcon(id) {
  const icon=node('canvas','','home-pin-icon');
  const pixels=pinIcons[id];
  icon.width=icon.height=pixels.length;
  icon.setAttribute('aria-hidden','true');
  const pen=icon.getContext('2d');
  for (const [y,row] of pixels.entries()) {
    for (let x=0;x<row.length;x++) {
      if (row[x]==='.') continue;
      pen.fillStyle=pinPalette[row[x]];
      pen.fillRect(x,y,1,1);
    }
  }
  return icon;
}

export function createHomeVillage(root,store,{onSolo,onDuel,onSettings,difficulty,onDifficulty}) {
  const title=root.querySelector('#home-building-title');
  const content=root.querySelector('#home-building-content');
  const marks=root.querySelector('#home-marks');
  const saveStatus=root.querySelector('#home-save-status');
  const villageView=createVillageView();
  const pins=root.querySelector('#home-buildings');
  const mapStatus=root.querySelector('#home-map-status');
  const buttons={};
  let selected='castle', trial=null, currentView, activityList, activityText;

  for (const [id,{name}] of locations) {
    const button=action('',()=>{
      selected=id;
      trial=null;
      render();
    });
    button.className=villagePoints[id] ? 'home-pin home-place-pin' : 'home-pin';
    const label=node('span',name,'home-pin-label');
    label.setAttribute('aria-hidden','true');
    button.append(pinIcon(id),label);
    button.setAttribute('aria-label',name);
    button.setAttribute('aria-controls','home-building-details');
    pins.append(button);
    buttons[id]=button;
  }
  root.querySelector('#home-settings').addEventListener('click',onSettings);

  function change(id) {
    store.update(profile=>applyVillageAction(profile,id));
  }

  function startDrill(id) {
    trial={id,holding:false,moved:false,complete:false,startedAt:performance.now()};
    content.replaceChildren();
    playDrill();
    title.focus();
  }

  function drillAction(id) {
    const {title}=drills[id], complete=store.profile.drills.includes(id);
    const button=action(title+(complete ? ' ✓' : ''),()=>startDrill(id),{primary:true});
    if (complete) button.setAttribute('aria-label',title+' · Completed');
    content.append(button);
  }

  function playDrill() {
    const {id}=trial;
    const {title:label,lesson,type,distance,marker}=drills[id];
    title.textContent=label;
    const status=node('p','', 'home-drill-feedback');
    status.setAttribute('role','status');
    const controls=node('div','', 'home-drill-actions');
    const track=node('div','', 'home-range');
    const unit=node('span','','home-range-start');
    const target=node('span','','home-range-target');
    track.setAttribute('aria-hidden','true');
    track.append(unit,target);
    function finish(message) {
      if (trial.complete) return;
      trial.complete=true;
      change(id);
      status.textContent=message+' Complete.';
      track.classList.add('is-complete');
      for (const button of controls.querySelectorAll('button')) button.disabled=true;
      back.focus();
    }

    content.append(node('p',lesson),track,controls,status);
    if (type==='archer') {
      const readout=node('p','','home-range-readout');
      track.after(readout);
      const hold=action('Hold',()=>stance(true));
      const advance=action('Advance',()=>stance(false));
      function currentRange() { return trial.holding ? archer.holdRange : archer.range; }
      function currentDistance() { return distance-(trial.moved ? marker : 0); }
      function stance(holding) {
        trial.holding=holding;
        hold.setAttribute('aria-pressed',String(holding));
        advance.setAttribute('aria-pressed',String(!holding));
        readout.textContent=`Range ${currentRange()} · Target ${currentDistance()} tiles`;
      }
      controls.append(advance,hold);
      if (marker) controls.append(action('Move up',()=>{
        trial.moved=true;
        unit.style.left='32%';
        stance(false);
        status.textContent='';
      }));
      controls.append(action('Fire',()=>{
        if (currentDistance()>currentRange()) {
          status.textContent='Out of range.';
          return;
        }
        finish('Target hit.');
      },{primary:true}));
      stance(false);
    } else if (type==='soldier') {
      for (const distance of [1,3]) controls.append(action(`Strike · ${distance} tile${distance===1?'':'s'}`,()=>{
        if (distance<=soldier.range) finish('Target hit.');
        else status.textContent=`Out of reach (${soldier.range} tiles).`;
      }));
    } else {
      controls.append(action('Infantry',()=>{
        status.textContent=`${cavalry.attack} damage. Try the archers.`;
      }),action('Archers',()=>{
        finish(`${cavalry.attack+cavalry.archerBonus} damage.`);
      }));
    }
    const back=action('Back',()=>{
      trial=null;
      render();
      title.focus();
    });
    content.append(back);
  }

  function render() {
    const profile=store.profile;
    marks.textContent=`${profile.marks} ${profile.marks===1?'mark':'marks'}`;
    saveStatus.hidden=store.persistent;
    const lodgeName=profile.lodgeLevel===2 ? 'Archery lodge II' : 'Archery lodge';
    buttons.archery.lastElementChild.textContent=lodgeName;
    buttons.archery.setAttribute('aria-label',lodgeName);
    for (const [id,button] of Object.entries(buttons)) button.setAttribute('aria-pressed',String(id===selected));
    if (trial) return;
    activityList=null;
    activityText=undefined;
    content.replaceChildren();
    const add=(...children)=>content.append(...children);
    const point=villagePoints[selected];
    if (point) {
      title.textContent=point.name;
      activityList=node('ul','','home-place-activity');
      activityList.setAttribute('aria-label','Village activity');
      add(activityList);
      updateActivity();
      return;
    }
    title.textContent=selected==='archery' ? lodgeName : villageBuildings[selected].name;
    switch (selected) {
      case 'castle':
        add(action('Solo battle',onSolo,{primary:true}));
        if (difficulty) {
          const current=difficulty();
          const levels=node('div','','home-difficulty');
          levels.setAttribute('role','group');
          levels.setAttribute('aria-label','Solo opponent');
          for (const [id,{label}] of Object.entries(AI_DIFFICULTIES)) {
            const button=action(label,()=>{
              onDifficulty(id);
              render();
              content.querySelector(`[data-difficulty="${id}"]`)?.focus();
            });
            button.dataset.difficulty=id;
            button.setAttribute('aria-pressed',String(id===current));
            levels.append(button);
          }
          add(levels,node('p',AI_DIFFICULTIES[current].description,'home-difficulty-note'));
        }
        add(action('Create duel',onDuel,{disabled:!window.RTCPeerConnection}));
        if (profile.lodgeLevel===2) {
          const supplies=action('Solo supplies · Free archer squad',()=>change('supplies'));
          supplies.setAttribute('aria-pressed',String(profile.supplies));
          add(supplies);
        }
        break;
      case 'archery':
        drillAction('long-shot');
        if (profile.archeryResearch) drillAction('close-the-gap');
        break;
      case 'barracks':
        drillAction('striking-distance');
        break;
      case 'stables':
        drillAction('cavalry-charge');
        break;
      case 'research':
        if (profile.archeryResearch) add(node('p','Close the gap unlocked.'));
        else add(action('Unlock Close the gap · 1 mark',()=>change('research'),{
          disabled:profile.marks<1,primary:true
        }));
        break;
      case 'workshop':
        if (profile.lodgeLevel===2) add(node('p','Solo supplies at the castle.'));
        else add(action('Upgrade lodge · 1 mark',()=>change('workshop'),{
          disabled:profile.marks<1,primary:true
        }));
        break;
    }
  }

  function updateActivity() {
    if (!activityList) return;
    const tasks=currentView?.units.flatMap(({activity})=>activity?.venue===selected
      ? [`${activity.name} · ${activity.task}`] : [])??[];
    if (!tasks.length) tasks.push('Quiet.');
    const text=tasks.join('\n');
    if (text===activityText) return;
    activityText=text;
    activityList.replaceChildren(...tasks.map(task=>node('li',task)));
  }

  function draw(now,renderer) {
    const drillTime=trial && drills[trial.id].type==='archer' ? Math.max(0,now-trial.startedAt) : null;
    currentView=villageView(now,store.profile,drillTime);
    renderer.drawVillage(currentView);
    updateActivity();
    // Project every pin before moving any, and leave unmoved pins alone. A style
    // write between projections makes each canvas size read recompute the layout.
    const points=locations.map(([,{x,depth,height}])=>{
      const position=villagePosition(currentView.map,x,depth,height);
      return renderer.project(position.x,position.z,position.y);
    });
    for (const [index,[id]] of locations.entries()) {
      const button=buttons[id], point=points[index];
      if (button.hidden!==!point) button.hidden=!point;
      if (!point) continue;
      const left=Math.round(point.x)+'px', top=Math.round(point.y)+'px';
      if (button.style.left!==left) button.style.left=left;
      if (button.style.top!==top) button.style.top=top;
    }
  }

  store.subscribe(profile=>{
    if (trial?.id==='close-the-gap' && !profile.archeryResearch) trial=null;
    render();
  });
  return {
    draw,
    mapUnavailable() {
      root.classList.add('home-map-unavailable');
      for (const button of Object.values(buttons)) button.hidden=false;
      mapStatus.hidden=false;
    },
    open() {
      if (!root.hidden) return;
      root.hidden=false;
      selected='castle';
      trial=null;
      render();
      title.focus({preventScroll:true});
    },
    close() {
      root.hidden=true;
    }
  };
}
