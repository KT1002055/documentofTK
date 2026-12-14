// Python 실행 환경 설정
const BASE = 'https://cdn.jsdelivr.net/pyodide/v0.27.7/full/';
let py;
let chain = Promise.resolve();

async function handle({id,type,payload}) {
  try {
    let result;

    // 기존 교수님 프로그램 초기화
    if(type==='init') {
      postMessage({type:'status',text:'Python 실행 환경 준비 중…'});

      importScripts(BASE+'pyodide.js');
      py=await loadPyodide({indexURL:BASE});

      await py.loadPackage(['numpy','micropip']);

      await py.runPythonAsync(
        "import micropip\nawait micropip.install('openpyxl==3.1.5')"
      );

      const response=await fetch('./model.py', {cache:'no-store'});

      if(!response.ok)
        throw Error('model.py를 불러올 수 없습니다.');

      await py.runPythonAsync(await response.text());

      postMessage({
        type:'status',
        text:'Excel 읽기와 계수 검증 중…'
      });

      py.globals.set('raw_input',new Uint8Array(payload));
      await py.runPythonAsync('raw_bytes = raw_input.to_py()');

      result=await py.runPythonAsync('initialize(raw_bytes)');

      await py.runPythonAsync('del raw_input, raw_bytes');

    // 기존 원자료 탐색 기능
    } else if(type==='explore') {

      py.globals.set('sheet_input',payload.sheet);
      py.globals.set('row_input',payload.row||'');

      result=py.runPython('explore(sheet_input, row_input)');

    // ==============================================
    // 신규 기능: 추가 엑셀 파일 전달 및 인식
    // ==============================================
    } else if(type==='ext_load') {

      if(!py)
        throw Error('Python 실행 환경이 준비되지 않았습니다.');

      postMessage({
        type:'status',
        text:'추가 Excel 데이터 읽는 중: '+payload.key
      });

      py.globals.set('ext_key_input',payload.key);

      py.globals.set(
        'ext_raw_input',
        new Uint8Array(payload.raw)
      );

      try {
        result=await py.runPythonAsync(
          'ext_load(ext_key_input, ext_raw_input.to_py())'
        );
      } finally {
        await py.runPythonAsync(
          'del ext_key_input, ext_raw_input'
        );
      }

    // 신규 기능: 6개 파일 인식 상태 확인
    } else if(type==='ext_status') {

      if(!py)
        throw Error('Python 실행 환경이 준비되지 않았습니다.');

      result=py.runPython('ext_status()');

    
    // ==============================================
    // 신규 기능 1: 수입대체형 사업 진출 탐색
    // ==============================================
    } else if(type==='ext_market') {

      if(!py)
        throw Error('Python 실행 환경이 준비되지 않았습니다.');

      if(!['large','medium','small'].includes(payload.level))
        throw Error('지원하지 않는 산업분류입니다.');

      py.globals.set(
        'ext_level_input',
        payload.level
      );

      try {

        result=await py.runPythonAsync(
          'ext_market(ext_level_input)'
        );

      } finally {

        py.globals.delete('ext_level_input');

      }

    // ==============================================
    // 신규 기능 2: 산업별 투자 포트폴리오 분석
    // ==============================================
    } else if(type==='ext_portfolio') {

      if(!py)
        throw Error('Python 실행 환경이 준비되지 않았습니다.');

      if(!['large','medium','small'].includes(payload.level))
        throw Error('지원하지 않는 산업분류입니다.');

      py.globals.set(
        'ext_portfolio_input',
        JSON.stringify(payload)
      );

      try {

        result=await py.runPythonAsync(
          'ext_portfolio(ext_portfolio_input)'
        );

      } finally {

        py.globals.delete('ext_portfolio_input');

      }


    // ==============================================
    // 신규 기능 3: 산업별 비용 충격 및 가격 파급효과
    // ==============================================
    } else if(type==='ext_price') {

      if(!py)
        throw Error('Python 실행 환경이 준비되지 않았습니다.');

      if(!['basic','large','medium','small'].includes(payload.level))
        throw Error('지원하지 않는 산업분류입니다.');

      py.globals.set(
        'ext_price_input',
        JSON.stringify(payload)
      );

      try {

        result=await py.runPythonAsync(
          'ext_price(ext_price_input)'
        );

      } finally {

        py.globals.delete('ext_price_input');

      }

// 기존 최종수요 충격 분석 기능
    } else {

      py.globals.set(
        'scenario_input',
        JSON.stringify(payload)
      );

      result=py.runPython('simulate(scenario_input)');
    }

    postMessage({
      id,
      ok:true,
      result:JSON.parse(result)
    });

  } catch(error) {

    postMessage({
      id,
      ok:false,
      error:String(error)
    });
  }
}

// 분석 요청을 순서대로 처리
onmessage=e=>{
  chain=chain.then(()=>handle(e.data));
};
