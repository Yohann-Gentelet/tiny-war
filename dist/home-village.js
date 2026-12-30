import {applyVillageAction,buildVillage,availableBuildings,villageProgress} from './village-profile.js?v=houses1';
import {canPlace,housePose,snapBuilding} from './village-placement.js?v=houses1';
import {AI_DIFFICULTIES} from './opponent.js?v=horse-archer1';
import {createVillageView,villagePosition,villageModels,villageGround} from './village-map.js?v=houses1';
import {timeOfDay} from './day-night.js?v=seasons4';
import {buildingIcon} from './village-icons.js?v=build1';

// Each character is one pixel. Dots are transparent.
const pinPalette={'+':'#ffe8b1','#':'#ebc476','-':'#c38d49'};
const pinIcons={
  tent:[
    '............','.....+......','.....++++...','.....+......','....+++.....','...++#++....',
    '...+#.#+....','..++#.#++...','.++#...#++..','.++#...#++..','----...----.','............'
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
  let selected, chosenBuilding, currentView, previewProfile, moving=false;
  let aim, pointer, browsedAt, preview, hint, confirm, choices, choiceLabel;
  const profileNow=()=>previewProfile??store.profile;
  let person, status, level;
  const residentLabel=node('span','','home-resident-name');
  residentLabel.setAttribute('aria-hidden','true');
  residentLabel.hidden=true;
  pins.append(residentLabel);
  const clock=node('span','','home-clock');
  root.querySelector('.home-header').append(clock);

  function showResident(unit) {
    person={id:unit.id,...unit.activity};
    render();
  }

  function select(id,building,move=false) {
    selected=id;
    chosenBuilding=building;
    moving=move;
    person=pointer=browsedAt=preview=aim=null;
    render();
  }

  function updatePreview() {
    if (!chosenBuilding || !currentView || currentView.layout.level!==level) return;
    const {layout}=currentView;
    const {placements}=profileNow();
    if (!choices) {
      choices=layout.remainingHouses.filter(home=>canPlace(layout,placements,chosenBuilding,housePose(home,chosenBuilding)));
      aim??=choices[0];
    }
    preview=snapBuilding(layout,placements,chosenBuilding,aim);
    const valid=!!preview?.valid;
    const count=preview?.replaced.length;
    const message=!choices.length ? 'No houses fit. Move another building to make room.' :
      !valid ? 'Choose a house with enough space along the street.' :
      count===1 ? 'Replaces 1 house.' : 'Replaces '+count+' houses.';
    if (hint.textContent!==message) hint.textContent=message;
    hint.classList.toggle('blocked',!valid);
    confirm.disabled=!valid;
    const index=valid ? choices.indexOf(preview.house) : -1;
    const label=index<0 ? choices.length+' available' : 'Site '+(index+1)+' / '+choices.length;
    if (choiceLabel.textContent!==label) choiceLabel.textContent=label;
  }

  function browse(step) {
    if (!choices?.length) return;
    if (pointer) browsedAt=pointer;
    pointer=null;
    const index=choices.indexOf(preview?.house);
    const start=index<0 && step<0 ? 0 : index;
    aim=choices[(start+step+choices.length)%choices.length];
    updatePreview();
  }

  function stillBrowsing(event) {
    return browsedAt && event.pointerType!=='touch' &&
      Math.hypot(event.clientX-browsedAt.clientX,event.clientY-browsedAt.clientY)<4;
  }

  function place() {
    if (!preview?.valid || !chosenBuilding) return;
    const {id,pose}=preview;
    const update=profile=>!!profile.placements[id]===moving ? buildVillage(profile,currentView.layout,id,pose) : profile;
    let accepted=false;
    const commit=profile=>{
      const next=update(profile);
      accepted=next!==profile;
      return next;
    };
    if (previewProfile) previewProfile=commit(previewProfile);
    else store.update(commit);
    if (!accepted) {
      hint.textContent='Village changed. Choose a new position.';
      return;
    }
    const full=availableBuildings(level).every(key=>profileNow().placements[key]);
    select(id==='castle' || id==='workshop' ? id : full ? 'castle' : null);
    title.focus({preventScroll:true});
  }

  for (const id of ['castle','workshop']) {
    const button=action('',()=>select(id));
    button.className='home-pin';
    const label=node('span','','home-pin-label');
    label.setAttribute('aria-hidden','true');
    button.append(pinIcon(id),label);
    button.setAttribute('aria-controls','home-building-details');
    pins.append(button);
    buttons[id]=button;
  }
  root.querySelector('#home-settings').addEventListener('click',onSettings);

  function change(id) {
    if (previewProfile) {
      previewProfile=applyVillageAction(previewProfile,id);
      render();
    } else store.update(profile=>applyVillageAction(profile,id));
  }

  function render() {
    const profile=previewProfile??store.profile;
    marks.textContent=`${profile.marks} ${profile.marks===1?'mark':'marks'}`;
    saveStatus.hidden=store.persistent;
    const progress=villageProgress(profile);
    const models=villageModels(progress.level);
    if (level!==progress.level) {
      level=progress.level;
      person=chosenBuilding=preview=null;
      moving=false;
    }
    const ids=availableBuildings(level);
    const built=ids.filter(id=>profile.placements[id]);
    const remaining=ids.filter(id=>!profile.placements[id]);
    if (selected && !built.includes(selected)) selected=null;
    if (chosenBuilding && !ids.includes(chosenBuilding)) chosenBuilding=preview=null;
    const heading=`Level ${level} · ${progress.name}`;
    if (stage.textContent!==heading) stage.textContent=heading;
    root.classList.toggle('placing-building',!!chosenBuilding);
    for (const [id,button] of Object.entries(buttons)) {
      button.hidden=!built.includes(id) || !!chosenBuilding;
      if (button.hidden) continue;
      button.firstElementChild.replaceWith(pinIcon(id==='castle' && level===1 ? 'tent' : id));
      button.lastElementChild.textContent=models[id].name;
      button.setAttribute('aria-label',models[id].name);
      button.setAttribute('aria-pressed',String(!person && id===selected));
    }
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
    if (chosenBuilding) {
      choices=aim=null;
      title.textContent=models[chosenBuilding].name;
      const model=node('div','','home-model');
      model.append(buildingIcon(chosenBuilding,models[chosenBuilding]));
      const controls=node('div','','home-house-choices');
      choiceLabel=node('strong');
      const left=action('‹',()=>browse(-1)), right=action('›',()=>browse(1));
      left.setAttribute('aria-label','Previous suitable house');
      right.setAttribute('aria-label','Next suitable house');
      controls.append(left,choiceLabel,right);
      hint=node('p','Point at the village.','home-build-hint');
      hint.setAttribute('role','status');
      confirm=action(moving ? 'Move here' : 'Build here',place,{primary:true,disabled:true});
      add(model,controls,hint,node('p','Click a house to place · Arrows to browse · Esc to cancel','home-shortcuts'),
        confirm,action('Cancel',()=>select(null,null,moving)));
      if (root.classList.contains('home-map-unavailable')) currentView=villageView(performance.now(),profile);
      updatePreview();
      return;
    }
    if (!selected) {
      if (!built.length) moving=false;
      if (!remaining.length) moving=true;
      title.textContent=moving ? 'Move buildings' : 'Construction';
      const grid=node('div','','home-catalog');
      for (const id of moving ? built : remaining) {
        const card=action('',()=>select(null,id,moving));
        card.append(buildingIcon(id,models[id]),node('span',models[id].name));
        grid.append(card);
      }
      add(node('p',moving ? 'Choose a building to reposition.' : 'Choose a building to replace houses.','home-build-hint'),grid);
      if (built.length && remaining.length) add(action(moving ? 'New buildings' : 'Move buildings',()=>select(null,null,!moving)));
      if (built.includes('castle')) add(action('Command · '+models.castle.name,()=>select('castle'),{primary:true}));
      else add(node('p','Build the '+models.castle.name.toLowerCase()+' to start battles.','home-milestone'));
      return;
    }
    title.textContent=models[selected].name;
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
      case 'workshop':
        if (profile.lodgeLevel===2) add(node('p',`Solo supplies at the ${models.castle.name.toLowerCase()}.`));
        else if (!built.includes('archery')) add(node('p','Build the archery lodge to unlock upgrades.'));
        else add(action('Upgrade lodge · 1 mark',()=>change('workshop'),{
          disabled:profile.marks<1,primary:true
        }));
        if (built.includes('castle')) add(action(models.castle.name,()=>select('castle')));
        break;
    }
    add(action(remaining.length ? 'Construction' : 'Move buildings',()=>select(null)));
  }

  function updateActivity() {
    if (person) {
      const current=currentView.units.find(unit=>unit.id===person.id);
      const task=current?.activity.task??'Resting at home';
      if (status.textContent!==task) status.textContent=task;
    }
  }

  function drawResidents(renderer) {
    const minute=Math.floor(timeOfDay(currentView));
    const label=String(Math.floor(minute/60)).padStart(2,'0')+':'+String(minute%60).padStart(2,'0');
    if (label!==clock.textContent) clock.textContent=label;
    const unit=person && currentView.units.find(unit=>unit.id===person.id);
    const point=unit && renderer.project(unit.x,unit.z,1.7);
    if (residentLabel.hidden!==!point) residentLabel.hidden=!point;
    if (!point) return;
    if (residentLabel.textContent!==person.name) residentLabel.textContent=person.name;
    residentLabel.style.transform=`translate(${Math.round(point.x)}px,${Math.round(point.y)-6}px) translate(-50%,-100%)`;
  }

  function draw(now,renderer) {
    currentView=villageView(now,previewProfile??store.profile,level);
    if (chosenBuilding) {
      if (pointer) {
        const point=villageGround(currentView.map,renderer.point(pointer,.6));
        if (point && (point.x!==aim?.x || point.depth!==aim?.depth)) {
          aim=point;
          updatePreview();
        }
      }
      if (!preview) updatePreview();
    }
    renderer.drawVillage(currentView,preview);
    updateActivity();
    // Project every pin before moving any, and leave unmoved pins alone. A style
    // write between projections makes each canvas size read recompute the layout.
    const visible=Object.entries(buttons).filter(([,button])=>!button.hidden);
    const points=visible.map(([id])=>{
      const plot=currentView.layout.locations[id];
      if (!plot) return null;
      const {x,depth,height}=plot;
      const position=villagePosition(currentView.map,x,depth,height);
      return renderer.project(position.x,position.z,position.y);
    });
    drawResidents(renderer);
    for (const [index,[,button]] of visible.entries()) {
      const point=points[index];
      const visibility=point ? '' : 'hidden';
      if (button.style.visibility!==visibility) button.style.visibility=visibility;
      if (!point) continue;
      const left=Math.round(point.x)+'px', top=Math.round(point.y)+'px';
      if (button.style.left!==left) button.style.left=left;
      if (button.style.top!==top) button.style.top=top;
    }
  }

  store.subscribe(render);
  return {
    draw,
    previewLevel(stage) {
      previewProfile=stage && {...store.profile,marks:stage.marks,lodgeLevel:1,supplies:false,placements:profileNow().placements};
      select(stage ? null : 'castle');
    },
    hover(event) {
      if (!chosenBuilding || event && stillBrowsing(event)) return;
      if (event) browsedAt=null;
      pointer=event && {clientX:event.clientX,clientY:event.clientY};
    },
    key(event) {
      if (!chosenBuilding || event.altKey || event.ctrlKey || event.metaKey ||
          event.target.closest?.('input, textarea, select, [contenteditable]')) return;
      if (event.key==='Escape') select(null,null,moving);
      else if (['ArrowLeft','ArrowUp'].includes(event.key)) browse(-1);
      else if (['ArrowRight','ArrowDown'].includes(event.key)) browse(1);
      else if (event.key==='Enter' && !event.target.closest?.('button')) place();
      else return;
      event.preventDefault();
    },
    inspect(event,renderer) {
      if (!currentView || !renderer) return;
      if (chosenBuilding) {
        if (stillBrowsing(event)) {
          place();
          return;
        }
        const point=villageGround(currentView.map,renderer.point(event,.6));
        if (!point) return;
        pointer=null;
        aim=point;
        updatePreview();
        if (event.pointerType!=='touch') place();
        return;
      }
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
      select('castle');
      title.focus({preventScroll:true});
    },
    close() {
      root.hidden=true;
    }
  };
}
