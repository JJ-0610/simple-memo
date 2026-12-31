"""v13: 새 형식(DOCX·ODT·FB2·RTF·MD·HTML·CBZ·이미지), 만화 보기(한 쪽·양면·웹툰), TXT 웹소설 정리,
설정 2열·RGB·테마5·글꼴3, 페이지 터너 키, 버전 표시"""
import os, sys, io, zipfile, struct, zlib, base64
HERE=os.path.dirname(os.path.abspath(__file__))
APP=os.environ.get('VIEWER_APP', os.path.join(HERE,'..','app'))
OUT=os.environ.get('VIEWER_OUT', os.path.join(HERE,'out'))+'/'
os.makedirs(OUT,exist_ok=True)
sys.path.insert(0,HERE)
from mockgh import *
from playwright.sync_api import sync_playwright

def png(w,h,rgb):
    raw=b''.join(b'\x00'+bytes(rgb)*w for _ in range(h))
    ch=lambda t,d: struct.pack('>I',len(d))+t+d+struct.pack('>I',zlib.crc32(t+d)&0xffffffff)
    return b'\x89PNG\r\n\x1a\n'+ch(b'IHDR',struct.pack('>IIBBBBB',w,h,8,2,0,0,0))+ch(b'IDAT',zlib.compress(raw))+ch(b'IEND',b'')
def z(files):
    b=io.BytesIO()
    with zipfile.ZipFile(b,'w') as f:
        for n,d in files.items(): f.writestr(n,d)
    return b.getvalue()
W='xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main"'
docx=z({'[Content_Types].xml':'<Types/>',
 'word/document.xml':f'<w:document {W}><w:body>'
   '<w:p><w:pPr><w:pStyle w:val="1"/></w:pPr><w:r><w:t>제1장 시작</w:t></w:r></w:p>'
   '<w:p><w:pPr><w:tabs><w:tab w:val="left" w:pos="720"/></w:tabs></w:pPr><w:r><w:t>첫 문단입니다.</w:t></w:r><w:r><w:tab/><w:t>탭 뒤</w:t></w:r></w:p>'
   '<w:p><w:r><w:drawing><a:blip r:embed="rId9"/></w:drawing></w:r></w:p>'
   '<w:tbl><w:tr><w:tc><w:p><w:r><w:t>표 안 글자</w:t></w:r></w:p></w:tc></w:tr></w:tbl>'
   '<w:p><w:pPr><w:pStyle w:val="2"/></w:pPr><w:r><w:t>제2장 끝</w:t></w:r></w:p>'
   '</w:body></w:document>',
 'word/styles.xml':f'<w:styles {W}><w:style w:styleId="1"><w:name w:val="heading 1"/></w:style><w:style w:styleId="2"><w:name w:val="heading 2"/></w:style></w:styles>',
 'word/_rels/document.xml.rels':'<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId9" Target="media/image1.png"/></Relationships>',
 'word/media/image1.png':png(40,20,(200,0,0))})
odt=z({'mimetype':'application/vnd.oasis.opendocument.text','content.xml':
 '<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:xlink="http://www.w3.org/1999/xlink">'
 '<office:body><office:text><text:h text:outline-level="1">오디티 제목</text:h><text:p>가<text:s text:c="3"/>나<text:tab/>다</text:p>'
 '<text:list><text:list-item><text:p>목록 항목</text:p></text:list-item></text:list>'
 '<text:p><draw:frame><draw:image xlink:href="Pictures/a.png"/></draw:frame></text:p></office:text></office:body></office:document-content>',
 'Pictures/a.png':png(10,10,(0,0,200))})
fb2=('<?xml version="1.0" encoding="windows-1251"?><FictionBook xmlns="http://www.gribuser.ru/xml/fictionbook/2.0" xmlns:l="http://www.w3.org/1999/xlink">'
 '<body><title><p>Книга</p></title><section><title><p>Глава 1</p></title><p>Привет мир</p><empty-line/><image l:href="#p1"/></section></body>'
 '<binary id="p1" content-type="image/png">'+base64.b64encode(png(8,8,(0,200,0))).decode()+'</binary></FictionBook>').encode('cp1251')
rtf=(b'{\\rtf1\\ansi\\ansicpg949{\\fonttbl{\\f0 Batang;}}{\\*\\generator X;}\\f0 '+''.join("\\'%02x"%c for c in '안녕하세요'.encode('cp949')).encode()+
     b'\\par second line \\u54620?\\u44544? end\\par}')
md='# 마크다운 제목\n\n**굵은** 글자와 [링크](http://x)\n\n- 항목 하나\n\n## 둘째\n본문'.encode()
html='<html><head><meta charset="euc-kr"><title>t</title></head><body><h1>에이치티엠엘</h1><p>문단<br>둘째 줄</p><script>bad()</script></body></html>'.encode('cp949')
cbz=z({'001.png':png(300,450,(250,0,0)),'003.png':png(300,450,(0,0,250)),'002.png':png(300,450,(0,250,0)),'__MACOSX/._001.png':b'x','notes.txt':b'x'})
txt='\n'.join(['제1화 대화'] + sum([[f'  서술 문장 {i} 입니다.', '', '', f'"대사 {i} 입니다."', ''] for i in range(300)], [])).encode()
repo=Repo({'README.md':b'x','문서/a.docx':docx,'문서/b.odt':odt,'문서/c.fb2':fb2,'문서/d.rtf':rtf,'문서/e.md':md,'문서/f.html':html,
           '문서/g.cbz':cbz,'문서/h.png':png(500,300,(9,9,9)),'문서/i.txt':txt,'문서/x.hwp':b'x'})
state={}; errs=[]
PORT=8797; srv=serve(APP,PORT); B=f'http://127.0.0.1:{PORT}/'
def ok(name,cond,extra=''): print(('PASS ' if cond else 'FAIL ')+name, extra)
def open_book(pg,id):
    pg.evaluate("closeSheets()"); pg.evaluate(f"openBook({id!r}, {id.split('/')[-1]!r})")
    pg.wait_for_function("S.book && !S.book.loading", timeout=15000); pg.wait_for_timeout(300)
with sync_playwright() as p:
    b=p.chromium.launch()
    c=setup_ctx(b,repo,state,viewport={'width':1600,'height':900},service_workers='block')
    pg=c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('dialog',lambda d:d.accept())
    pg.goto(B); pg.fill('#repoInput','me/novels'); pg.fill('#tokenInput','tok'); pg.click('#connectBtn'); pg.wait_for_selector('[data-folder="문서"]')
    pg.click('[data-folder="문서"]'); pg.wait_for_selector('#folderList [data-open]')
    names=pg.locator('#folderList .name').all_inner_texts()
    ok('listing new formats (hwp hidden)', len(names)==9 and 'x.hwp' not in names, names)
    ok('title/name', pg.title()=='Simple Viewer' and 'Simple Viewer' in pg.inner_text('[data-ver]'), pg.title())
    open_book(pg,'문서/a.docx')
    L=pg.evaluate("S.book.lines.map(x=>typeof x==='string'?x:(x.img?'[img]':'H'+x.h+':'+x.text))")
    ok('docx', L[0]=='H1:제1장 시작' and '첫 문단입니다.\t탭 뒤' in L and '[img]' in L and '표 안 글자' in L and 'H2:제2장 끝' in L, L)
    ok('docx toc', pg.evaluate("S.book.toc.map(x=>x.title).join('|')")=='제1장 시작|제2장 끝')
    open_book(pg,'문서/b.odt'); L=pg.evaluate("S.book.lines.map(x=>typeof x==='string'?x:(x.img?'[img]':'H'+x.h+':'+x.text))")
    ok('odt', L[0]=='H1:오디티 제목' and '가   나\t다' in L and '목록 항목' in L and '[img]' in L, L)
    open_book(pg,'문서/c.fb2'); L=pg.evaluate("S.book.lines.map(x=>typeof x==='string'?x:(x.img?'[img]':'H'+x.h+':'+x.text))")
    ok('fb2 (cp1251)', 'H1:Книга' in L and 'H1:Глава 1' in L and 'Привет мир' in L and '[img]' in L, L)
    open_book(pg,'문서/d.rtf'); L=pg.evaluate("S.book.lines")
    ok('rtf (cp949 + \\u)', L[0].strip()=='안녕하세요' and '한글' in L[1] and 'Batang' not in ''.join(L) and 'X;' not in ''.join(L), L)
    open_book(pg,'문서/e.md'); L=pg.evaluate("S.book.lines.map(x=>typeof x==='string'?x:'H'+x.h+':'+x.text)")
    ok('md', L[0]=='H1:마크다운 제목' and '굵은 글자와 링크' in L and '• 항목 하나' in L and 'H2:둘째' in L, L)
    open_book(pg,'문서/f.html'); L=pg.evaluate("S.book.lines.map(x=>typeof x==='string'?x:'H'+x.h+':'+x.text)")
    ok('html (euc-kr meta)', L==['H1:에이치티엠엘','문단','둘째 줄'], L)
    # 만화
    pg.evaluate("changeSetting({comic:'single'})"); open_book(pg,'문서/g.cbz')
    ok('cbz pages sorted, junk skipped', pg.evaluate("S.book.pages.map(p=>p.name).join(',')")=='001.png,002.png,003.png')
    ok('single shows 1', pg.evaluate("document.querySelectorAll('#pdfView img.cpg').length")==1)
    pg.keyboard.press('AudioVolumeDown'); pg.wait_for_timeout(300); ok('volume key next', pg.evaluate('S.pdfCur')==1)
    pg.keyboard.press('PageUp'); pg.wait_for_timeout(300); ok('PageUp prev', pg.evaluate('S.pdfCur')==0)
    pg.evaluate("changeSetting({comic:'spread'})"); pg.wait_for_timeout(500)
    ok('spread cover alone', pg.evaluate("document.querySelectorAll('#pdfView img.cpg').length")==1)
    pg.evaluate('turn(1)'); pg.wait_for_timeout(400)
    ok('spread pages 1,2', pg.evaluate("[...document.querySelectorAll('#pdfView img.cpg')].map(i=>+i.dataset.pg).join(',')")=='1,2')
    pg.evaluate("changeSetting({comic:'spreadR'})"); pg.wait_for_timeout(500)
    ok('spreadR order 2,1', pg.evaluate("[...document.querySelectorAll('#pdfView img.cpg')].map(i=>+i.dataset.pg).join(',')")=='2,1')
    pg.evaluate("changeSetting({comic:'webtoon'})"); pg.wait_for_timeout(800)
    ok('webtoon all pages', pg.evaluate("document.querySelectorAll('#pdfView.webtoon img.cpg').length")==3)
    pg.evaluate("goTo(2,0.5)"); pg.wait_for_timeout(500)
    pos=pg.evaluate('getPos()'); ok('webtoon goTo/getPos', pos['i']==2, pos)
    pg.evaluate("S.book.moved=true; recordPos()"); rec=pg.evaluate("S.prog.files['문서/g.cbz']"); ok('webtoon record', rec['i']==2, rec)
    pg.reload(); pg.wait_for_function("S.book && !S.book.loading", timeout=15000); pg.wait_for_timeout(800)
    ok('webtoon restore after reload', pg.evaluate('getPos().i')==2, pg.evaluate('getPos()'))
    pg.evaluate("changeSetting({comic:'single'})"); open_book(pg,'문서/h.png')
    ok('single image', pg.evaluate("S.book.pages.length")==1 and pg.evaluate("document.querySelectorAll('#pdfView img.cpg').length")==1)
    # TXT 웹소설 정리
    pg.evaluate("changeSetting({tidy:false,dlg:false})"); open_book(pg,'문서/i.txt')
    n0=pg.evaluate("S.book.lines.length"); before=pg.evaluate('getPos()')
    pg.evaluate("changeSetting({tidy:true,dlg:true})"); pg.wait_for_timeout(500)
    ok('tidy keeps block count', pg.evaluate("S.book.lines.length")==n0)
    ok('tidy hides blanks', pg.evaluate("[...document.querySelectorAll('#text p.blank')].every(p=>getComputedStyle(p).display==='none')"))
    ok('dlg marked', pg.evaluate("document.querySelectorAll('#text p.dlg').length")>0 and pg.evaluate("getComputedStyle(document.querySelector('#text p.dlg')).textIndent")=='0px')
    for k in range(5): pg.evaluate('turn(1)')
    ok('paging works with tidy', pg.evaluate('getPos().i')>0, pg.evaluate('getPos()'))
    pg.evaluate("changeSetting({tidy:false,dlg:false})")
    # 설정 화면
    pg.evaluate("document.querySelector('#reader').classList.remove('hide-chrome')"); pg.click('#styleBtn'); pg.wait_for_timeout(300)
    r=pg.evaluate("[...['#o-size','#o-weight','#o-lh','#o-lsp','#o-margin','#o-vmargin']].map(s=>{const b=document.querySelector(s).getBoundingClientRect();return [Math.round(b.left),Math.round(b.top)]})")
    ok('pairs side by side', r[0][1]==r[1][1] and r[1][0]>r[0][0] and r[2][1]==r[3][1] and r[4][1]==r[5][1], r)
    ok('4 themes, 3 fonts + add', pg.evaluate("document.querySelectorAll('#themeSw button').length")==4 and pg.evaluate("document.querySelectorAll('#fontChips button').length")>=4,
       pg.inner_text('#themeSw').replace('\n','|'))
    ok('sync scope at top', pg.evaluate("document.querySelector('#styleSheet .field')?.contains(document.querySelector('#syncChips'))"))
    pg.click('[data-k="lsp"][data-d="0.5"]'); pg.wait_for_timeout(300)
    ok('letter spacing number', pg.evaluate("S.set.lsp")==0.5 and pg.inner_text('#o-lsp')=='0.5' and pg.evaluate("getComputedStyle(document.querySelector('#text')).letterSpacing")=='0.5px', pg.evaluate("[S.set.lsp,getComputedStyle(document.querySelector('#text')).letterSpacing]"))
    pg.click('[data-k="lsp"][data-d="-0.5"]'); pg.wait_for_timeout(200)
    pg.evaluate("changeSetting({weight:400})")
    for _ in range(3): pg.click('[data-k="weight"][data-d="100"]'); pg.wait_for_timeout(150)
    ok('weight number 700', pg.inner_text('#o-weight')=='700' and pg.evaluate("S.set.weight")==700, pg.inner_text('#o-weight'))
    pg.click('#einkToggle'); pg.wait_for_timeout(300)
    ok('eink toggle', pg.evaluate("S.set.eink")==True)
    pg.click('#einkToggle'); pg.wait_for_timeout(200)
    ok('rest default off', pg.evaluate("S.set.rest")==False)
    ok('rest slots 00/20/40', pg.evaluate("[restSlot(new Date(2026,0,1,10,19,59)),restSlot(new Date(2026,0,1,10,20,0)),restSlot(new Date(2026,0,1,11,0,0))]")==[30,31,33])
    r=pg.evaluate("['#syncChips','#darkChips','#themeSw','#modeChips'].map(s=>[...document.querySelector(s).children].map(b=>Math.round(b.getBoundingClientRect().height)+'x'+Math.round(b.getBoundingClientRect().width)))")
    ok('equal option buttons', all(len(set(x))==1 for x in r) and all(x[0].startswith('48x') for x in r), r)
    ok('title 12pt / desc 10pt', pg.evaluate("[getComputedStyle(document.querySelector('#styleSheet .field > .lbl')).fontSize,getComputedStyle(document.querySelector('#styleSheet .desc')).fontSize]")==['16px','13.3333px'])
    pg.evaluate("restShow()"); ok('rest overlay', pg.evaluate("!document.querySelector('#rest').hidden"))
    pg.mouse.click(5, 5); pg.wait_for_timeout(100); ok('rest closes on corner click', pg.evaluate("document.querySelector('#rest').hidden"))
    pg.evaluate("restShow()"); pg.keyboard.press('a'); pg.wait_for_timeout(100); ok('rest closes on any key', pg.evaluate("document.querySelector('#rest').hidden"))
    pg.wait_for_timeout(500)
    ex=pg.evaluate("(()=>{openExport([S.book.id]); const r={md:expBuild('md').text,csv:expBuild('csv').text,k:expBuild('kindle').text}; closeSheets(); return r})()")
    r=pg.evaluate("(()=>{let n=0;const o=closeBook;closeBook=()=>{n++};S.set.idleOn=true;S.set.idleMin=3;idleLast=Date.now()-120000;idleCheck();const a=n;idleLast=Date.now()-181000;idleCheck();closeBook=o;S.set.idleOn=false;return [a,n]})()")
    ok('auto library after idle minutes', r==[0,1], r)
    ok('export formats', ex['csv'].lstrip('﻿').startswith('"Highlight","Title"') and '==========' in ex['k'] and ex['md'].startswith('# '), ex['md'][:80])
    pg.evaluate("restHide()")
    pg.click('#customColors summary')
    for k,v in (('0','10'),('1','20'),('2','30')): pg.fill(f'.rgb[data-for="bg"] input[data-c="{k}"]',v); pg.dispatch_event(f'.rgb[data-for="bg"] input[data-c="{k}"]','change')
    pg.wait_for_timeout(300); ok('RGB bg', pg.evaluate("S.set.bg")=='#0A141E', pg.evaluate("S.set.bg"))
    pg.click('#themeSw button:nth-child(3)'); pg.wait_for_timeout(300); ok('sepia theme', pg.evaluate("S.set.bg")=='#F4ECD8')
    pg.click('#themeSw button:nth-child(1)'); pg.wait_for_timeout(200)
    ok('spread toggle visible on big screen', pg.is_visible('#spreadField'))
    pg.screenshot(path=OUT+'v13_settings.png')
    pg.set_viewport_size({'width':390,'height':844}); pg.evaluate('applySettings()'); pg.wait_for_timeout(200)
    ok('spread toggle hidden on phone', pg.is_hidden('#spreadField'))
    pg.screenshot(path=OUT+'v13_settings_phone.png', full_page=False)
    print('errors',errs); b.close()
srv.shutdown()
