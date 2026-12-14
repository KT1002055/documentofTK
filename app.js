const $=id=>document.getElementById(id);
const fmt=x=>Number(x).toLocaleString('ko-KR',{maximumFractionDigits:3});
let worker, nextId=0, requests=new Map(), sectors=[], rowChoices=[], cells=[], basket=[], result=null;
function text(tag,value){const e=document.createElement(tag);e.textContent=value;return e;}
function call(type,payload){return new Promise((resolve,reject)=>{const id=++nextId;requests.set(id,{resolve,reject});worker.postMessage({id,type,payload});});}
function startWorker(){worker=new Worker('./worker.js');worker.onmessage=({data:d})=>{if(d.type==='status'){$('status').textContent=d.text;return;}const p=requests.get(d.id);if(!p)return;requests.delete(d.id);d.ok?p.resolve(d.result):p.reject(Error(d.error));};worker.onerror=e=>{for(const p of requests.values())p.reject(Error(e.message||'Worker 실행 오류'));requests.clear();};}
function options(el,list){el.replaceChildren(...list.map(x=>{const o=document.createElement('option');o.value=x.code;o.textContent=x.code+' '+x.name;return o;}));}
function invalidate(){result=null;$('results').hidden=true;}
async function load(buffer){
 invalidate();basket=[];renderBasket();
 for(const id of ['sheet','row','sector','add','run','row-search','col-search','sector-search','amount'])$(id).disabled=true;
 if(worker)worker.terminate();for(const p of requests.values())p.reject(Error('데이터 다시 로드'));requests.clear();startWorker();
 try{const info=await call('init',buffer);sectors=info.sectors;options($('sector'),sectors);$('sector-search').value='';$('row-search').value='';$('col-search').value='';$('sheet').replaceChildren(...info.sheets.map(s=>{const o=text('option',s);o.value=s;return o;}));
 $('validation').textContent=JSON.stringify(info.residuals,null,2)+'\n최대 절대 잔차: 허용값 1e-8 미만';
 for(const id of ['sheet','row','sector','add','run','row-search','col-search','sector-search','amount'])$(id).disabled=false;
 await explore();$('status').textContent='준비 완료 · '+sectors.length+'개 부문 · '+info.sheets.length+'개 시트 · 계수 검증 통과';
 }catch(e){$('status').textContent='준비 실패: '+e.message+' — 새로고침 후 재시도하세요.';}
}
let exploreSeq=0;
async function explore(){const seq=++exploreSeq;try{const d=await call('explore',{sheet:$('sheet').value,row:$('row').value});if(seq!==exploreSeq)return;rowChoices=d.rows;filterRows(d.selected);cells=d.cells;$('unit').textContent=d.unit;$('explore-caption').textContent=$('sheet').value+' / 행: '+d.selected+' '+d.name;renderCells();}catch(e){$('status').textContent=e.message;}}
function filterRows(selected){const q=$('row-search').value.trim();options($('row'),rowChoices.filter(r=>(r.code+' '+r.name).includes(q)));if([...$('row').options].some(o=>o.value===selected))$('row').value=selected;}
function renderCells(){const q=$('col-search').value.trim();$('cells').replaceChildren(...cells.filter(c=>(c.code+' '+c.name).includes(q)).map(c=>{const tr=document.createElement('tr');for(const v of [c.code,c.name,c.value===null?'빈 셀':typeof c.value==='number'?fmt(c.value):c.value])tr.append(text('td',v));return tr;}));}
$('sheet').onchange=()=>{$('row-search').value='';$('row').replaceChildren();explore();};$('row').onchange=explore;
$('row-search').oninput=()=>{filterRows();if($('row').value)explore();else{$('cells').replaceChildren();$('explore-caption').textContent='일치하는 행이 없습니다.';}};
$('col-search').oninput=renderCells;
$('sector-search').oninput=()=>{const q=$('sector-search').value.trim();options($('sector'),sectors.filter(s=>(s.code+' '+s.name).includes(q)));};
function renderBasket(){$('basket').replaceChildren(...basket.map((s,i)=>{const li=text('li',s.code+' '+s.name+' / '+fmt(s.amount)+'백만원 ');const b=text('button','삭제');b.type='button';b.onclick=()=>{basket.splice(i,1);invalidate();renderBasket();};li.append(b);return li;}));$('sim-status').textContent=basket.length?basket.length+'개 입력 준비. 계산 버튼을 누르세요.':'시나리오를 추가하세요.';}
$('scenario').onsubmit=e=>{e.preventDefault();const amount=Number($('amount').value),s=sectors.find(s=>s.code===$('sector').value);if(!s||!Number.isFinite(amount)||amount<=0){$('sim-status').textContent='산업과 양의 증가액을 확인하세요.';return;}basket.push({...s,amount});invalidate();renderBasket();};
$('clear').onclick=()=>{basket=[];invalidate();renderBasket();};
$('run').onclick=async()=>{if(!basket.length){$('sim-status').textContent='시나리오를 먼저 추가하세요.';return;}const snapshot=basket.map(s=>({...s}));$('run').disabled=true;$('sim-status').textContent='계산 중…';try{const r=await call('simulate',snapshot);if(JSON.stringify(snapshot)!==JSON.stringify(basket)){$('sim-status').textContent='입력이 변경되었습니다. 다시 계산하세요.';return;}result=r;renderResult();$('sim-status').textContent='계산 완료. 아래 결과는 현재 시나리오에 대응합니다.';}catch(e){invalidate();$('sim-status').textContent='계산 실패: '+e.message;}finally{$('run').disabled=false;}};
function renderResult(){$('results').hidden=false;$('cards').replaceChildren(...[['수요 증가액',result.demand],['생산유발액',result.production],['수입유발액',result.imports],['부가가치유발액',result.valueAdded]].map(([title,v])=>{const d=text('div',title);d.className='card';d.append(text('strong',fmt(v)),text('span','백만원'));return d;}));const max=Math.max(...result.rows.map(r=>r.production),1);$('bars').replaceChildren(...result.rows.slice(0,15).map(r=>{const d=text('div',r.name+' · '+fmt(r.production)+'백만원');d.className='bar';const t=document.createElement('div');t.className='track';const f=document.createElement('div');f.className='fill';f.style.width=Math.max(0,r.production/max*100)+'%';t.append(f);d.append(t);return d;}));$('result-rows').replaceChildren(...result.rows.map(r=>{const tr=document.createElement('tr');[r.code,r.name,fmt(r.production),fmt(r.imports),fmt(r.valueAdded)].forEach(v=>tr.append(text('td',v)));return tr;}));}
function csvCell(v){let s=String(v);if(/^[=+@-]/.test(s)&&typeof v!=='number')s="'"+s;return '"'+s.replaceAll('"','""')+'"';}
$('download').onclick=()=>{if(!result)return;const rows=[['산업코드','산업명','생산유발액_백만원','수입유발액_백만원','부가가치유발액_백만원'],...result.rows.map(r=>[r.code,r.name,r.production,r.imports,r.valueAdded])];const url=URL.createObjectURL(new Blob(['\ufeff'+rows.map(r=>r.map(csvCell).join(',')).join('\r\n')],{type:'text/csv;charset=utf-8'}));const a=document.createElement('a');a.href=url;a.download='io-2023-results.csv';a.click();setTimeout(()=>URL.revokeObjectURL(url),1000);};

async function loadDefaultWorkbook(){
 try {
  $('status').textContent='기본 Excel 내려받는 중…';
  const response=await fetch('./data/io-2023.xlsx');
  if(!response.ok)throw Error('기본 Excel 다운로드 실패 (HTTP '+response.status+')');
  await load(await response.arrayBuffer());
 }catch(error){
  $('status').textContent='준비 실패: '+error.message+' — 연결 상태를 확인하고 새로고침하세요.';
 }
}
$('load-basic').onclick=async()=>{
 const button=$('load-basic');
 button.disabled=true;
 button.textContent='불러오는 중…';
 try {
  await loadDefaultWorkbook();
  const ready=!$('sheet').disabled;
  button.textContent=ready?'기본부문 불러오기 완료':'기본부문 다시 불러오기';
  button.disabled=ready;
 }finally{
  if($('sheet').disabled){button.disabled=false;button.textContent='기본부문 다시 불러오기';}
 }
};



// ==================================================
// 신규 분석 기능: 6개 엑셀 파일 불러오기
// 기존 기본부문 분석 기능과 별도로 관리
// ==================================================

const extFiles = [
  {key:'basic', file:'io-2023.xlsx', name:'기본부문'},
  {key:'large', file:'io-2023-large.xlsx', name:'통합대분류'},
  {key:'medium', file:'io-2023-medium.xlsx', name:'통합중분류'},
  {key:'small', file:'io-2023-small.xlsx', name:'통합소분류'},
  {key:'classification', file:'classification.xlsx', name:'상품분류표'},
  {key:'summary', file:'io-2023-summary.xlsx', name:'산업연관표 요약'}
];

let extReady = false;
let extLoading = false;
let extFileResults = [];

// 신규 분석용 데이터 불러오기
async function loadExtendedWorkbooks(){

  if(extLoading) return;

  const status = $('ext-status');
  const button = $('load-extended');

  // 기존 Python 실행 환경 확인
  if(!worker || $('sheet').disabled){
    status.textContent =
      '먼저 기존 기본부문 불러오기를 완료하세요.';
    return;
  }

  const activeWorker = worker;

  extLoading = true;
  extReady = false;
  extFileResults = [];

  button.disabled = true;
  button.textContent = '데이터 불러오는 중…';

  renderExtendedStatus();

  try {

    // 6개 엑셀 파일을 순서대로 불러오기
    for(const item of extFiles){

      status.textContent =
        item.name + ' 데이터 읽는 중…';

      try {

        const response = await fetch(
          './data/' + item.file
        );

        if(!response.ok){
          throw Error('HTTP ' + response.status);
        }

        const buffer = await response.arrayBuffer();

        if(worker !== activeWorker){
          throw Error('기본 데이터가 다시 초기화되었습니다.');
        }

        const info = await call('ext_load', {
          key: item.key,
          raw: buffer
        });

        extFileResults.push({
          ...item,
          loaded: true,
          sheetCount: info.sheetCount
        });

      }catch(error){

        extFileResults.push({
          ...item,
          loaded: false,
          error: error.message
        });

      }

      renderExtendedStatus();

    }

    // Python에서 최종 인식 여부 확인
    const info = await call('ext_status');

    extReady = worker === activeWorker
      && info.ready
      && extFileResults.length === extFiles.length
      && extFileResults.every(f => f.loaded);

    if(extReady){

      status.textContent =
        '준비 완료 · 6개 엑셀 파일 · '
        + info.files.reduce(
          (sum,f) => sum + f.sheetCount, 0
        )
        + '개 시트 인식';

      button.textContent = '전체 데이터 인식 완료';

    }else{

      status.textContent =
        '일부 파일의 인식에 실패했습니다.';

      button.textContent = '다시 불러오기';

    }

  }catch(error){

    status.textContent =
      '신규 데이터 로딩 실패: ' + error.message;

    button.textContent = '다시 불러오기';

  }finally{

    extLoading = false;
    button.disabled = extReady;

    if(worker === activeWorker && !$('sheet').disabled){
      $('status').textContent =
        '기본부문 분석 준비 완료';
    }

  }

}

// 신규 데이터 인식 상태 표시
function renderExtendedStatus(){

  const target = $('ext-file-list');

  if(!target) return;

  target.replaceChildren(
    ...extFiles.map(item => {

      const info = extFileResults.find(
        f => f.key === item.key
      );

      let message = '대기 중';

      if(info){

        message = info.loaded
          ? '인식 완료 · ' + info.sheetCount + '개 시트'
          : '인식 실패 · ' + info.error;

      }

      const row = document.createElement('tr');

      row.append(
        text('td', item.name),
        text('td', item.file),
        text('td', message)
      );

      return row;

    })
  );

}

// 신규 분석 버튼 연결
function bindExtendedLoader(){

  const button = $('load-extended');

  if(button){

    button.onclick = loadExtendedWorkbooks;

    renderExtendedStatus();

  }

}

if(document.readyState === 'loading'){

  document.addEventListener(
    'DOMContentLoaded',
    bindExtendedLoader
  );

}else{

  bindExtendedLoader();

}


// 신규 사업 진출 및 포트폴리오 화면 연결
(() => {
  function bind() {
    const level = $('ext-level');
    if (!level) return;
    const ids = ['ext-market-search','ext-market-sector','ext-market-run','ext-portfolio-budget','ext-portfolio-reset', ...Array.from({length:4},(_,i)=>i+1).flatMap(i=>['ext-p-sector-'+i,'ext-p-weight-'+i])];
    let data = null, seq = 0, portfolioSeq = 0;
    const num = (v,d=2) => Number(v).toLocaleString('ko-KR',{maximumFractionDigits:d});
    const hide = () => { $('ext-market-results').hidden=true; $('ext-portfolio-results').hidden=true; portfolioSeq++; };

    function cards(id,items) {
      $(id).replaceChildren(...items.map(([label,value,unit])=>{
        const el=text('div',label);
        el.className='card';
        el.append(text('strong',value),text('span',unit));
        return el;
      }));
    }

    function bars(id,items) {
      const max=Math.max(1,...items.map(x=>Math.abs(x[1])));
      $(id).replaceChildren(...items.map(([label,value,unit])=>{
        const el=text('div',label+' · '+num(value,4)+' '+unit);
        el.className='bar';
        const t=document.createElement('div');
        t.className='track';
        const f=document.createElement('div');
        f.className='fill';
        f.style.width=(Math.abs(value)/max*100)+'%';
        t.append(f);
        el.append(t);
        return el;
      }));
    }

    function validate() {
      const budget=Number($('ext-portfolio-budget').value), items=[];
      let sum=0, error='';

      for(let i=1;i<=4;i++) {
        const code=$('ext-p-sector-'+i).value;
        const w=Number($('ext-p-weight-'+i).value);

        sum+=w;
        $('ext-p-amount-'+i).textContent=num(budget*w/100);

        if(!Number.isFinite(w)||w<0||w>100)
          error='비중은 0~100%여야 합니다.';

        if(w>0){
          if(!code)
            error='투자 대상 산업을 선택하세요.';

          items.push({code,amount:budget*w/100});
        }
      }

      $('ext-p-total-weight').textContent=num(sum)+'%';
      $('ext-p-total-amount').textContent=num(budget*sum/100);

      if(!Number.isFinite(budget)||budget<=0)
        error='양의 투자금을 입력하세요.';
      else if(Math.abs(sum-100)>1e-8)
        error='투자 비중 합계는 100%여야 합니다.';
      else if(new Set(items.map(x=>x.code)).size!==items.length)
        error='산업 중복 선택은 불가능합니다.';

      $('ext-portfolio-validation').textContent=error||'배분 조건 충족';
      $('ext-portfolio-run').disabled=!data||!!error;

      return error?null:{level:level.value,budget,items};
    }

    function filter(){
      const q=$('ext-market-search').value.trim().toLowerCase();
      const el=$('ext-market-sector');
      const prev=el.value;

      options(el,data.rows.filter(r=>
        (r.code+' '+r.name).toLowerCase().includes(q)
      ));

      if([...el.options].some(o=>o.value===prev))
        el.value=prev;

      $('ext-market-run').disabled=!el.value;
      $('ext-market-results').hidden=true;
    }

    async function refresh(){
      const token=++seq;
      data=null;
      hide();

      ids.forEach(id=>$(id).disabled=true);
      validate();

      $('ext-market-status').textContent='경제지표 검증 및 계산 중…';
      $('ext-portfolio-status').textContent='경제지표 준비 중…';

      try{
        const d=await call('ext_market',{level:level.value});

        if(token!==seq)return;

        data=d;
        $('ext-market-search').value='';
        filter();

        for(let i=1;i<=4;i++){
          const el=$('ext-p-sector-'+i);

          options(el,[
            {code:'',name:'선택 안 함'},
            ...d.rows.filter(r=>r.eligible)
          ]);

          el.value='';
          $('ext-p-weight-'+i).value=i===1?100:0;
        }

        ids.forEach(id=>$(id).disabled=false);

        $('ext-market-status').textContent=
          d.rows.length+'개 상품 분석 준비 완료';

        $('ext-portfolio-status').textContent=
          '산업과 투자 비중을 설정하세요.';

        validate();

      }catch(e){

        if(token===seq){
          $('ext-market-status').textContent=
            '분석 준비 실패: '+e.message;

          $('ext-portfolio-status').textContent=e.message;
        }
      }
    }

    // ==============================================
    // 신규 기능 1: 산업별 사업 진출 탐색 그래프
    // ==============================================

    function chart(r){
      const ns='http://www.w3.org/2000/svg';
      const svg=document.createElementNS(ns,'svg');

      svg.setAttribute('viewBox','0 0 760 420');
      svg.style.width='100%';
      svg.setAttribute('role','img');
      svg.setAttribute('aria-label','국내수요액과 수입률 산점도');

      const add=(tag,attrs,label)=>{
        const e=document.createElementNS(ns,tag);

        Object.entries(attrs).forEach(([k,v])=>
          e.setAttribute(k,v)
        );

        if(label!==undefined)
          e.textContent=label;

        svg.append(e);
        return e;
      };

      const lo=Math.min(
        0,...data.rows.map(x=>x.domesticDemand)
      );

      const hi=Math.max(
        lo+1,...data.rows.map(x=>x.domesticDemand)
      );

      const top=Math.max(
        100,...data.rows.map(x=>x.importRate)
      );

      const bottom=Math.min(
        0,...data.rows.map(x=>x.importRate)
      );

      const X=v=>85+625*(v-lo)/(hi-lo);
      const Y=v=>350-310*(v-bottom)/(top-bottom);

      const mx=X(data.demandMedian);
      const my=Y(data.importRateMedian);

      for(const [x,y,w,h,c] of [
        [85,40,mx-85,my-40,'#fef3c7'],
        [mx,40,710-mx,my-40,'#dcfce7'],
        [85,my,mx-85,350-my,'#e5e7eb'],
        [mx,my,710-mx,350-my,'#dbeafe']
      ]){
        add('rect',{
          x,y,width:w,height:h,fill:c
        });
      }

      add('path',{
        d:`M85 40 V350 H710 M${mx} 40 V350 M85 ${my} H710`,
        stroke:'#64748b',
        fill:'none',
        'stroke-dasharray':'4 3'
      });

      for(let i=0;i<=4;i++){

        const x=lo+(hi-lo)*i/4;
        const y=bottom+(top-bottom)*i/4;

        add('text',{
          x:X(x),
          y:370,
          'text-anchor':'middle',
          'font-size':10,
          fill:'currentColor'
        },num(x/1000000,1));

        add('text',{
          x:78,
          y:Y(y)+4,
          'text-anchor':'end',
          'font-size':11,
          fill:'currentColor'
        },num(y,1)+'%');
      }

      add('text',{
        x:400,
        y:405,
        'text-anchor':'middle',
        fill:'currentColor'
      },'국내수요액 (조원)');

      add('text',{
        x:85,
        y:25,
        fill:'currentColor'
      },'수입률 (%)');

      for(const d of data.rows){

        const dot=add('circle',{
          cx:X(d.domesticDemand),
          cy:Y(d.importRate),
          r:3,
          fill:'#64748b',
          opacity:.65
        });

        const title=document.createElementNS(ns,'title');
        title.textContent=d.name;
        dot.append(title);
      }

      add('circle',{
        cx:X(r.domesticDemand),
        cy:Y(r.importRate),
        r:7,
        fill:'#dc2626',
        stroke:'white',
        'stroke-width':2
      });

      $('ext-market-chart').replaceChildren(svg);
      // 사분면별 경제학적 의미 및 분류 기준
      const legend=document.createElement('div');

      legend.style.cssText=
        'display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px;margin-top:16px;';

      const quadrants=[
        [
          '#fef3c7',
          'Ⅱ. 틈새 수입대체형',
          '국내수요 낮음 · 수입률 높음',
          '시장 규모는 상대적으로 작지만 특정 수입품의 대체 가능성을 탐색할 수 있는 산업.'
        ],
        [
          '#dcfce7',
          'Ⅰ. 수입대체 탐색형',
          '국내수요 높음 · 수입률 높음',
          '국내시장 규모와 수입 비중이 모두 높아 수입대체 사업의 검토 대상이 될 수 있는 산업.'
        ],
        [
          '#e5e7eb',
          'Ⅲ. 소규모 시장형',
          '국내수요 낮음 · 수입률 낮음',
          '국내시장 규모와 수입 비중이 모두 상대적으로 낮은 산업.'
        ],
        [
          '#dbeafe',
          'Ⅳ. 국내 공급 중심형',
          '국내수요 높음 · 수입률 낮음',
          '국내시장 규모가 크고 국내 공급 비중이 상대적으로 높은 산업.'
        ]
      ];

      for(const [color,name,condition,description] of quadrants){

        const box=document.createElement('div');

        box.style.cssText=
          'background:'+color+';padding:16px;border-radius:8px;color:#183247;';

        box.append(text('strong',name));

        const criteria=text('p',condition);
        criteria.style.cssText=
          'font-size:14px;font-weight:600;margin:8px 0;';

        const detail=text('p',description);
        detail.style.cssText=
          'font-size:14px;line-height:1.6;margin:0;';

        box.append(criteria,detail);
        legend.append(box);
      }

      $('ext-market-chart').append(legend);

      const note=text(
        'p',
        '분류 기준: 선택한 산업분류 내 국내수요액과 수입률의 중앙값을 기준으로 구분합니다. 중앙값과 동일한 경우 낮은 영역에 포함합니다. 본 분석은 상대적인 시장 구조를 평가하며 실제 사업의 수익성이나 성공 가능성을 보장하지 않습니다.'
      );

      note.style.cssText=
        'font-size:13px;line-height:1.7;color:#64748b;margin-top:14px;';

      $('ext-market-chart').append(note);

    }

    level.onchange=refresh;

    $('ext-market-search').oninput=()=>{
      if(data)filter();
    };

    $('ext-market-sector').onchange=()=>{
      $('ext-market-results').hidden=true;
    };

    $('ext-market-run').onclick=()=>{

      if(!data)return;

      const r=data.rows.find(
        x=>x.code===$('ext-market-sector').value
      );

      if(!r)return;

      const names=[
        '',
        '수입대체 탐색형',
        '틈새 수입대체형',
        '소규모 시장형',
        '국내 공급 중심형'
      ];

      cards('ext-market-cards',[
        ['선택 상품',r.name,''],
        ['국내수요액',num(r.domesticDemand/1000000),'조원'],
        ['수입률',num(r.importRate),'%'],
        ['분류 결과',names[r.quadrant],'']
      ]);

      chart(r);

      $('ext-market-interpretation').textContent=
        r.name+' · '+names[r.quadrant]
        +' / 국내수요 중앙값 '
        +num(data.demandMedian/1000000,2)+'조원, 수입률 중앙값 '
        +num(data.importRateMedian)+'%. '
        +(!r.eligible
          ?'국내 산출이 없어 포트폴리오 선택 불가.'
          :'');

      $('ext-market-results').hidden=false;
    };

    // ==============================================
    // 신규 기능 2: 산업별 투자 포트폴리오
    // ==============================================

    const changed=()=>{
      portfolioSeq++;
      $('ext-portfolio-results').hidden=true;
      validate();
    };

    for(let i=1;i<=4;i++){

      $('ext-p-sector-'+i).onchange=changed;
      $('ext-p-weight-'+i).oninput=changed;

    }

    $('ext-portfolio-budget').oninput=changed;

    $('ext-portfolio-reset').onclick=()=>{

      for(let i=1;i<=4;i++){

        $('ext-p-sector-'+i).value='';
        $('ext-p-weight-'+i).value=i===1?100:0;

      }

      $('ext-portfolio-budget').value=100;
      changed();
    };

    $('ext-portfolio-run').onclick=async()=>{

      const p=validate();

      if(!p)return;

      const token=++portfolioSeq;

      $('ext-portfolio-run').disabled=true;
      $('ext-portfolio-results').hidden=true;
      $('ext-portfolio-status').textContent='계산 중…';

      try{

        const r=await call('ext_portfolio',p);

        if(token!==portfolioSeq)return;

        const a=r.averages;
        const b=r.benchmarks;

        bars(
          'ext-portfolio-allocation',
          r.rows.map(x=>[x.name,x.weight*100,'%'])
        );

        // A. 수익성 관련 산업구조

        cards('ext-profit-cards',[
          ['영업잉여율',num(a.operatingSurplusRate),'%'],
          ['부가가치율',num(a.valueAddedRate),'%']
        ]);

        // B. 공급망 의존성 및 산업연계성

        cards('ext-risk-cards',[
          ['수입의존도',num(a.importDependence),'%'],
          ['중간투입률',num(a.intermediateRate),'%'],
          ['영향력계수',num(a.backward,4),''],
          ['감응도계수',num(a.forward,4),''],
          ['수입유발계수',num(a.importCoefficient,4),'원/원']
        ]);

        $('ext-risk-chart').textContent=
          '전산업 비교 기준(연장표): 수입의존도 '
          +num(b.importDependence)
          +'%, 수입유발계수 '
          +num(b.importCoefficient,4)
          +', 영향력·감응도 1. '
          +'수치는 투자비중 가중평균이며 위기 확률이 아닙니다.';

        // C. 국민경제 파급효과

        const impacts=[
          ['생산유발액',r.production,'백만원'],
          ['부가가치유발액',r.valueAdded,'백만원'],
          ['수입유발액',r.imports,'백만원']
        ];

        cards(
          'ext-impact-cards',
          impacts.map(([n,v,u])=>[n,num(v),u])
        );

        bars('ext-impact-chart',impacts);

        $('ext-portfolio-rows').replaceChildren(
          ...r.rows.map(x=>{

            const tr=document.createElement('tr');

            [
              x.name,
              num(x.weight*100),
              num(x.amount),
              num(x.productionEffect),
              num(x.valueAddedEffect),
              num(x.importEffect)
            ].forEach(v=>tr.append(text('td',v)));

            return tr;
          })
        );

        $('ext-portfolio-results').hidden=false;
        $('ext-portfolio-status').textContent='계산 완료';

      }catch(e){

        if(token===portfolioSeq)
          $('ext-portfolio-status').textContent=
            '계산 실패: '+e.message;

      }finally{

        if(token===portfolioSeq)
          validate();

      }
    };

    // ==============================================
    // 기존 로더 완료 후 신규 기능 활성화
    // ==============================================

    const button=$('load-extended');

    const original=button.onclick||loadExtendedWorkbooks;

    button.onclick=async function(e){

      await original.call(this,e);

      if(extReady){

        level.disabled=false;
        await refresh();

      }
    };

    if(extReady){

      level.disabled=false;
      refresh();

    }
  }

  if(document.readyState==='loading')
    document.addEventListener('DOMContentLoaded',bind);
  else
    bind();

})();

// ==================================================
// 신규 기능 3: 산업별 비용 충격 및 가격 파급효과
// ==================================================

(() => {

  function bindPriceModel(){

    const level = $('ext-price-level');
    if(!level) return;

    const type = $('ext-price-type');
    const search = $('ext-price-search');
    const sector = $('ext-price-sector');
    const shock = $('ext-price-shock');
    const run = $('ext-price-run');
    const reset = $('ext-price-reset');
    const status = $('ext-price-status');
    const results = $('ext-price-results');

    let data = null;
    let seq = 0;
    let busy = false;

    const num = (v,d=4) =>
      Number(v).toLocaleString('ko-KR',{
        maximumFractionDigits:d
      });

    const signed = v =>
      (v>0?'+':'') + num(v);

    const controls = [
      level,type,search,sector,shock,run,reset
    ];

    // 기존 분석 결과 숨기기
    function invalidate(){

      seq++;
      busy = false;
      results.hidden = true;

    }

    // 입력값 검증
    function validate(){

      const value = Number(shock.value);

      const valid =
        extReady &&
        data &&
        sector.value !== '' &&
        shock.value.trim() !== '' &&
        Number.isFinite(value) &&
        value >= -100;

      run.disabled = !valid || busy;

      return valid;

    }

    // 충격 유형별 설명
    function guide(){

      const guides = {

        import:
          '선택한 수입품의 가격 변화율을 입력하세요.',

        wage:
          '선택 산업의 임금 변화율을 입력하세요. 노동투입량은 일정하다고 가정합니다.',

        cost:
          '기준 산출가격 대비 외생적 단위비용 변화율을 입력하세요.'

      };

      $('ext-price-guide').textContent =
        guides[type.value] +
        ' 양수는 상승, 음수는 하락을 의미합니다.';

    }

    // 산업 및 상품 검색
    function filter(){

      if(!data) return;

      const q = search.value.trim().toLowerCase();
      const prev = sector.value;

      const rows = data.rows.filter(r => {

        const match =
          (r.code+' '+r.name)
          .toLowerCase().includes(q);

        const eligible =
          type.value === 'import'
            ? r.imports > 0
            : r.eligible;

        return match && eligible;

      });

      options(sector,rows);

      if(rows.some(r=>r.code===prev))
        sector.value=prev;

      validate();

      status.textContent = rows.length
        ? rows.length+'개 상품 선택 가능'
        : '선택 가능한 상품이 없습니다.';

    }

    // 산업분류 변경 시 기존 자료 재활용
    async function refresh(){

      invalidate();

      const token = seq;

      data = null;

      controls.forEach(el=>el.disabled=true);

      status.textContent =
        '산업별 경제지표 불러오는 중…';

      try{

        const d = await call('ext_market',{
          level:level.value
        });

        if(token!==seq) return;

        data = d;

        search.value = '';

        controls.forEach(el=>el.disabled=false);

        guide();
        filter();

      }catch(e){

        if(token!==seq) return;

        level.disabled = false;
        reset.disabled = false;

        status.textContent =
          '분석 준비 실패: '+e.message;

      }

    }

    // A. 분석 결과 요약 카드
    function renderCards(r){

      const top = r.rows[0];

      const types = {
        import:'수입물가 변화',
        wage:'임금 변화',
        cost:'외생적 단위비용 변화'
      };

      const items = [

        ['충격 대상',r.name,''],

        ['충격 유형',types[r.shockType],''],

        ['입력 변화율',signed(r.shock),'%'],

        [
          '총산출액 가중평균 가격 변화율',
          signed(r.average),
          '%'
        ],

        [
          '최대 영향 산업',
          top ? top.name : '없음',
          ''
        ],

        [
          '최대 가격 변화율',
          top ? signed(top.total) : '0',
          '%'
        ]

      ];

      $('ext-price-cards').replaceChildren(
        ...items.map(([label,value,unit])=>{

          const el = text('div',label);
          el.className = 'card';

          el.append(
            text('strong',value),
            text('span',unit)
          );

          return el;

        })
      );

    }

    // B. 직접·간접 가격 파급효과 그래프
    function renderChart(rows){

      const target = $('ext-price-chart');
      target.replaceChildren();

      const top = rows.slice(0,10);

      const max = Math.max(
        0.000001,
        ...top.map(r=>
          Math.abs(r.direct)+Math.abs(r.indirect)
        )
      );

      const legend = text(
        'p',
        '■ 직접효과(파란색)   ■ 간접효과(주황색)'
      );

      target.append(legend);

      for(const r of top){

        const item = document.createElement('div');

        item.style.cssText =
          'margin:16px 0;';

        const label = text(
          'div',
          r.name+' · 총효과 '+signed(r.total)+'%'
        );

        label.style.fontWeight='600';

        const track = document.createElement('div');

        track.style.cssText =
          'display:flex;position:relative;'+
          'height:24px;background:#e5e7eb;'+
          'border-radius:4px;overflow:hidden;'+
          'margin:6px 0;';

        // 중앙의 0을 기준으로 양수·음수 구분
        const left = document.createElement('div');
        const right = document.createElement('div');

        left.style.cssText =
          'width:50%;display:flex;'+
          'flex-direction:row-reverse;'+
          'border-right:1px solid #64748b;';

        right.style.cssText =
          'width:50%;display:flex;';

        for(const [value,color,name] of [

          [r.direct,'#527da8','직접효과'],

          [r.indirect,'#d5a04c','간접효과']

        ]){

          const bar = document.createElement('div');

          bar.style.cssText =
            'height:100%;flex-shrink:0;'+
            'background:'+color+';'+
            'width:'+
            (Math.abs(value)/max*100)+'%;';

          bar.title =
            name+': '+signed(value)+'%p';

          if(value<0)
            left.append(bar);
          else
            right.append(bar);

        }

        track.append(left,right);

        const detail = text(
          'small',
          '직접 '+signed(r.direct)+'%p / '+
          '간접 '+signed(r.indirect)+'%p'
        );

        item.append(label,track,detail);

        target.append(item);

      }

      const axis = document.createElement('div');

      axis.style.cssText =
        'display:flex;justify-content:space-between;'+
        'font-size:12px;color:#64748b;';

      axis.append(
        text('span','−'+num(max)+'%p'),
        text('span','0'),
        text('span','+'+num(max)+'%p')
      );

      target.append(axis);

    }

    // C. 전체 산업별 가격 변화 표
    function renderTable(rows){

      $('ext-price-rows').replaceChildren(

        ...rows.map((r,i)=>{

          const tr = document.createElement('tr');

          const values = [

            i+1,

            r.code,

            r.name,

            signed(r.direct),

            signed(r.indirect),

            signed(r.total),

            num(r.priceIndex)

          ];

          values.forEach(v=>
            tr.append(text('td',v))
          );

          return tr;

        })

      );

    }

    
    // ==============================================
    // D. 투자 포트폴리오의 가격 충격 노출도
    // ==============================================

    let lastPriceResult = null;

    function renderPortfolioExposure(r){

      lastPriceResult = r;

      const panel = $('ext-exposure-results');
      const message = $('ext-exposure-status');

      if(!panel || !message) return;

      panel.hidden = true;

      // 산업분류 일치 여부 확인
      const portfolioLevel = $('ext-level');

      if(!extReady || portfolioLevel.disabled){

        message.textContent =
          '포트폴리오 데이터를 먼저 불러오세요.';

        return;

      }

      if(portfolioLevel.value !== r.level){

        message.textContent =
          '3-2와 3-3의 산업분류를 동일하게 설정하세요.';

        return;

      }

      const items = [];
      let totalWeight = 0;

      // 기존 포트폴리오 산업 및 투자 비중 가져오기
      for(let i=1; i<=4; i++){

        const sectorInput = $('ext-p-sector-'+i);
        const weightInput = $('ext-p-weight-'+i);

        if(sectorInput.disabled || weightInput.disabled){

          message.textContent =
            '포트폴리오 데이터 준비 중입니다.';

          return;

        }

        const code = sectorInput.value;
        const weight = Number(weightInput.value);

        if(
          weightInput.value.trim() === '' ||
          !Number.isFinite(weight) ||
          weight < 0 ||
          weight > 100
        ){

          message.textContent =
            '투자 비중은 0~100%로 설정하세요.';

          return;

        }

        totalWeight += weight;

        if(weight === 0) continue;

        if(!code){

          message.textContent =
            '투자 대상 산업을 선택하세요.';

          return;

        }

        items.push({code,weight});

      }

      // 투자 비중 합계 검증
      if(Math.abs(totalWeight-100)>1e-8){

        message.textContent =
          '투자 비중의 합계가 100%여야 합니다.';

        return;

      }

      // 산업 중복 선택 검증
      if(new Set(items.map(x=>x.code)).size !== items.length){

        message.textContent =
          '동일한 산업을 중복 선택할 수 없습니다.';

        return;

      }

      // 가격모형 계산 결과 연결
      const rows = [];

      for(const item of items){

        const priceRow = r.rows.find(
          x => String(x.code) === String(item.code)
        );

        if(!priceRow){

          message.textContent =
            '선택 산업의 가격 분석 결과가 없습니다.';

          return;

        }

        if(![
          priceRow.direct,
          priceRow.indirect,
          priceRow.total
        ].every(Number.isFinite)){

          message.textContent =
            '가격 분석 수치를 확인하세요.';

          return;

        }

        const w = item.weight / 100;

        rows.push({

          code: item.code,
          name: priceRow.name,
          weight: item.weight,

          direct: priceRow.direct,
          indirect: priceRow.indirect,
          total: priceRow.total,

          weightedDirect: w * priceRow.direct,
          weightedIndirect: w * priceRow.indirect,

          contribution: w * priceRow.total

        });

      }

      // 포트폴리오 가중평균 계산
      const direct = rows.reduce(
        (sum,x)=>sum+x.weightedDirect,0
      );

      const indirect = rows.reduce(
        (sum,x)=>sum+x.weightedIndirect,0
      );

      const exposure = rows.reduce(
        (sum,x)=>sum+x.contribution,0
      );

      const highest = [...rows].sort(
        (a,b)=>
          Math.abs(b.contribution) -
          Math.abs(a.contribution)
      )[0];

      // 결과 요약 카드
      const cards = [

        ['가중평균 가격 충격 노출도',
          signed(exposure),'%'],

        ['가중평균 직접효과',
          signed(direct),'%p'],

        ['가중평균 간접효과',
          signed(indirect),'%p'],

        ['최대 충격 기여 산업',
          highest ? highest.name : '없음','']

      ];

      $('ext-exposure-cards').replaceChildren(

        ...cards.map(([label,value,unit])=>{

          const el = text('div',label);

          el.className = 'card';

          el.append(
            text('strong',value),
            text('span',unit)
          );

          return el;

        })

      );

      // 산업별 가격 충격 기여도 표
      $('ext-exposure-rows').replaceChildren(

        ...rows.map(x=>{

          const tr = document.createElement('tr');

          [

            x.name,
            num(x.weight),
            signed(x.direct),
            signed(x.indirect),
            signed(x.total),
            signed(x.contribution)

          ].forEach(v=>tr.append(text('td',v)));

          return tr;

        })

      );

      $('ext-exposure-total').textContent =
        signed(exposure)+'%';

      // 산업별 충격 기여도 그래프
      const chart = $('ext-exposure-chart');

      chart.replaceChildren();

      const max = Math.max(
        0.000001,
        ...rows.map(x=>Math.abs(x.contribution))
      );

      for(const x of rows){

        const item = document.createElement('div');

        item.style.margin = '14px 0';

        const label = text(
          'div',
          x.name+' · '+signed(x.contribution)+'%p'
        );

        const track = document.createElement('div');

        track.style.cssText =
          'height:22px;background:#e5e7eb;'+
          'border-radius:4px;overflow:hidden;'+
          'margin:6px 0;';

        const bar = document.createElement('div');

        bar.style.cssText =
          'height:100%;background:'+
          (x.contribution >= 0
            ? '#527da8'
            : '#529b91')+
          ';width:'+
          (Math.abs(x.contribution)/max*100)+'%;';

        track.append(bar);
        item.append(label,track);
        chart.append(item);

      }

      chart.append(text(
        'small',
        '막대 길이는 기여도의 절댓값을 나타냅니다.'
      ));

      message.textContent =
        '현재 포트폴리오 연계 분석 완료 · '+
        rows.length+'개 산업';

      panel.hidden = false;

    }

    // 투자 비중 변경 시 자동 재계산
    function refreshPortfolioExposure(){

      if(lastPriceResult && !results.hidden){

        renderPortfolioExposure(lastPriceResult);

      }

    }

    $('ext-portfolio-section').addEventListener(
      'input',refreshPortfolioExposure
    );

    $('ext-portfolio-section').addEventListener(
      'change',refreshPortfolioExposure
    );

    $('ext-portfolio-reset').addEventListener(
      'click',refreshPortfolioExposure
    );

    $('ext-level').addEventListener(
      'change',refreshPortfolioExposure
    );

// 사용자 입력 변경
    level.onchange = refresh;

    type.onchange = ()=>{

      invalidate();
      guide();
      filter();

    };

    search.oninput = ()=>{

      invalidate();
      filter();

    };

    sector.onchange = ()=>{

      invalidate();
      validate();

      status.textContent =
        '충격 변화율을 설정하고 분석하세요.';

    };

    shock.oninput = ()=>{

      invalidate();
      validate();

      status.textContent =
        '충격 변화율을 확인하세요.';

    };

    // 초기화
    reset.onclick = ()=>{

      invalidate();

      level.value = 'large';
      type.value = 'import';
      search.value = '';
      shock.value = '10';

      refresh();

    };

    // 가격모형 실행
    run.onclick = async ()=>{

      if(!validate()) return;

      const token = ++seq;

      busy = true;
      run.disabled = true;
      results.hidden = true;

      status.textContent =
        '가격 파급효과 계산 중…';

      try{

        const r = await call('ext_price',{

          level:level.value,

          code:sector.value,

          shockType:type.value,

          shock:Number(shock.value)

        });

        if(token!==seq) return;

        renderCards(r);
        renderChart(r.rows);
        renderTable(r.rows);

        results.hidden = false;

        renderPortfolioExposure(r);
       
        status.textContent =
          '계산 완료 · '+r.rows.length+
          '개 국내 생산 부문 · 행렬 검증 통과';

      }catch(e){

        if(token===seq){

          results.hidden = true;

          status.textContent =
            '계산 실패: '+e.message;

        }

      }finally{

        if(token===seq){

          busy = false;
          validate();

        }

      }

    };

    // 기존 데이터 로더 완료 후 가격모형 활성화
    const loader = $('load-extended');

    const original =
      loader.onclick || loadExtendedWorkbooks;

    loader.onclick = async function(e){

      await original.call(this,e);

      if(extReady){

        await refresh();

      }

    };

    if(extReady) refresh();

  }

  if(document.readyState==='loading'){

    document.addEventListener(
      'DOMContentLoaded',
      bindPriceModel
    );

  }else{

    bindPriceModel();

  }

})();


