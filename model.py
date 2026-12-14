import json, io
import numpy as np
import openpyxl
book = None

def emit(x):
    return json.dumps(x, ensure_ascii=False, allow_nan=False)

def initialize(raw):
    global book, codes, names, L, M, V, sheets, valid
    wb = openpyxl.load_workbook(io.BytesIO(bytes(raw)), read_only=True, data_only=True)
    book = {s: list(wb[s].values) for s in wb.sheetnames}
    wb.close()
    sheets = list(book)
    base = book['국산투입계수(Ad)']
    codes = [str(c) for c in base[4][2:] if c is not None and str(c).isdigit() and int(str(c)) < 9000]
    if len(codes) != 380 or len(set(codes)) != len(codes):
        raise ValueError('이 버전은 첨부된 2023년 380부문 워크북 구조만 지원합니다.')
    nm = {str(r[0]): str(r[1]) for r in base[6:]}
    names = [nm[c] for c in codes]
    def matrix(s):
        rows = book[s]
        ri = {str(r[0]): i for i,r in enumerate(rows) if r}
        ci = {str(c): i for i,c in enumerate(rows[4])}
        a = np.array([[rows[ri[c]][ci[k]] for k in codes] for c in codes], dtype=float)
        if not np.isfinite(a).all(): raise ValueError(s + ': 비수치 또는 결측 데이터')
        return a
    L = matrix('생산유발계수'); M = matrix('수입유발계수'); V = matrix('부가가치유발계수')
    ad = matrix('국산투입계수(Ad)'); am = matrix('수입투입계수(Am)')
    rows=book['총투입계수(A)']; ci={str(c):i for i,c in enumerate(rows[4])}
    vr=next(r for r in rows if str(r[0])=='9690')
    v=np.array([vr[ci[c]] for c in codes],dtype=float)
    residuals = {'생산':float(np.max(np.abs((np.eye(len(codes))-ad)@L-np.eye(len(codes))))),
                 '수입':float(np.max(np.abs(am@L-M))),
                 '부가가치':float(np.max(np.abs(v[:,None]*L-V)))}
    valid = max(residuals.values()) < 1e-8
    if not valid: raise ValueError('계수 검증 실패: '+str(residuals))
    return emit({'sectors':[{'code':c,'name':n} for c,n in zip(codes,names)],
                 'sheets':sheets,'residuals':residuals})

def explore(sheet, rowcode):
    rows=book[sheet]
    choices=[{'code':str(r[0]),'name':str(r[1])} for r in rows[6:] if len(r)>1 and r[0] is not None and r[1] is not None]
    chosen=next((r for r in rows[6:] if str(r[0])==rowcode),None)
    if chosen is None: chosen=next(r for r in rows[6:] if r[0] is not None and r[1] is not None)
    cells=[]
    for i in range(2,len(rows[4])):
        if rows[4][i] is None: continue
        val=chosen[i] if i<len(chosen) else None
        if isinstance(val,(float,int)): val=float(val)
        elif val is not None: val=str(val)
        cells.append({'code':str(rows[4][i]),'name':str(rows[5][i] or ''),'value':val})
    return emit({'rows':choices,'selected':str(chosen[0]),'name':str(chosen[1]),
                 'unit':str(rows[3][0] or '係数').replace('係数','계수 / 비율: 행·열 명칭 확인'), 'cells':cells})

def simulate(payload):
    if not valid: raise ValueError('검증된 데이터가 없습니다.')
    shocks=json.loads(payload); f=np.zeros(len(codes))
    for s in shocks:
        a=float(s['amount'])
        if not np.isfinite(a) or a<0: raise ValueError('수요 증가액은 유한한 0 이상의 수여야 합니다.')
        f[codes.index(s['code'])]+=a
    if not f.sum()>0: raise ValueError('한 산업 이상의 양의 수요 증가액을 입력하세요.')
    x=L@f; m=M@f; v=V@f
    result=[{'code':c,'name':n,'production':float(a),'imports':float(b),'valueAdded':float(d)}
            for c,n,a,b,d in zip(codes,names,x,m,v)]
    result.sort(key=lambda r:r['production'],reverse=True)
    return emit({'demand':float(f.sum()),'production':float(x.sum()),'imports':float(m.sum()),
                 'valueAdded':float(v.sum()),'multiplier':float(x.sum()/f.sum()),'rows':result})


# ==================================================
# 신규 기능 1: 산업연관분석용 6개 엑셀 데이터 등록
# 기존 교수님 프로그램과 별도로 관리
# ==================================================

EXT_FILES = {
    "basic": "io-2023.xlsx",
    "large": "io-2023-large.xlsx",
    "medium": "io-2023-medium.xlsx",
    "small": "io-2023-small.xlsx",
    "classification": "classification.xlsx",
    "summary": "io-2023-summary.xlsx"
}

EXT_LEVELS = {
    "basic": "기본부문",
    "large": "통합대분류",
    "medium": "통합중분류",
    "small": "통합소분류",
    "classification": "상품분류표",
    "summary": "산업연관표 요약"
}

EXT_COUNTS = {
    "basic": 380,
    "large": 33,
    "medium": 83,
    "small": 165
}

EXT_REQUIRED_SHEETS = {
    "A표_총거래표(생산자)",
    "A표_수입거래표(생산자)",
    "A표_국산거래표(생산자)",
    "총투입계수(A)",
    "수입투입계수(Am)",
    "국산투입계수(Ad)",
    "생산유발계수",
    "수입유발계수",
    "부가가치유발계수",
    "최종수요 항목별 생산유발액",
    "최종수요 항목별 수입유발액",
    "최종수요 항목별 부가가치유발액"
}

# 신규 분석 전용 데이터 저장소
ext_books = {}


def ext_load(key, raw):

    key = str(key)

    if key not in EXT_FILES:
        raise ValueError("지원하지 않는 파일: " + key)

    wb = openpyxl.load_workbook(
        io.BytesIO(bytes(raw)),
        read_only=True,
        data_only=True
    )

    try:

        sheet_names = list(wb.sheetnames)

        if key in EXT_COUNTS:

            missing = (
                EXT_REQUIRED_SHEETS - set(sheet_names)
            )

            if missing:
                raise ValueError(
                    "필수 시트 누락: "
                    + ", ".join(sorted(missing))
                )

        elif key == "classification":

            if "부문분류" not in sheet_names:
                raise ValueError(
                    "상품분류표 시트 누락"
                )

        elif key == "summary":

            required = {
                "1. 총산출 및 구성",
                "2. 부가가치 및 구성",
                "5. 수입의존도",
                "9. 수출률 및 구성",
                "10. 수입률 및 구성",
                "11. 생산유발계수",
                "12. 부가가치유발계수",
                "13. 수입유발계수",
                "14. 영향력계수 및 감응도계수"
            }

            missing = required - set(sheet_names)

            if missing:
                raise ValueError(
                    "요약표 필수 시트 누락: "
                    + ", ".join(sorted(missing))
                )

        loaded = {
            name: list(wb[name].values)
            for name in sheet_names
        }

    finally:

        wb.close()

    # 신규 데이터만 저장
    ext_books[key] = loaded

    return emit({
        "key": key,
        "file": EXT_FILES[key],
        "name": EXT_LEVELS[key],
        "sheetCount": len(sheet_names),
        "sheets": sheet_names,
        "loaded": True
    })


# 6개 파일 인식 여부 확인
def ext_status():

    result = []

    for key, filename in EXT_FILES.items():

        loaded = key in ext_books

        result.append({
            "key": key,
            "file": filename,
            "name": EXT_LEVELS[key],
            "loaded": loaded,
            "sheetCount": (
                len(ext_books[key])
                if loaded else 0
            ),
            "sheets": (
                list(ext_books[key])
                if loaded else []
            )
        })

    return emit({
        "total": len(EXT_FILES),
        "loaded": len(ext_books),
        "ready": len(ext_books) == len(EXT_FILES),
        "files": result
    })


# ==================================================
# 신규 기능: 2023년 사업 진출 및 자금배분 분석
# ==================================================

def ext_analysis_data(level):
    if level not in ('basic', 'large', 'medium', 'small'):
        raise ValueError('지원하지 않는 분류입니다.')
    if not all(k in ext_books for k in EXT_FILES):
        raise ValueError('6개 Excel 파일을 먼저 인식하세요.')
    b = ext_books[level]
    total = b['A표_총거래표(생산자)']
    if '백만원' not in str(total[3][0]):
        raise ValueError('금액 단위 검증 실패')
    n = EXT_COUNTS[level]
    cs = [str(c) for c in total[4][2:2+n]]
    if len(set(cs)) != n or str(total[4][2+n]) != '9090':
        raise ValueError('상품코드 검증 실패')

    # 상품분류표의 병합 셀은 직전 분류를 이어받음
    mapping = {}
    current = {}

    for r in ext_books['classification']['부문분류'][3:]:
        if not r[0] or not str(r[0]).isdigit() or len(str(r[0])) != 4 or int(r[0]) >= 9000:
            continue
        for k, j in [('basic',0),('small',2),('medium',4),('large',6)]:
            if r[j] is not None:
                current[k] = {
                    'code':str(r[j]),
                    'name':str(r[j+1]).strip()
                }
        if len(current) == 4:
            mapping[str(r[0])] = dict(current)

    if len(mapping) != EXT_COUNTS['basic']:
        raise ValueError('상품분류표 기본부문 수 검증 실패')

    groups = {c:[] for c in cs}

    for bc, path in mapping.items():
        c = path[level]['code']
        if c not in groups:
            raise ValueError('상품분류표 코드 불일치: '+c)
        groups[c].append(bc)

    def indexes(rows):
        return (
            {str(r[0]):i for i,r in enumerate(rows[6:],6) if r[0] is not None},
            {str(c):i for i,c in enumerate(rows[4]) if c is not None}
        )

    def get(rows, ri, ci, r, c):
        v = rows[ri[r]][ci[c]]
        if not isinstance(v,(int,float)) or not np.isfinite(v):
            raise ValueError('비수치 또는 결측: '+r+'/'+c)
        return float(v)

    ri,ci = indexes(total)

    basic = ext_books['basic']['A표_총거래표(생산자)']
    bri,bci = indexes(basic)

    matrices = {}

    for s in (
        '생산유발계수',
        '수입유발계수',
        '부가가치유발계수',
        '수입투입계수(Am)',
        '국산투입계수(Ad)'
    ):
        rows = b[s]
        rr,cc = indexes(rows)
        matrices[s] = np.array([
            [get(rows,rr,cc,r,c) for c in cs]
            for r in cs
        ])

    l = matrices['생산유발계수']
    m = matrices['수입유발계수']
    v = matrices['부가가치유발계수']
    am = matrices['수입투입계수(Am)']
    ad = matrices['국산투입계수(Ad)']

    pc = l.sum(axis=0)
    mc = m.sum(axis=0)
    vc = v.sum(axis=0)

    if max(
        np.max(np.abs((np.eye(n)-ad)@l-np.eye(n))),
        np.max(np.abs(am@l-m))
    ) > 1e-8:
        raise ValueError('유발계수 행렬 검증 실패')

    a = b['총투입계수(A)']
    ar,ac = indexes(a)

    out = []

    for i,c in enumerate(cs):

        def t(k):
            return get(total,ri,ci,c,k)

        def rate(k):
            return 100*get(a,ar,ac,k,c)

        supply = t('9390')
        output = t('9310')
        demand = t('9290')-t('9140')

        for k in ('9290','9140','9310','9329','9390'):
            if abs(
                t(k)-sum(
                    get(basic,bri,bci,bc,k)
                    for bc in groups[c]
                )
            ) > 1:
                raise ValueError('기본부문 합계 불일치: '+c+'/'+k)

        if supply <= 0:
            raise ValueError('총공급액 오류: '+c)

        out.append({
            'code':c,
            'name':str(total[ri[c]][1]).strip(),
            'domesticDemand':demand,
            'output':output,
            'imports':t('9329'),
            'importRate':100*t('9329')/supply,
            'valueAddedRate':rate('9690') if output>0 else None,
            'operatingSurplusRate':rate('9621') if output>0 else None,
            'intermediateRate':rate('9590') if output>0 else None,
            'importDependence':float(100*am[:,i].sum()) if output>0 else None,
            'productionCoefficient':float(pc[i]),
            'importCoefficient':float(mc[i]),
            'valueAddedCoefficient':float(vc[i]),
            'backward':float(pc[i]/pc.mean()),
            'forward':float(l[i,:].sum()/pc.mean()),
            'eligible':output>0,
            'basicCount':len(groups[c])
        })

    summary = ext_books['summary']

    def benchmark(sheet,col):
        for r in summary[sheet]:
            if len(r)>col and ''.join(str(r[1]).split()).rstrip('1)')=='전산업':
                return float(r[col])
        raise ValueError('연장표 전산업 기준 누락: '+sheet)

    refs = {
        'importRate':benchmark('10. 수입률 및 구성',14),
        'importDependence':benchmark('5. 수입의존도',11),
        'productionCoefficient':benchmark('11. 생산유발계수',11),
        'valueAddedCoefficient':benchmark('12. 부가가치유발계수',11),
        'importCoefficient':benchmark('13. 수입유발계수',11),
        'backward':1.0,
        'forward':1.0
    }

    if abs(
        100*sum(x['imports'] for x in out)
        /sum(get(total,ri,ci,c,'9390') for c in cs)
        -refs['importRate']
    ) > 0.01:
        raise ValueError('연장표 수입률 검증 실패')

    return out,refs


# ==================================================
# 신규 기능 1: 산업별 사업 진출 탐색
# ==================================================

def ext_market(level):

    rows,refs = ext_analysis_data(level)

    dx = float(np.median([
        r['domesticDemand'] for r in rows
    ]))

    ry = float(np.median([
        r['importRate'] for r in rows
    ]))

    for r in rows:

        high_d = r['domesticDemand'] > dx
        high_r = r['importRate'] > ry

        r['quadrant'] = (
            1 if high_d and high_r
            else 2 if high_r
            else 4 if high_d
            else 3
        )

    return emit({
        'level':level,
        'unit':'백만원',
        'rows':rows,
        'demandMedian':dx,
        'importRateMedian':ry,
        'benchmarks':refs
    })


# ==================================================
# 신규 기능 2: 산업별 투자 포트폴리오 분석
# ==================================================

def ext_portfolio(payload):

    p = json.loads(payload)

    rows,refs = ext_analysis_data(p['level'])

    by_code = {r['code']:r for r in rows}

    budget = float(p['budget'])
    items = p['items']

    if not np.isfinite(budget) or budget<=0 or not 1<=len(items)<=4:
        raise ValueError('양의 총자금과 1~4개 상품을 입력하세요.')

    selected = []
    seen = set()

    for item in items:

        code = str(item['code'])
        amount = float(item['amount'])

        if code in seen or code not in by_code or not by_code[code]['eligible']:
            raise ValueError('중복 또는 선택 불가능한 상품: '+code)

        if not np.isfinite(amount) or amount<=0:
            raise ValueError('배분액은 양수여야 합니다.')

        seen.add(code)

        selected.append(
            dict(
                by_code[code],
                amount=amount,
                weight=amount/budget
            )
        )

    if not np.isclose(
        sum(r['amount'] for r in selected),
        budget,
        rtol=0,
        atol=1e-7
    ):
        raise ValueError('배분액 합계가 총자금과 다릅니다.')

    keys = (
        'productionCoefficient',
        'importCoefficient',
        'valueAddedCoefficient',
        'valueAddedRate',
        'operatingSurplusRate',
        'intermediateRate',
        'importDependence',
        'backward',
        'forward'
    )

    averages = {
        k:sum(r['weight']*r[k] for r in selected)
        for k in keys
    }

    for r in selected:
        for k in ('production','import','valueAdded'):
            r[k+'Effect'] = r['amount']*r[k+'Coefficient']

    return emit({
        'level':p['level'],
        'unit':'백만원',
        'budget':budget,
        'rows':selected,
        'averages':averages,
        'benchmarks':refs,
        'production':budget*averages['productionCoefficient'],
        'imports':budget*averages['importCoefficient'],
        'valueAdded':budget*averages['valueAddedCoefficient']
    })


# ==================================================
# 신규 기능 3: 산업별 비용 충격 및 가격 파급효과
# Leontief Price Model
# ==================================================

def ext_price(payload):

    p = json.loads(payload)

    level = p['level']
    code = str(p['code'])
    shock_type = p['shockType']
    shock = float(p['shock']) / 100

    if level not in EXT_COUNTS:
        raise ValueError('지원하지 않는 산업분류입니다.')

    if level not in ext_books:
        raise ValueError('Excel 데이터를 먼저 인식하세요.')

    if not np.isfinite(shock) or shock < -1:
        raise ValueError('충격 변화율을 확인하세요.')

    b = ext_books[level]
    n = EXT_COUNTS[level]

    base = b['국산투입계수(Ad)']

    cs = [str(c) for c in base[4][2:2+n]]

    if len(set(cs)) != n:
        raise ValueError('상품코드 검증 실패')

    if code not in cs:
        raise ValueError('존재하지 않는 상품입니다.')

    def indexes(rows):
        return (
            {
                str(r[0]): i
                for i, r in enumerate(rows[6:], 6)
                if r[0] is not None
            },
            {
                str(c): i
                for i, c in enumerate(rows[4])
                if c is not None
            }
        )

    def matrix(sheet):
        rows = b[sheet]
        ri, ci = indexes(rows)

        mat = np.array([
            [rows[ri[r]][ci[c]] for c in cs]
            for r in cs
        ], dtype=float)

        if not np.isfinite(mat).all():
            raise ValueError('행렬 데이터 오류: ' + sheet)

        return mat

    # 국산·수입투입계수 및 생산유발계수
    ad = matrix('국산투입계수(Ad)')
    am = matrix('수입투입계수(Am)')
    l = matrix('생산유발계수')

    # 생산유발계수 검증
    residual = float(np.max(np.abs(
        (np.eye(n) - ad) @ l - np.eye(n)
    )))

    if residual > 1e-8:
        raise ValueError('생산유발계수 검증 실패')

    # 상품명 및 총산출액
    total = b['A표_총거래표(생산자)']
    tr, tc = indexes(total)

    names = [
        str(total[tr[c]][1]).strip()
        for c in cs
    ]

    outputs = np.array([
        total[tr[c]][tc['9310']]
        for c in cs
    ], dtype=float)

    i = cs.index(code)

    # 최초 비용 충격 벡터
    direct = np.zeros(n)

    # 1. 특정 수입품 가격 변화
    if shock_type == 'import':

        direct = am[i, :] * shock

    # 2. 특정 산업 임금 변화
    elif shock_type == 'wage':

        if outputs[i] <= 0:
            raise ValueError('총산출액이 없는 산업입니다.')

        a = b['총투입계수(A)']
        ar, ac = indexes(a)

        wage_rate = float(
            a[ar['9610']][ac[code]]
        )

        direct[i] = wage_rate * shock

    # 3. 특정 산업의 외생적 단위비용 변화
    elif shock_type == 'cost':

        if outputs[i] <= 0:
            raise ValueError('총산출액이 없는 산업입니다.')

        direct[i] = shock

    else:
        raise ValueError('지원하지 않는 충격 유형입니다.')

    # 레온티에프 가격모형
    price = l.T @ direct

    # 간접 가격 파급효과
    indirect = price - direct

    if not np.isfinite(price).all():
        raise ValueError('가격모형 계산 오류')

    if np.any(1 + price[outputs > 0] < 0):
        raise ValueError('음의 가격이 발생하는 충격입니다.')

    result = []

    for j, c in enumerate(cs):

        if outputs[j] <= 0:
            continue

        result.append({
            'code': c,
            'name': names[j],
            'direct': float(direct[j] * 100),
            'indirect': float(indirect[j] * 100),
            'total': float(price[j] * 100),
            'priceIndex': float(100 + price[j] * 100),
            'output': float(outputs[j])
        })

    # 가격 변화 절댓값 기준 정렬
    result.sort(
        key=lambda r: abs(r['total']),
        reverse=True
    )

    # 총산출액 가중평균 가격 변화율
    mask = outputs > 0

    average = float(
        np.average(
            price[mask],
            weights=outputs[mask]
        ) * 100
    )

    return emit({
        'level': level,
        'code': code,
        'name': names[i],
        'shockType': shock_type,
        'shock': shock * 100,
        'unit': '%',
        'average': average,
        'residual': residual,
        'rows': result
    })
