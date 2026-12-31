import os, sys
HERE=os.path.dirname(os.path.abspath(__file__))
APP=os.environ.get('VIEWER_APP', os.path.join(HERE,'..','app'))
FX=os.path.join(HERE,'fixtures')+'/'
OUT=os.environ.get('VIEWER_OUT', os.path.join(HERE,'out'))+'/'
os.makedirs(OUT,exist_ok=True)
import sys, json, pickle; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from mockgh import *
from playwright.sync_api import sync_playwright
PORT=8790; srv=serve(APP,PORT); B=f'http://127.0.0.1:{PORT}/'
repo=pickle.load(open(os.path.join(OUT,'repo2.pkl'),'rb')); state={}; errs=[]
LEFT='''()=>{const pg=document.querySelector('#page').getBoundingClientRect();let mn=1e9,n=0;const w=document.createTreeWalker(document.querySelector('#text'),NodeFilter.SHOW_TEXT);const rg=document.createRange();
 while(w.nextNode()){rg.selectNodeContents(w.currentNode);for(const r of rg.getClientRects()){if(r.right<=pg.left+1||r.left>=pg.right-1)continue;n++;mn=Math.min(mn,r.left-pg.left)}}return [Math.round(mn*10)/10,n]}'''
with sync_playwright() as p:
    b=p.chromium.launch()
    for vw in (390,1600):
        c=setup_ctx(b,repo,state,viewport={'width':vw,'height':844 if vw<500 else 900},service_workers='block')
        pg=c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e)))
        pg.goto(B); pg.fill('#repoInput','me/novels'); pg.fill('#tokenInput','tok'); pg.click('#connectBtn'); pg.wait_for_selector('[data-folder="소설"]')
        pg.click('[data-folder="소설"]'); pg.wait_for_selector('#folderList [data-open]')
        pg.click('#folderList [data-open="소설/긴소설.txt"]'); pg.wait_for_selector('#loading[hidden]',state='attached'); pg.wait_for_timeout(300)
        pg.evaluate("changeSetting({spread:%s, mode:'page', axis:'x'})" % ('true' if vw>500 else 'false')); pg.wait_for_timeout(300)
        pg.evaluate('goTo(0,0)')
        lefts=set(); chunks=set(); last=None
        for k in range(120):
            l,n=pg.evaluate(LEFT); 
            if n: lefts.add(l)
            chunks.add(pg.evaluate('S.first')); pg.evaluate('turn(1)')
        print(vw,'distinct left offsets',sorted(lefts),'chunks',sorted(chunks),'pageCount',pg.evaluate('pageCount()'))
        print('  hscroll', pg.evaluate('document.documentElement.scrollWidth>innerWidth'), 'pos', pg.evaluate('getPos()'))
        pg.evaluate('turn(-1)'); print('  back ok', pg.evaluate('[S.first,curPage()]'))
        pg.evaluate("document.querySelector('#reader').classList.remove('hide-chrome')")
        print('  gear icons', pg.evaluate("[...document.querySelectorAll('#accountBtn path,#styleBtn path')].length"), 'statusFill', pg.evaluate("getComputedStyle(document.querySelector('#statusFill')).backgroundColor"), 'theme', pg.evaluate("document.querySelectorAll('meta[name=theme-color]').length"))
        pg.evaluate("changeSetting({bg:'#16191E',fg:'#B8BCB4'})"); pg.wait_for_timeout(200)
        print('  after theme', pg.evaluate("[document.querySelector('meta[name=theme-color]').content, getComputedStyle(document.querySelector('#statusFill')).backgroundColor, document.querySelectorAll('meta[name=theme-color]').length]"))
        pg.evaluate("changeSetting({bg:'#FFFFFF',fg:'#1F1F1F',spread:false})")
        if vw==390: pg.screenshot(path=''+OUT+'m1.png')
        c.close()
    print('errors',errs); b.close()
srv.shutdown()
