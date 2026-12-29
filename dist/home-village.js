import {troopStats} from './game.js?v=horse-archer1';
import {applyVillageAction,villageProgress} from './village-profile.js?v=growth1';
import {AI_DIFFICULTIES} from './opponent.js?v=horse-archer1';
import {createVillageView,villageBuildings,villagePoints,villagePosition,villagePlotsAtLevel} from './village-map.js?v=growth1';
import {wardPoints} from './village-wards.js?v=wards2';
import {timeOfDay} from './day-night.js?v=seasons4';

const places={...villagePoints,...wardPoints};
const locations=Object.entries({...villageBuildings,...places});
// Each character is one pixel. Dots are transparent.
const pinPalette={'+':'#ffe8b1','#':'#ebc476','-':'#c38d49'};
const pinIcons={
  tent:[
    '............','.....+......','.....++++...','.....+......','....+++.....','...++#++....',
    '...+#.#+....','..++#.#++...','.++#...#++..','.++#...#++..','----...----.','............'
  ],
  inn:[
    '..........','.++++++...','.+#++#+...','.######++.','.######.#.',
    '.######.#.','.######--.','.######...','.------...','..........'
  ],
  granary:[
    '....++....','....##....','.++.#..++.','..##.###..','.++.##.++.',
    '..##.###..','..+.##.+..','...###-...','....--....','....--....'
  ],
  bakery:[
    '..........','..........','..++.++...','.+##+##++.','+###.##.#-',
    '#########-','-#######--','.--------.','..........','..........'
  ],
  green:[
    '....++....','...+##+...','..+####+..','.++#####+.','+########+',
    '.###--###.','....##....','....##....','...----...','..........'
  ],
  washhouse:[
    '...++.....','..+##+..+.','..+##+....','...--.....','++++++++++',
    '.########.','.########.','..######..','..------..','..........'
  ],
  doctor:[
    '..........','...++++...','...+##+...','.+++##+++.','.+######+.',
    '.+######+.','.---##---.','...-##-...','...----...','..........'
  ],
  apothecary:[
    '......++..','.....+#-..','....+#-...','...+#-....','++++++++++',
    '.########.','.########.','..-####-..','...----...','..######..'
  ],
  school:[
    '..........','+++....+++','+##+..+##+','+###++###+','+###++###+',
    '+###++###+','+###++###+','----++----','....--....','..........'
  ],
  orchard:[
    '.....+++..','....###...','..++.#.++.','.+#######+','+#########',
    '+#########','.########.','.########.','..--##--..','..........'
  ],
  smithy:[
    '.....++...','....+##+..','...+####+.','....###---','...+#-.-..',
    '..+#-.....','.+#-......','+#-.......','--........','..........'
  ],
  weaver:[
    '..++++++..','..------..','...++##...','...##++...','...++##...',
    '...##++...','...++##--.','..++++++.-','..------.-','..........'
  ],
  pottery:[
    '..++++++..','...####...','...####...','..+####+..','.+######+.',
    '.#++++++#.','.########.','..######..','...----...','..........'
  ],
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
  const stage=node('div','','home-stage');
  stage.setAttribute('aria-live','polite');
  title.before(stage);
  const saveStatus=root.querySelector('#home-save-status');
  const villageView=createVillageView();
  const pins=root.querySelector('#home-buildings');
  const mapStatus=root.querySelector('#home-map-status');
  const buttons={};
  let selected='castle', trial=null, currentView, activityList, activityText;
  let person, status, level;
  const overhead=[];
  const clock=node('span','','home-clock');
  root.querySelector('.home-header').append(clock);

  function showResident(unit) {
    person={id:unit.id,...unit.activity};
    render();
  }

  for (const [id,{name}] of locations) {
    const button=action('',()=>{
      selected=id;
      person=null;
      trial=null;
      render();
    });
    button.className=places[id] ? 'home-pin home-place-pin' : 'home-pin';
    if (wardPoints[id]) button.classList.add('home-ward-pin');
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
    const progress=previewStage??villageProgress(profile);
    const plots=villagePlotsAtLevel(progress.level);
    if (level!==progress.level) {
      level=progress.level;
      person=null;
      if (!plots[selected]) selected='castle';
      buttons.castle.firstElementChild.replaceWith(pinIcon(level===1 ? 'tent' : 'castle'));
    }
    const heading=`Level ${level} · ${progress.name}`;
    if (stage.textContent!==heading) stage.textContent=heading;
    for (const [id,button] of Object.entries(buttons)) {
      const plot=plots[id];
      button.hidden=!plot;
      if (!plot) continue;
      const name=id==='archery' && profile.lodgeLevel===2 ? 'Archery lodge II' : plot.name;
      button.lastElementChild.textContent=name;
      button.setAttribute('aria-label',name);
      button.setAttribute('aria-pressed',String(!person && id===selected));
    }
    if (trial) return;
    activityList=null;
    activityText=undefined;
    content.replaceChildren();
    const add=(...children)=>content.append(...children);
    if (person) {
      title.textContent=person.name;
      status=node('p','');
      add(node('strong',person.job,'home-job'),status,action('Back',()=>{
        person=null;
        render();
        title.focus({preventScroll:true});
      }));
      updateActivity();
      return;
    }
    const point=places[selected];
    if (point) {
      title.textContent=point.name;
      add(node('p',point.description));
      activityList=node('ul','','home-place-activity');
      activityList.setAttribute('aria-label','Village activity');
      add(activityList);
      updateActivity();
      return;
    }
    title.textContent=buttons[selected].lastElementChild.textContent;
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
        if (progress.next) {
          const remaining=progress.next.marks-progress.earned;
          add(node('p',`Next level · ${progress.next.name} in ${remaining} solo ${remaining===1?'battle':'battles'}`,'home-milestone'));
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
        if (profile.lodgeLevel===2) add(node('p',`Solo supplies at the ${plots.castle.name.toLowerCase()}.`));
        else add(action('Upgrade lodge · 1 mark',()=>change('workshop'),{
          disabled:profile.marks<1,primary:true
        }));
        break;
    }
  }

  function updateActivity() {
    if (person) {
      const current=currentView.units.find(unit=>unit.id===person.id);
      const task=current?.activity.task??'Resting at home';
      if (status.textContent!==task) status.textContent=task;
      return;
    }
    if (!activityList) return;
    const visitors=currentView?.units.filter(unit=>unit.activity?.venue===selected)??[];
    const text=visitors.map(unit=>unit.id+unit.activity.task).join('\n');
    if (text===activityText) return;
    activityText=text;
    activityList.hidden=!visitors.length;
    activityList.replaceChildren(...visitors.map(unit=>{
      const {name,job,task}=unit.activity;
      const row=node('li','');
      const link=action(name,()=>showResident(unit));
      row.append(link,document.createTextNode(' · '+job),node('div',task));
      return row;
    }));
  }

  function drawResidents(renderer) {
    const minute=Math.floor(timeOfDay(currentView));
    const label=String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
    if (label!==clock.textContent) clock.textContent=label;
    const labels=[];
    const zoomed=renderer.zoomLevel()>1.6;
    for (const unit of currentView.units) {
      const watching=person?.id===unit.id;
      if (!watching && unit.activity?.gesture!=='speak') continue;
      if (!watching && ((!zoomed && unit.activity.venue.startsWith('row')) || labels.length>=5)) continue;
      const point=renderer.project(unit.x,unit.z,1.7);
      if (point && (watching || !labels.some(other=>Math.hypot(point.x-other.x,point.y-other.y)<62))) {
        labels.push({...point,text:watching ? person.name : '•••',watching});
      }
    }
    for (const [index,{x,y,text,watching}] of labels.entries()) {
      if (!overhead[index]) {
        const tag=node('span','','home-speech');
        tag.setAttribute('aria-hidden','true');
        pins.append(tag);
        overhead.push(tag);
      }
      const tag=overhead[index];
      if (tag.textContent!==text) {
        tag.textContent=text;
        tag.classList.toggle('is-name',!!watching);
      }
      tag.style.transform=`translate(${Math.round(x)}px,${Math.round(y)-6}px) translate(-50%,-100%)`;
      if (tag.hidden) tag.hidden=false;
    }
    for (let i=labels.length;i<overhead.length;i++) if (!overhead[i].hidden) overhead[i].hidden=true;
  }

  function draw(now,renderer) {
    const drillTime=trial && drills[trial.id].type==='archer' ? Math.max(0,now-trial.startedAt) : null;
    currentView=villageView(now,store.profile,drillTime,level);
    renderer.drawVillage(currentView);
    updateActivity();
    // Project every pin before moving any, and leave unmoved pins alone. A style
    // write between projections makes each canvas size read recompute the layout.
    const points=locations.map(([id])=>{
      const plot=currentView.layout.locations[id];
      if (!plot) return null;
      const {x,depth,height}=plot;
      const position=villagePosition(currentView.map,x,depth,height);
      return renderer.project(position.x,position.z,position.y);
    });
    // At low angles a tall chapel can eclipse the research house. Keep
    // the primary controls anchored and slide the nearby place pin aside.
    const gap=buttons.castle.offsetWidth+3;
    for (const [i,[id]] of locations.entries()) {
      const point=points[i];
      if (!point || !villagePoints[id]) continue;
      for (let j=0;j<i;j++) {
        const other=points[j];
        if (!other || Math.abs(point.x-other.x)>=gap || Math.abs(point.y-other.y)>=gap) continue;
        if (Math.abs(point.x-other.x)>Math.abs(point.y-other.y)) {
          point.x=other.x+(point.x<other.x ? -gap : gap);
        } else point.y=other.y+(point.y<other.y ? -gap : gap);
      }
    }
    drawResidents(renderer);
    for (const [index,[id]] of locations.entries()) {
      const button=buttons[id], point=points[index];
      if (button.hidden!==!point) button.hidden=!point;
      if (!point) continue;
      const left=Math.round(point.x)+'px', top=Math.round(point.y)+'px';
      if (button.style.left!==left) button.style.left=left;
      if (button.style.top!==top) button.style.top=top;
    }
  }

  let previewStage;
  store.subscribe(profile=>{
    if (trial?.id==='close-the-gap' && !profile.archeryResearch) trial=null;
    render();
  });
  return {
    draw,
    previewLevel(stage) {
      previewStage=stage;
      selected='castle';
      person=trial=null;
      render();
    },
    inspect(event,renderer) {
      if (!currentView || trial || !renderer) return;
      const bounds=event.currentTarget.getBoundingClientRect();
      const unit=renderer.troopAt(event,bounds,currentView.units,.35);
      if (unit?.activity) showResident(unit);
    },
    mapUnavailable() {
      root.classList.add('home-map-unavailable');
      render();
      mapStatus.hidden=false;
    },
    open() {
      if (!root.hidden) return;
      root.hidden=false;
      selected='castle';
      person=null;
      trial=null;
      render();
      title.focus({preventScroll:true});
    },
    close() {
      root.hidden=true;
    }
  };
}
