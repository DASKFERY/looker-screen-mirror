import csv, datetime, json, re, sys, unicodedata
from pathlib import Path
import pymupdf

def check(ok,code):
    if not ok: raise SystemExit(code)

def key(s):
    s=unicodedata.normalize('NFKC',s).replace('اإل','الإ').replace('األ','الأ').replace('اال','الا').replace('والسالمة','والسلامة').replace('المالي ة','المالية')
    s=re.sub('[أإآ]','ا',s.strip()).replace('ـ','')
    s=re.sub(r'^بلدية\s*(?:مدينة |محافظة )?', '', s)
    return aliases.get(s,s)

def parse(pdf,names):
    doc=pymupdf.open(pdf)
    check(len(doc)==1 and tuple(doc[0].rect)==(0,0,1440,810),'LAYOUT')
    words=doc[0].get_text('words')
    def line(x1,x2,y,tol=10,reverse=True):
        return ' '.join(w[4] for w in sorted(words,key=lambda w:w[0],reverse=reverse) if x1<w[0]<x2 and abs(w[1]-y)<tol)
    for left,right,y,word in [(1090,1190,142,'المتأخرة'),(995,1090,124,'قاربت'),
                              (890,990,134,'المفتوحة'),(780,880,131,'المعاد'),(690,780,131,'مصادر'),
                              (310,400,458,'المفتوحة'),(180,300,452,'قاربت'),(30,170,457,'المتأخرة')]:
        check(word in line(left,right,y,7).replace('ـ','').replace(' ',''),'PDF_HEADERS')
    date=datetime.date.fromisoformat(line(90,165,788,reverse=False).replace(' ','').replace('/','-')).isoformat()
    check(len(names)==32 and len(set(map(key,names)))==32,'SHEET')
    rows=[]
    near_sum=0
    def nums(xs,y):
        values=[line(x-16,x+16,y) for x in xs]
        check(all(re.fullmatch('[0-9]+',s) for s in values),'GRID')
        return list(map(int,values))
    xs=[1143,1044,938,830,725]
    for i in range(32):
        if i<25:
            label=line(1195,1370,173+22.22*i)
            late,near,opened,reopened,other=nums(xs,175+22.25*i)
            near_sum+=near
            row=dict(late=late,open=opened,reopened=reopened,other=other)
        else:
            y=[491,520,553,587,620,654,685][i-25]
            label=line(410,620,y)
            opened,near,late=nums([369,242,101],y+7)
            row=dict(late=late,open=opened)
        matches=[n for n in (names[:25] if i<25 else names[25:]) if key(n)==key(label)]
        if len(matches)!=1:
            check(False,'NAMES')
            continue
        rows.append(dict(name=matches[0].strip(),**row))
    total=nums(xs,737)
    check(near_sum==total[1],'NEAR_TOTAL')
    check(len(rows)==len({r['name'] for r in rows})==32,'NAMES')
    totals=dict(zip(['late','open','reopened','other'],[total[j] for j in (0,2,3,4)]))
    check(all(sum(r[k] for r in rows[:25])==v for k,v in totals.items()),'TOTALS')
    return dict(type='reports',date=date,rows=rows,totals=totals)

if __name__=='__main__':
    try:
        import os
        mapping=json.loads(os.environ['PORTAL_MAPPING'])
        aliases=mapping['aliases']
        data=parse(sys.argv[1],mapping['names'])
        check(data['date']==datetime.datetime.now(datetime.timezone(datetime.timedelta(hours=3))).date().isoformat(),'DATE')
        Path(sys.argv[2]).write_text(json.dumps(data),encoding='utf8')
    except BaseException:
        raise SystemExit('INVALID_REPORT') from None
