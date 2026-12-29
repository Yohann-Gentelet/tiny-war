import test from 'node:test';
import assert from 'node:assert/strict';
import {pressureScenes,placePressureScene} from './pressure-scenes.js';
import {withPressure} from './pressure-experiment.mjs';
import {drawPressure,inspectPressure,pressureStatus,pressureVisible,stopPressure,trackPressure} from './pressure-view.js';
import {loadEngines} from '../../tests/combat-reference.mjs';
import {trackTrial} from './retreat-view.js';

test('switching versions preserves hidden markers, including individual retreat',()=>{
  const markers={visible:false};
  for (const version of ['a','b','c','d']) {
    const game={time:1};
    trackPressure(game,version,version,markers);
    if (version==='b') trackTrial(game,'Témoin',true)({id:1,time:1,x:0,z:0,toX:0,toZ:1});
    assert.deepEqual(pressureStatus(game,true),{label:version});
    assert.equal(pressureVisible(game),false);
    drawPressure({}, {},game,1,()=>assert.fail());
  }
});

test('collective retreat keeps the resolved trace and local refusal after contact ends',()=>{
  const game={}, markers={visible:true,movements:true,front:true};
  const observe=trackPressure(game,'Bloc','d',markers,1);
  const units=[1,2,3].map(id=>({id,team:id===1 ? 0 : 1,x:id,z:0,rank:1,heading:0,effort:1}));
  const contacts=[{from:2,to:1,active:true,pressure:2,resistance:1,net:1,sustained:.9}];
  const step={kind:'retreat',id:1,x:1,z:0,toX:1,toZ:.08,requested:.12,accepted:.08};
  const refused={...step,z:.08,accepted:0,reason:'body'};
  observe({time:.5,units,links:[],contacts,movements:[step]});
  const draw=()=>{
    const strokes=[];
    const ctx={
      save(){},setTransform(){},beginPath(){},setLineDash(){},restore(){},
      moveTo(x,y){this.from=[x,y];},lineTo(x,y){this.shape=[...this.from,x,y];},
      arc(x,y,r){this.shape=[x,y,r];}
    };
    drawPressure(ctx,{project:(x,z)=>({x,y:z})},game,1,(_,scale,color)=>strokes.push([color,...ctx.shape]));
    return strokes;
  };
  assert.ok(draw().some(([color,x,y])=>color==='#fff' && x===1 && y===.08));
  assert.ok(draw().some(([color,x,y])=>color==='#f1ce78' && x===1 && y===0));
  observe({time:.55,units,links:[],contacts:[],movements:[refused]});
  observe({time:.6,units,links:[],contacts:[],movements:[]});
  const report=pressureStatus(game,true);
  assert.equal(report.selected,2);
  const details=report.lines.join('\n');
  assert.match(details,/Recul n° 1 à 0,50 s · distance proposée 0,120 · acceptée 0,080/);
  assert.match(details,/acceptée 0,000 tuile · refusé \(place occupée\)/);
  assert.doesNotMatch(details,/Aucun déplacement dû/);
  assert.deepEqual(draw().filter(([color])=>color==='#ffb1ff'),[
    ['#ffb1ff',1,0,1,.08],['#ffb1ff',1,.08,2.5]
  ]);
  markers.movements=false;
  assert.ok(!draw().some(([color])=>color==='#ffb1ff'));
  markers.movements=true;
  assert.deepEqual(pressureStatus(game,false),{label:'Bloc'});
  inspectPressure(game,3);
  assert.doesNotMatch(pressureStatus(game,true).lines.join('\n'),/Recul n° 1/);
  inspectPressure(game,1);
  observe({time:2.1,units,contacts:[],links:[],movements:[]});
  assert.ok(!draw().some(([color])=>color==='#ffb1ff'));
  assert.match(pressureStatus(game,true).lines.join('\n'),/Recul n° 1/);
  assert.equal(stopPressure(game),true);
  assert.equal(pressureStatus(game,true),undefined);
  assert.deepEqual(draw(),[]);
});

test('short accepted segments share a stroke without bridging absences or resetting the retreat total',()=>{
  const game={}, markers={visible:true,movements:true};
  const observe=trackPressure(game,'Bloc','d',markers,1);
  const unit={id:1,team:0,x:0,z:0,heading:0,rank:0,effort:0};
  function sample(time,x,kind='retreat') {
    const move={kind,id:1,x,z:0,toX:x+.002,toZ:0,requested:.018,accepted:.002};
    observe({time,units:x===undefined ? [] : [unit],links:[],contacts:[],movements:x===undefined ? [] : [move]});
  }
  function draw() {
    const paths=[];
    const context={
      save(){},setTransform(){},restore(){},beginPath(){this.path=[];},
      moveTo(x,y){this.from=[x,y];},lineTo(x,y){this.path.push([...this.from,x,y]);},arc(){}
    };
    drawPressure(context,{project:(x,z)=>({x,y:z})},game,1,(_,scale,color)=>{
      if (context.path.length) paths.push([color,context.path]);
    });
    return paths;
  }
  sample(.05,0);
  sample(.1,.002);
  sample(.15);
  sample(.2,1);
  sample(.25,1.002,'return');
  const details=pressureStatus(game,true).lines.join('\n');
  assert.match(details,/distance proposée 0,018 · acceptée 0,002/);
  assert.match(details,/Recul accepté cumulé du n° 1 .*0,006 tuile/);
  assert.deepEqual(draw(),[
    ['#ffb1ff',[[0,0,.002,0],[.002,0,.004,0],[1,0,1.002,0]]],
    ['#c7acff',[[1.002,0,1.004,0]]]
  ]);
  sample(1.65);
  assert.deepEqual(draw(),[['#ffb1ff',[[1,0,1.002,0]]],['#c7acff',[[1.002,0,1.004,0]]]]);
  sample(2);
  assert.deepEqual(draw(),[]);
  sample(2.05,2);
  assert.match(pressureStatus(game,true).lines.join('\n'),/cumulé .*0,008 tuile/);
  trackPressure(game,'Nouvel essai','d',markers,1)({time:.05,units:[unit],links:[],contacts:[],movements:[]});
  assert.deepEqual(draw(),[]);
  assert.doesNotMatch(pressureStatus(game,true).lines.join('\n'),/cumulé/);
});

test('returns and advances never produce pink traces, refusals explain the obstacle',()=>{
  const game={};
  const observe=trackPressure(game,'Ligne','d',{visible:true,movements:true},1);
  const units=[{id:1,team:0,x:0,z:0,heading:0,rank:0,effort:0}];
  const frame={time:1,units,contacts:[],links:[]};
  const move={id:1,x:0,z:0,toX:0,toZ:.1,requested:.1,accepted:.1};
  for (const [kind,label,color] of [['return','Retour au poste','#c7acff'],['advance','Progression','#ffe66e']]) {
    observe({...frame,movements:[{...move,kind}]});
    assert.ok(pressureStatus(game,true).lines.some(line=>line.startsWith(label)));
    const colors=[];
    const ctx={save(){},setTransform(){},setLineDash(){},beginPath(){},arc(){},moveTo(){},lineTo(){},restore(){}};
    drawPressure(ctx,{project:(x,z)=>({x,y:z})},game,1,(_,scale,c)=>colors.push(c));
    assert.ok(colors.includes(color));
    assert.ok(!colors.includes('#ffb1ff'));
  }
  for (const [reason,expected] of Object.entries({
    terrain:'terrain impraticable',order:'ordre prioritaire',blocked:'déplacement bloqué',limit:'limite de recul'
  })) {
    observe({...frame,movements:[{...move,kind:'retreat',reason,accepted:0,toZ:0}]});
    assert.ok(pressureStatus(game,true).lines.some(line=>line.includes(expected)));
  }
});

test('a contact without active orders reports the broken link without fictitious negative attacks',()=>{
  const game={};
  const observe=trackPressure(game,'Témoin','c',{visible:true},1);
  const units=[1,2,3].map(id=>({id,team:id===1 ? 0 : 1,rank:id===3 ? 0 : 1,heading:0,effort:1}));
  observe({time:.05,units,links:[{from:3,to:2,reason:'angle',weight:0}],
    contacts:[{from:1,to:2,active:false},{from:2,to:1,active:false}]});
  const report=pressureStatus(game,true);
  assert.match(report.lines.join('\n'),/sans attaque active/);
  assert.doesNotMatch(report.lines.join('\n'),/net /);
  inspectPressure(game,2);
  assert.match(pressureStatus(game,true).lines.join('\n'),/refusé · orientation/);
});

test('C4 selects the middle flank attack and respects manual inspection',async()=>{
  const {plain:{engine,executeOrder}}=await loadEngines({training:true,transform:withPressure});
  const game=engine.create({season:'spring'});
  Object.assign(game,{units:[],serial:0,nextWaveAt:Infinity,devFreePlacement:true});
  const scene=pressureScenes.find(scene=>scene.id==='C4');
  const {center}=placePressureScene(game,scene,engine,executeOrder,{deferred:true});
  const observe=trackPressure(game,scene.label,'c',{visible:true},center.id);
  engine.setPressureExperiment(game,true,observe);
  engine.step(game,.05);
  const report=pressureStatus(game,true);
  assert.equal(report.selected,15);
  assert.match(report.lines.join('\n'),/N° 15 → n° 6 · pression/);
  inspectPressure(game,center.id);
  engine.step(game,.05);
  assert.equal(pressureStatus(game,true).selected,center.id);
});

test('7B.2 displays directed efforts and local reasons only for the observed solo',async()=>{
  const {plain:{engine,executeOrder}}=await loadEngines({training:true,transform:withPressure});
  const game=engine.create({season:'spring'});
  Object.assign(game,{units:[],serial:0,nextWaveAt:Infinity,devFreePlacement:true});
  const scene=pressureScenes.find(scene=>scene.id==='A3');
  const {center}=placePressureScene(game,scene,engine,executeOrder,{deferred:true});
  const markers={visible:true,forces:true,contacts:true,heading:true,front:true,support:true};
  const observe=trackPressure(game,scene.label,'c',markers,center.id);
  engine.setPressureExperiment(game,true,observe);
  assert.match(pressureStatus(game,true).lines[0],/50 ms/);
  engine.step(game,.05);
  const report=pressureStatus(game,true);
  assert.notEqual(report.selected,center.id);
  assert.ok(report.choices.some(([id,label])=>id===report.selected && label.includes('Rouge')));
  const details=report.lines.join('\n');
  assert.match(details,/pression 1,95 .*résistance 1,00 .*net \+0,95 .*persistance/);
  assert.doesNotMatch(details,/net -1,95/);
  assert.match(details,/admis · 0,95 \(propre 0,60 \+ relais 0,35\)/);
  assert.match(details,/admis · 0,35/);
  const support=report.choices.find(([id,label])=>{
    if (!label.includes('Rouge')) return false;
    inspectPressure(game,id);
    return pressureStatus(game,true).lines.some(line=>line.includes('admis'));
  });
  assert.ok(support);
  assert.equal(pressureStatus(game,true).selected,support[0]);
  inspectPressure(game,center.id);
  engine.step(game,.05);
  assert.equal(pressureStatus(game,true).selected,center.id);
  const labels=[];
  const context={
    canvas:{width:800,height:500},measureText:()=>({width:8}),fillText:text=>labels.push(text),
    save(){},setTransform(){},beginPath(){},arc(){},setLineDash(){},moveTo(){},lineTo(){},fillRect(){},restore(){}
  };
  const view={project:(x,z)=>({x:400+20*x,y:250+20*z})};
  const colors=[];
  drawPressure(context,view,game,1,(ctx,scale,color)=>colors.push(color));
  assert.ok(colors.filter(color=>color==='#82ffac').length>=2);
  assert.ok(labels.some(label=>label.startsWith('Pression')));
  assert.ok(labels.some(label=>label.startsWith('Résistance')));
  markers.forces=false;
  labels.length=0;
  drawPressure(context,view,game,1,()=>{});
  assert.deepEqual(labels,[]);
  assert.deepEqual(pressureStatus(game,false),{label:scene.label});
  assert.equal(pressureStatus({...game},true),undefined);
  labels.length=0;
  markers.visible=false;
  drawPressure(context,view,game,1,()=>{});
  assert.deepEqual(labels,[]);
  assert.deepEqual(pressureStatus(game,true),{label:scene.label});
  assert.equal(pressureVisible(game),false);
  markers.visible=true;
  assert.equal(stopPressure(game),true);
  engine.step(game,.05);
  assert.equal(pressureStatus(game,true),undefined);
});
