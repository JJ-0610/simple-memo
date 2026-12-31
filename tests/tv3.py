import os, sys
HERE=os.path.dirname(os.path.abspath(__file__))
APP=os.environ.get('VIEWER_APP', os.path.join(HERE,'..','app'))
FX=os.path.join(HERE,'fixtures')+'/'
OUT=os.environ.get('VIEWER_OUT', os.path.join(HERE,'out'))+'/'
os.makedirs(OUT,exist_ok=True)
import sys, json, pickle; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from mockgh import *
from playwright.sync_api import sync_playwright
PORT=8783; srv=serve(APP,PORT); B=f'http://127.0.0.1:{PORT}/'
repo=pickle.load(open(os.path.join(OUT,'repo2.pkl'),'rb')); state={}; errs=[]
def login(pg):
    pg.goto(B); pg.fill('#repoInput','me/novels'); pg.fill('#tokenInput','tok'); pg.click('#connectBtn')
    pg.wait_for_selector('#folderList [data-folder]'); 
    if pg.locator('[data-folder="소설"]').count(): pg.click('[data-folder="소설"]')
    pg.wait_for_selector('#folderList [data-open]')
def openb(pg,name):
    pg.click(f'#folderList [data-open="소설/{name}"]'); pg.wait_for_selector('#loading[hidden]',state='attached',timeout=30000); pg.wait_for_timeout(600)
def chrome(pg): pg.evaluate("document.querySelector('#reader').classList.remove('hide-chrome')")
def back(pg): chrome(pg); pg.click('#backBtn'); pg.wait_for_timeout(500)
CHECK='''()=>{const pg=document.querySelector('#page').getBoundingClientRect(),cs=getComputedStyle(document.querySelector('#text'));
 const top=pg.top+parseFloat(cs.paddingTop)-1,bot=pg.bottom-parseFloat(cs.paddingBottom)+1;let bad=0,n=0;
 const w=document.createTreeWalker(document.querySelector('#text'),NodeFilter.SHOW_TEXT);const rg=document.createRange();
 while(w.nextNode()){rg.selectNodeContents(w.currentNode);for(const r of rg.getClientRects()){if(r.right<=pg.left+1||r.left>=pg.right-1)continue;n++;if(r.top<top||r.bottom>bot)bad++;}}
 const imgs=[...document.querySelectorAll('#text img')].filter(im=>{const r=im.getBoundingClientRect();return r.left<pg.right&&r.right>pg.left}).map(im=>{const r=im.getBoundingClientRect();return [Math.round(r.top),Math.round(r.bottom),Math.round(r.height)]});
 return [n,bad,imgs]}'''
with sync_playwright() as p:
    b=p.chromium.launch()
    c=setup_ctx(b,repo,state,viewport={'width':390,'height':844},service_workers='block')
    pg=c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('console',lambda m: m.type=='error' and errs.append(m.text)); pg.on('dialog',lambda d:d.accept())
    login(pg); print('crumbs:', pg.inner_text('#crumbs'))
    # EPUB
    openb(pg,'book.epub')
    print('epub blocks', pg.evaluate('S.book.lines.length'), 'first', pg.evaluate('S.book.lines.slice(0,4).map(x=>typeof x==="string"?x.slice(0,15):JSON.stringify(x).slice(0,40))'))
    print('epub toc', pg.evaluate('S.book.toc.map(x=>x.title+"@"+x.i+"/L"+x.level)'))
    n0=pg.evaluate(CHECK); print('page0 lines/cut/imgs', n0)
    tot=[0,0]
    for k in range(12):
        a=pg.evaluate(CHECK); tot[0]+=a[0]; tot[1]+=a[1]; pg.evaluate('turn(1)')
    print('epub paged lines',tot)
    pg.screenshot(path=''+OUT+'e1.png')
    chrome(pg); pg.click('#findBtn'); pg.fill('#findQ','무지개다리'); pg.press('#findQ','Enter'); pg.wait_for_timeout(300); print('epub find', pg.inner_text('#findInfo'))
    pg.click('#findList [data-k="0"]'); pg.wait_for_timeout(300); print('mark', pg.evaluate("document.querySelector('mark.find')?.textContent"))
    back(pg)
    # PDF page mode
    openb(pg,'book.pdf')
    print('pdf view', pg.evaluate('S.book.view'), 'pages', pg.evaluate('units()'), 'canvas', pg.evaluate("[...document.querySelectorAll('#pdfView canvas')].map(c=>c.style.width+'x'+c.style.height)"))
    print('pdf toc', pg.evaluate('S.book.toc.map(x=>x.title+"@"+x.i)'))
    pg.evaluate('turn(1)'); pg.wait_for_timeout(500); print('after turn', pg.evaluate('S.pdfCur'), pg.inner_text('#pct'))
    pg.screenshot(path=''+OUT+'e2.png')
    chrome(pg); pg.click('#bmBtn'); pg.wait_for_timeout(200)
    chrome(pg); pg.click('#findBtn'); pg.fill('#findQ','무지개다리'); pg.press('#findQ','Enter'); pg.wait_for_timeout(2500); print('pdf find', pg.inner_text('#findInfo'), pg.locator('#findList .go').all_inner_texts())
    pg.click('#findList [data-k="0"]'); pg.wait_for_timeout(600); print('jumped page', pg.evaluate('S.pdfCur'))
    # switch to text
    chrome(pg); pg.click('#styleBtn'); pg.click('#pdfChips [data-pdf="text"]'); pg.wait_for_timeout(1500)
    print('text mode', pg.evaluate('S.book.view'), 'blocks', pg.evaluate('S.book.lines.length'), 'pos', pg.evaluate('getPos()'), 'page of pos', pg.evaluate('pageOfBlock(getPos().i)'))
    print('sample blocks', pg.evaluate('S.book.lines.slice(0,3).map(x=>x.slice(0,40))'))
    print('text toc', pg.evaluate('S.book.toc.map(x=>x.title+"@"+x.i)'))
    tot=[0,0]
    for k in range(6):
        a=pg.evaluate(CHECK); tot[0]+=a[0]; tot[1]+=a[1]; pg.evaluate('turn(1)')
    print('pdf text lines',tot)
    pg.screenshot(path=''+OUT+'e3.png')
    # bookmark made in page mode visible in panel; jump
    chrome(pg); pg.click('#panelBtn'); pg.click('[data-tab="bm"]'); print('bm list', pg.inner_text('#panelBody').replace('\n',' | '))
    pg.click('#panelBody .go'); pg.wait_for_timeout(300); print('after bm jump page', pg.evaluate('pageOfBlock(getPos().i)'))
    back(pg); pg.wait_for_timeout(300)
    print('rec', json.dumps(pg.evaluate('S.prog.files["소설/book.pdf"]'),ensure_ascii=False))
    openb(pg,'book.pdf'); print('reopen view', pg.evaluate('S.book.view'), 'page', pg.evaluate('pageOfBlock(getPos().i)'))
    # dark + pdf page invert
    pg.evaluate("changeSetting({bg:'#16191E',fg:'#B8BCB4'})"); chrome(pg); pg.click('#styleBtn'); pg.click('#pdfChips [data-pdf="page"]'); pg.wait_for_timeout(1200)
    print('page mode again', pg.evaluate('S.book.view'), pg.evaluate('S.pdfCur'), 'inv', pg.evaluate("document.querySelector('#pdfView').classList.contains('inv')"))
    pg.screenshot(path=''+OUT+'e4.png')
    # spread pdf on desktop
    c2=setup_ctx(b,repo,state,viewport={'width':1600,'height':900},service_workers='block')
    q=c2.new_page(); q.on('pageerror',lambda e:errs.append(str(e))); login(q)
    q.evaluate("changeSetting({spread:true,bg:'#FFFFFF',fg:'#1F1F1F'})"); openb(q,'book.pdf'); q.wait_for_timeout(800)
    print('desktop pdf canvases', q.evaluate("[...document.querySelectorAll('#pdfView canvas')].length"), q.evaluate('S.book.view'))
    q.screenshot(path=''+OUT+'e5.png')
    print('errors',errs); b.close()
srv.shutdown()
