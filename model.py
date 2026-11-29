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

    return emit({
        "total": len(EXT_FILES),
        "loaded": len(ext_books),
        "ready": len(ext_books) == len(EXT_FILES),
        "files": result
    })
