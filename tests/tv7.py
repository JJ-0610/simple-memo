import os, sys
HERE=os.path.dirname(os.path.abspath(__file__))
APP=os.environ.get('VIEWER_APP', os.path.join(HERE,'..','app'))
FX=os.path.join(HERE,'fixtures')+'/'
OUT=os.environ.get('VIEWER_OUT', os.path.join(HERE,'out'))+'/'
os.makedirs(OUT,exist_ok=True)
import sys, json, pickle; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from mockgh import *
from playwright.sync_api import sync_playwright
PORT=8788; srv=serve(APP,PORT); B=f'http://127.0.0.1:{PORT}/'
repo=pickle.load(open(os.path.join(OUT,'repo2.pkl'),'rb')); state={}; errs=[]
DRAG='''([sel,startY,endY])=>{const el=document.querySelector(sel);const mk=(t,y)=>new TouchEvent(t,{touches:t==='touchend'?[]:[new Touch({identifier:1,target:el,clientX:200,clientY:y})],changedTouches:[new Touch({identifier:1,target:el,clientX:200,clientY:y})],bubbles:true,cancelable:true});
 el.dispatchEvent(mk('touchstart',startY));for(let y=startY;y<=endY;y+=20)el.dispatchEvent(mk('touchmove',y));el.dispatchEvent(mk('touchend',endY));}'''
with sync_playwright() as p:
    b=p.chromium.launch()
    c=setup_ctx(b,repo,state,viewport={'width':390,'height':844},has_touch=True,is_mobile=True,service_workers='block')
    pg=c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto(B); pg.fill('#repoInput','me/novels'); pg.fill('#tokenInput','tok'); pg.click('#connectBtn'); pg.wait_for_selector('[data-folder="소설"]')
    pg.click('[data-folder="소설"]'); pg.wait_for_selector('#folderList [data-open]')
    pg.click('#folderList [data-open="소설/긴소설.txt"]'); pg.wait_for_selector('#loading[hidden]',state='attached'); pg.wait_for_timeout(300)
    pg.evaluate("document.querySelector('#reader').classList.remove('hide-chrome')")
    print('chrome bg', pg.evaluate("[getComputedStyle(document.querySelector('#rtop')).backgroundColor, getComputedStyle(document.querySelector('#rtop')).backdropFilter]"))
    pg.click('#styleBtn'); pg.wait_for_timeout(200)
    top=pg.evaluate("document.querySelector('#styleSheet').getBoundingClientRect().top")
    pg.evaluate(DRAG,['#styleSheet .grab',top+10,top+60]); pg.wait_for_timeout(200); print('small drag closed?', pg.is_hidden('#styleSheet'))
    pg.evaluate(DRAG,['#styleSheet .grab',top+10,top+200]); pg.wait_for_timeout(200); print('big drag closed?', pg.is_hidden('#styleSheet'))
    # 스크롤된 상태에서는 닫히지 않음
    pg.evaluate("document.querySelector('#reader').classList.remove('hide-chrome')"); pg.click('#styleBtn'); pg.wait_for_timeout(200)
    pg.evaluate("document.querySelector('#styleSheet').scrollTop=300"); pg.evaluate(DRAG,['#styleSheet .field:nth-child(8)',500,700]); pg.wait_for_timeout(200)
    print('scrolled mid drag closed?', pg.is_hidden('#styleSheet'))
    pg.evaluate("document.querySelector('#styleSheet').scrollTop=0")
    for k in range(2): pg.click('[data-k="weight"][data-d="100"]'); pg.wait_for_timeout(300)
    pg.wait_for_timeout(300); pg.click('#styleScrim',position={'x':195,'y':20})
    print('label', pg.inner_text('#einkToggle >> xpath=..').strip()[:30], '| weight', pg.evaluate("[S.set.weight, getComputedStyle(document.querySelector('#text')).fontWeight]"))
    for k in range(4): pg.evaluate('turn(1)')
    pg.wait_for_timeout(900); before=pg.evaluate('getPos()'); pg.evaluate('recordPos(); pushProg()'); pg.wait_for_timeout(600)
    pg.reload(); pg.wait_for_selector('#reader:not([hidden])',timeout=10000); pg.wait_for_selector('#loading[hidden]',state='attached'); pg.wait_for_timeout(500)
    print('after reload: reader shown', pg.is_visible('#reader'), 'pos', before, '->', pg.evaluate('getPos()'))
    pg.evaluate("document.querySelector('#reader').classList.remove('hide-chrome')"); pg.click('#backBtn'); pg.wait_for_timeout(400)
    pg.reload(); pg.wait_for_selector('#library:not([hidden])'); pg.wait_for_timeout(600); print('reload in library stays library', pg.is_hidden('#reader'))
    c2=setup_ctx(b,repo,state,viewport={'width':390,'height':844},service_workers='block')
    q=c2.new_page(); q.goto(B); q.fill('#repoInput','me/novels'); q.fill('#tokenInput','tok'); q.click('#connectBtn'); q.wait_for_selector('[data-folder="소설"]'); q.wait_for_timeout(800)
    print('dev2 weight', q.evaluate('S.set.weight'))
    print('errors',errs); b.close()
srv.shutdown()
