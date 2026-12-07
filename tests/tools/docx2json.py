# Herramienta opcional (Python + lxml) para sumar una fixture desde un .docx: simula lo que devuelve el Apps Script.
# Uso: python3 tests/tools/docx2json.py archivo.docx "Nombre del documento.docx" tests/fixtures/drive/AAAA-MM.json
# (Lo más simple es usar el .json de "Reportar problema de formato", que ya viene en este formato.)
# Simula la respuesta del Apps Script (doGet) a partir del .docx: mismo recorrido que DocumentApp (párrafos, ítems de lista, tablas)
import sys, json, zipfile, re
from lxml import etree
W='{http://schemas.openxmlformats.org/wordprocessingml/2006/main}'
src, name, out = sys.argv[1], sys.argv[2], sys.argv[3]
z=zipfile.ZipFile(src); root=etree.fromstring(z.read('word/document.xml'))
body=root.find(W+'body')
def ptext(p):
    s=''
    for el in p.iter():
        if el.tag==W+'t': s+=el.text or ''
        elif el.tag==W+'tab': s+='\t'
        elif el.tag==W+'br': s+='\n'
    return s
def pbold(p):
    runs=[r for r in p.iter(W+'r') if ''.join(t.text or '' for t in r.iter(W+'t')).strip()]
    if not runs: return False
    def isb(r):
        rp=r.find(W+'rPr'); 
        if rp is None: return False
        b=rp.find(W+'b'); return b is not None and b.get(W+'val') not in ('0','false')
    return all(isb(r) for r in runs)
def islist(p):
    pp=p.find(W+'pPr'); return pp is not None and pp.find(W+'numPr') is not None
def heading(p):
    pp=p.find(W+'pPr'); st=pp.find(W+'pStyle') if pp is not None else None
    v=st.get(W+'val') if st is not None else ''
    m=re.match(r'Heading(\d)',v or '',re.I); return 'HEADING'+m.group(1) if m else 'NORMAL'
def level(p):
    il=p.find('.//'+W+'ilvl'); return int(il.get(W+'val')) if il is not None else 0
def kids(node):
    for el in node:
        if el.tag==W+'sdt':
            c=el.find(W+'sdtContent')
            if c is not None: yield from kids(c)
        else: yield el
blocks=[]
for el in kids(body):
    if el.tag==W+'p':
        t=ptext(el)
        if islist(el): blocks.append({'t':'li','text':t,'level':level(el)})
        elif t.strip(): blocks.append({'t':'p','text':t,'heading':heading(el),'bold':pbold(el)})
    elif el.tag==W+'tbl':
        rows=[]
        for tr in el.findall(W+'tr'):
            row=[]
            for tc in tr.findall(W+'tc'):
                txt='\n'.join(ptext(p) for p in tc.findall('.//'+W+'p')).strip('\n')
                tp=tc.find(W+'tcPr'); span=1; vm=False
                if tp is not None:
                    gs=tp.find(W+'gridSpan'); span=int(gs.get(W+'val')) if gs is not None else 1
                    v=tp.find(W+'vMerge'); vm= v is not None and v.get(W+'val')!='restart'
                row.append('' if vm else txt); row+= ['']*(span-1)
            rows.append(row)
        blocks.append({'t':'table','rows':rows})
doc={'id':'doc-nov-2026','name':name,'updated':'2026-11-26T12:00:00.000Z','url':'https://docs.google.com/document/d/doc-nov-2026/edit','blocks':blocks}
json.dump({'ok':True,'generatedAt':'2026-11-26T12:00:00.000Z','docs':[doc]},open(out,'w',encoding='utf-8'),ensure_ascii=False,indent=1)
print(len(blocks),'bloques', sum(1 for b in blocks if b['t']=='table'),'tablas')
