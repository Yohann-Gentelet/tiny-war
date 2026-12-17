const names={soldier:'Soldat',archer:'Archer',cavalry:'Cavalier',horseArcher:'Archer monté',castle:'Château',barricade:'Barricade'};
const reasons={level:'Niveau',heavy:'Cavalerie lourde',scout:'Éclaireur',cavalryAgainstArchers:'Cavalerie contre archer',
  plantedPikes:'Piques plantées contre cavalier',charge:'Impact de charge',heavyCharge:'Charge lourde contre la milice'};
const format=new Intl.NumberFormat('fr-FR',{maximumFractionDigits:2});
const number=value=>format.format(value);
const percent=value=>number(value*100)+' %';
const signed=value=>(value>=0 ? '+' : '')+number(value);

function actor(unit) {
  if (!unit) return 'Cible inconnue';
  return [names[unit.type]??unit.type,unit.team===0 ? 'bleu' : unit.team===1 ? 'rouge' : null,
    unit.id===undefined ? null : '#'+unit.id,unit.level===undefined ? null : 'niv. '+unit.level,
    unit.squad===undefined ? null : 'esc. #'+unit.squad,unit.militia ? 'milice' : unit.role].filter(Boolean).join(' ');
}

function contribution(hit) {
  const modifiers=hit.modifiers.map(({reason,amount})=>`${reasons[reason]??reason} ${signed(amount)}`);
  if (hit.formationReduction) modifiers.push(`Protection de formation −${number(hit.formationReduction)}`);
  if (hit.intercepted) modifiers.push(`Tir intercepté · cible visée ${actor(hit.aimedTarget)}`);
  return `${actor(hit.attacker)} · ${hit.kind==='melee' ? 'mêlée' : 'tir'} · base ${number(hit.baseDamage)}`+
    (modifiers.length ? ' · '+modifiers.join(' · ') : '')+
    (hit.amount===undefined ? '' : ' · avant résistance '+number(hit.amount));
}

export function attachCombatLog(button,log) {
  const window=document.createElement('section');
  window.className='tiny-dev-log';
  window.setAttribute('aria-label','Journal de combat');
  window.hidden=true;
  window.innerHTML=`
    <header><strong>Journal de combat</strong><button type="button" data-close>Fermer</button></header>
    <div class="tiny-dev-log-tools">
      <label>Événements <select><option value="all">Tous</option><option value="impact">Impacts</option>
        <option value="other">Tirs manqués et cibles disparues</option></select></label>
      <button type="button" data-newer>Plus récents</button>
      <button type="button" data-older>Plus anciens</button>
      <span data-page></span>
      <button type="button" data-clear>Effacer</button>
    </div>
    <div class="tiny-dev-log-entries" tabindex="0" aria-label="Événements de combat"></div>`;
  document.body.append(window);
  const list=window.querySelector('.tiny-dev-log-entries'), filter=window.querySelector('select');
  const newer=window.querySelector('[data-newer]'), older=window.querySelector('[data-older]');
  const pageSize=50;
  let version=-1, generation=-1, page=0, events=[];

  function refresh() {
    if (window.hidden || version===log.version) return;
    if (generation!==log.generation) {
      generation=log.generation;
      page=0;
      list.scrollTop=0;
    } else if (page>0 && version!==-1) return;
    version=log.version;
    const fragment=document.createDocumentFragment(), mode=filter.value;
    if (page===0) events=log.latest().filter(event=>mode==='all' || (event.type==='impact')===(mode==='impact'));
    const pages=Math.max(1,Math.ceil(events.length/pageSize));
    newer.disabled=page===0;
    older.disabled=page+1>=pages;
    window.querySelector('[data-page]').textContent=`${page+1} / ${pages}`;
    for (const event of events.slice(page*pageSize,(page+1)*pageSize)) {
      const item=document.createElement('article');
      const title=document.createElement('strong');
      if (event.type==='impact') {
        const {target,appliedDamage,hpBefore,hpAfter,resistance,rawDamage,hits}=event;
        const gross=hits.reduce((sum,hit)=>sum+hit.amount+hit.formationReduction,0);
        const defense=gross ? (gross-rawDamage*(1-resistance))/gross : 0;
        const excess=Math.max(0,rawDamage*(1-resistance)-appliedDamage);
        title.textContent=`${number(event.time)} s · ${actor(target)} · ${number(appliedDamage)} PV perdus`;
        const detail=document.createElement('p');
        detail.textContent=`PV ${number(hpBefore)} → ${number(hpAfter)} · résistance ${percent(resistance)} · réduction totale par la défense ${percent(defense)}`+
          (excess>.005 ? ` · ${number(excess)} dégâts excédentaires` : '');
        item.append(title,detail);
        const contributions=document.createElement('ul');
        for (const hit of hits) {
          const entry=document.createElement('li');
          entry.textContent=contribution(hit);
          contributions.append(entry);
        }
        item.append(contributions);
      } else {
        title.textContent=`${number(event.time)} s · ${event.type==='miss' ? 'Tir manqué' : 'Cible disparue'} · ${actor(event.aimedTarget)} · 0 PV perdus`;
        const detail=document.createElement('p');
        detail.textContent=contribution(event)+(event.missChance ? ` · risque de rater ${percent(event.missChance)}` : '');
        item.append(title,detail);
      }
      fragment.append(item);
    }
    if (!fragment.childNodes.length) fragment.append('Aucun événement à afficher.');
    list.replaceChildren(fragment);
  }

  button.onclick=()=>{
    window.hidden=false;
    refresh();
    window.querySelector('[data-close]').focus();
  };
  window.addEventListener('keydown',event=>{
    event.stopPropagation();
    if (event.key==='Escape') window.querySelector('[data-close]').click();
  });
  function showPage(index) {
    page=index;
    version=-1;
    list.scrollTop=0;
    refresh();
  }
  newer.onclick=()=>showPage(page-1);
  older.onclick=()=>showPage(page+1);
  window.querySelector('[data-close]').onclick=()=>{ window.hidden=true; button.focus(); };
  window.querySelector('[data-clear]').onclick=()=>{ log.clear(); showPage(0); };
  filter.onchange=()=>showPage(0);
  return refresh;
}
