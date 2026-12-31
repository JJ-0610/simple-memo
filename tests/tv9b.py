import os, sys
HERE=os.path.dirname(os.path.abspath(__file__))
APP=os.environ.get('VIEWER_APP', os.path.join(HERE,'..','app'))
FX=os.path.join(HERE,'fixtures')+'/'
OUT=os.environ.get('VIEWER_OUT', os.path.join(HERE,'out'))+'/'
os.makedirs(OUT,exist_ok=True)
import sys, json, pickle; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from mockgh import *
from playwright.sync_api import sync_playwright
PORT=8792; srv=serve(APP,PORT); B=f'http://127.0.0.1:{PORT}/'
repo=pickle.load(open(os.path.join(OUT,'repo2.pkl'),'rb')); state={}; errs=[]
GAP='''()=>{const pg=document.querySelector('#page').getBoundingClientRect(),cs=getComputedStyle(document.querySelector('#text'));const bot=pg.bottom-parseFloat(cs.paddingBottom);
 let mx=-1e9,n=0,bad=0;const w=document.createTreeWalker(document.querySelector('#text'),NodeFilter.SHOW_TEXT);const rg=document.createRange();
 while(w.nextNode()){rg.selectNodeContents(w.currentNode);for(const r of rg.getClientRects()){if(r.right<=pg.left+1||r.left>=pg.right-1)continue;n++;mx=Math.max(mx,r.bottom);if(r.top<pg.top||r.bottom>bot+1)bad++}}return [Math.round(bot-mx),n,bad]}'''
def login(pg):
    pg.goto(B); pg.fill('#repoInput','me/novels'); pg.fill('#tokenInput','tok'); pg.click('#connectBtn'); pg.wait_for_selector('[data-folder="소설"]')
    pg.click('[data-folder="소설"]'); pg.wait_for_selector('#folderList [data-open]')
def openb(pg,name):
    pg.click(f'#folderList [data-open="소설/{name}"]'); pg.wait_for_selector('#loading[hidden]',state='attached',timeout=30000); pg.wait_for_timeout(500)
def chrome(pg): pg.evaluate("document.querySelector('#reader').classList.remove('hide-chrome')")
with sync_playwright() as p:
    b=p.chromium.launch()
    c=setup_ctx(b,repo,state,viewport={'width':390,'height':844},service_workers='block')
    pg=c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('dialog',lambda d:d.accept())
    login(pg); openb(pg,'긴소설.txt')
    pg.evaluate("changeSetting({axis:'x',mode:'page',spread:false,vmargin:0})"); pg.wait_for_timeout(300); pg.evaluate('goTo(0,0)')
    gaps=[]; bad=0
    prev=None
    for k in range(130):
        cur=pg.evaluate('[S.fStart,curPage()]')
        if cur==prev: break
        prev=cur; g,n,bb=pg.evaluate(GAP); gaps.append(g); bad+=bb; pg.evaluate('turn(1)')
    print('pages', len(gaps), 'gaps except last', max(gaps[:-1]), 'last', gaps[-1])
    lh=19*1.8
    print('bottom gaps max',max(gaps),'(line height',lh,') big gaps',[g for g in gaps if g>lh*2],'cut',bad,'DOM blocks',pg.evaluate('[S.fStart,S.fEnd]'))
    b.close()
srv.shutdown()
