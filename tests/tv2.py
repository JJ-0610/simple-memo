import os, sys
HERE=os.path.dirname(os.path.abspath(__file__))
APP=os.environ.get('VIEWER_APP', os.path.join(HERE,'..','app'))
FX=os.path.join(HERE,'fixtures')+'/'
OUT=os.environ.get('VIEWER_OUT', os.path.join(HERE,'out'))+'/'
os.makedirs(OUT,exist_ok=True)
import sys, json, pickle; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from mockgh import *
from playwright.sync_api import sync_playwright
PORT=8782; srv=serve(APP,PORT); B=f'http://127.0.0.1:{PORT}/'
repo=pickle.load(open(os.path.join(OUT,'repo.pkl'),'rb')); state={}; errs=[]
def login(pg):
    pg.goto(B); pg.fill('#repoInput','me/novels'); pg.fill('#tokenInput','tok'); pg.click('#connectBtn')
    pg.wait_for_selector('[data-folder="소설"]'); pg.click('[data-folder="소설"]'); pg.wait_for_selector('#folderList [data-open]')
def openb(pg,name):
    pg.click(f'#folderList [data-open="소설/{name}"]'); pg.wait_for_selector('#loading[hidden]',state='attached',timeout=30000); pg.wait_for_timeout(400)
def chrome(pg): pg.evaluate("document.querySelector('#reader').classList.remove('hide-chrome')")
SELECT='''([i,a,j,b])=>{const pa=document.querySelector(`p[data-i="${i}"]`),pb=document.querySelector(`p[data-i="${j}"]`);
 const ta=pa.firstChild, tb=pb.firstChild; const r=document.createRange(); r.setStart(ta,a); r.setEnd(tb,b);
 const s=getSelection(); s.removeAllRanges(); s.addRange(r); return String(s)}'''
with sync_playwright() as p:
    b=p.chromium.launch()
    c=setup_ctx(b,repo,state,viewport={'width':390,'height':844},service_workers='block')
    pg=c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('dialog',lambda d:d.accept())
    login(pg); openb(pg,'긴소설.txt')
    print('toc:', pg.evaluate('S.book.toc.map(x=>x.title+"@"+x.i)'))
    # panel toc jump
    chrome(pg); pg.click('#panelBtn'); pg.wait_for_timeout(200); print('panel toc:', pg.locator('#panelBody .go').all_inner_texts())
    pg.click('#panelBody [data-toc="1"]'); pg.wait_for_timeout(300); print('pos after toc jump', pg.evaluate('getPos()'))
    # search
    chrome(pg); pg.click('#findBtn'); pg.fill('#findQ','무지개다리'); pg.press('#findQ','Enter'); pg.wait_for_timeout(300)
    print('find:', pg.inner_text('#findInfo'), pg.locator('#findList .go').all_inner_texts())
    pg.click('#findList [data-k="0"]'); pg.wait_for_timeout(300)
    print('after find pos', pg.evaluate('getPos()'), 'mark visible', pg.evaluate("!!document.querySelector('mark.find')"))
    # bookmark
    chrome(pg); pg.click('#bmBtn'); pg.wait_for_timeout(200); print('bm pressed', pg.get_attribute('#bmBtn','aria-pressed'))
    pg.evaluate('turn(1)'); pg.wait_for_timeout(100); print('bm after turn', pg.get_attribute('#bmBtn','aria-pressed'))
    pg.evaluate('turn(-1)'); pg.wait_for_timeout(100); print('bm back', pg.get_attribute('#bmBtn','aria-pressed'))
    # highlight
    pos=pg.evaluate('getPos()'); i=pos['i']+2
    sel=pg.evaluate(SELECT,[i,3,i+1,10]); print('selected:', sel[:40])
    pg.wait_for_selector('#selBar:not([hidden])',timeout=3000); pg.screenshot(path=''+OUT+'w3.png')
    pg.click('#selBar [data-c="g"]'); pg.wait_for_timeout(300)
    print('hl spans', pg.evaluate("[...document.querySelectorAll('.hl')].map(x=>x.className+':'+x.textContent.slice(0,15))"))
    # memo via clicking highlight
    pg.click('.hl'); pg.wait_for_selector('#noteSheet:not([hidden])'); pg.fill('#noteText','중요한 장면'); pg.click('#noteColors [data-c="p"]'); pg.click('#noteSave'); pg.wait_for_timeout(200)
    print('hl after memo', pg.evaluate("[...document.querySelectorAll('.hl')].map(x=>x.className)"))
    chrome(pg); pg.click('#panelBtn'); pg.click('[data-tab="bm"]'); print('bm list:', pg.inner_text('#panelBody')[:80].replace('\n',' | '))
    pg.click('[data-tab="hl"]'); print('hl list:', pg.inner_text('#panelBody')[:120].replace('\n',' | ')); pg.screenshot(path=''+OUT+'w4.png')
    pg.click('#panelScrim',position={'x':195,'y':30})
    # settings: axis y tap
    before=pg.evaluate('curPage()'); pg.evaluate("changeSetting({axis:'y'})"); pg.wait_for_timeout(300)
    b0=pg.evaluate('getPos()'); pg.mouse.click(195,800); pg.wait_for_timeout(200); b1=pg.evaluate('getPos()'); pg.mouse.click(195,60); pg.wait_for_timeout(200); b2=pg.evaluate('getPos()')
    print('axis y: ',b0['i'],'->',b1['i'],'->',b2['i'])
    pg.mouse.click(380,400); pg.wait_for_timeout(200); print('side tap now opens chrome:', not pg.evaluate("document.querySelector('#reader').classList.contains('hide-chrome')"))
    pg.evaluate("document.querySelector('#reader').classList.add('hide-chrome')")
    # dark time
    pg.evaluate("(()=>{const d=new Date();const f=x=>String(x).padStart(2,'0');const a=f(d.getHours())+':'+f(d.getMinutes());const e=new Date(d.getTime()+3600e3);changeSetting({dark:'time',darkFrom:a,darkTo:f(e.getHours())+':'+f(e.getMinutes())})})()")
    pg.wait_for_timeout(300); print('dark on bg', pg.evaluate("getComputedStyle(document.querySelector('#reader')).getPropertyValue('--rbg')"))
    pg.evaluate("changeSetting({dark:'off'})"); pg.wait_for_timeout(200); print('dark off bg', pg.evaluate("getComputedStyle(document.querySelector('#reader')).getPropertyValue('--rbg')"))
    chrome(pg); pg.click('#syncBtn'); pg.wait_for_timeout(800); print('toast', pg.inner_text('#toast'))
    # device 2 desktop spread
    c2=setup_ctx(b,repo,state,viewport={'width':1600,'height':900},service_workers='block')
    q=c2.new_page(); q.on('pageerror',lambda e:errs.append(str(e)))
    login(q); openb(q,'긴소설.txt')
    print('dev2 hl spans', q.evaluate("[...document.querySelectorAll('.hl')].map(x=>x.className)"), 'bm', q.get_attribute('#bmBtn','aria-pressed'), 'axis', q.evaluate('S.set.axis'))
    q.evaluate("changeSetting({spread:true,axis:'x'})"); q.wait_for_timeout(400)
    print('spread', q.evaluate('[PG.two, PG.W, pageCount()]'), 'hscroll', q.evaluate('document.documentElement.scrollWidth>innerWidth'))
    CHECK='''()=>{const pg=document.querySelector('#page').getBoundingClientRect(),cs=getComputedStyle(document.querySelector('#text'));
     const top=pg.top+parseFloat(cs.paddingTop)-1,bot=pg.bottom-parseFloat(cs.paddingBottom)+1;let bad=0,n=0;
     const w=document.createTreeWalker(document.querySelector('#text'),NodeFilter.SHOW_TEXT);const rg=document.createRange();
     while(w.nextNode()){rg.selectNodeContents(w.currentNode);for(const r of rg.getClientRects()){if(r.right<=pg.left+1||r.left>=pg.right-1)continue;n++;if(r.top<top||r.bottom>bot)bad++;}}return [n,bad]}'''
    tot=[0,0]
    for k in range(15):
        a,bb=q.evaluate(CHECK); tot[0]+=a; tot[1]+=bb; q.evaluate('turn(1)')
    print('spread lines',tot)
    q.screenshot(path=''+OUT+'w5.png')
    print('errors',errs); b.close()
srv.shutdown(); pickle.dump(repo,open(os.path.join(OUT,'repo2.pkl'),'wb'))
