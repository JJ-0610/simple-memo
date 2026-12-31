import os, sys
HERE=os.path.dirname(os.path.abspath(__file__))
APP=os.environ.get('VIEWER_APP', os.path.join(HERE,'..','app'))
FX=os.path.join(HERE,'fixtures')+'/'
OUT=os.environ.get('VIEWER_OUT', os.path.join(HERE,'out'))+'/'
os.makedirs(OUT,exist_ok=True)
import sys, json, pickle; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from mockgh import *
from playwright.sync_api import sync_playwright
PORT=8795; srv=serve(APP,PORT); B=f'http://127.0.0.1:{PORT}/'
repo=pickle.load(open(os.path.join(OUT,'repo2.pkl'),'rb')); state={}; errs=[]
CUT='''()=>{const pg=document.querySelector('#page').getBoundingClientRect(),cs=getComputedStyle(document.querySelector('#text'));
 const top=pg.top+parseFloat(cs.paddingTop)-1,bot=pg.bottom-parseFloat(cs.paddingBottom)+1;let bad=0,n=0;
 const w=document.createTreeWalker(document.querySelector('#text'),NodeFilter.SHOW_TEXT);const rg=document.createRange();
 while(w.nextNode()){rg.selectNodeContents(w.currentNode);for(const r of rg.getClientRects()){if(r.right<=pg.left+1||r.left>=pg.right-1)continue;n++;if(r.top<top||r.bottom>bot)bad++;}}return [n,bad]}'''
with sync_playwright() as p:
    b=p.chromium.launch()
    c=setup_ctx(b,repo,state,viewport={'width':1600,'height':900},service_workers='block')
    pg=c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e))); pg.on('dialog',lambda d:d.accept())
    pg.goto(B); pg.fill('#repoInput','me/novels'); pg.fill('#tokenInput','tok'); pg.click('#connectBtn'); pg.wait_for_selector('[data-folder="소설"]')
    pg.click('[data-folder="소설"]'); pg.wait_for_selector('#folderList [data-open]')
    pg.click('#folderList [data-open="소설/긴소설.txt"]'); pg.wait_for_selector('#loading[hidden]',state='attached'); pg.wait_for_timeout(300)
    pg.evaluate("changeSetting({bg:'#22201C',fg:'#BFB39B',spread:false,mode:'page'})"); pg.wait_for_timeout(300)
    pg.evaluate("document.querySelector('#reader').classList.remove('hide-chrome')"); pg.click('#backBtn'); pg.wait_for_timeout(500)
    print('library themed', pg.evaluate("[getComputedStyle(document.querySelector('#library')).backgroundColor, getComputedStyle(document.querySelector('#library h1')).color, document.documentElement.className]"))
    pg.screenshot(path=''+OUT+'q1.png')
    pg.click('#folderList [data-open="소설/긴소설.txt"]'); pg.wait_for_selector('#loading[hidden]',state='attached'); pg.wait_for_timeout(300)
    for skin in ('chat','doc'):
        for w in ('normal','wide'):
            pg.evaluate(f"changeLocal({{skin:'{skin}',width:'{w}'}})"); pg.wait_for_timeout(400)
            tot=[0,0]
            for k in range(8):
                a=pg.evaluate(CUT); tot[0]+=a[0]; tot[1]+=a[1]; pg.evaluate('turn(1)')
            print(skin,w,'lines',tot,'page w',pg.evaluate("Math.round(document.querySelector('#page').getBoundingClientRect().width)"),'col',pg.evaluate('textEl.style.columnWidth'),'paper',pg.evaluate("document.querySelector('#paperA').hidden"),'hscroll',pg.evaluate('document.documentElement.scrollWidth>innerWidth'))
            pg.screenshot(path=f''+OUT+'q_{skin}_{w}.png')
    pg.evaluate("changeLocal({skin:'chat',width:'normal',tabIcon:'doc'})"); pg.fill('#tabTitle','') if False else None
    pg.evaluate("document.querySelector('#reader').classList.remove('hide-chrome')"); pg.click('#styleBtn'); pg.fill('#tabTitle','업무 메모'); pg.wait_for_timeout(100)
    print('title', pg.title(), 'fav', pg.evaluate("document.querySelector('#fav').href.slice(0,30)"))
    pg.click('#styleScrim',position={'x':800,'y':20})
    pg.click('#skinList [data-sk="1"]'); pg.wait_for_timeout(300); print('skin toc jump', pg.evaluate('getPos()'), pg.inner_text('#skinStatus'))
    pg.fill('#skinQ','무지개다리'); pg.press('#skinQ','Enter'); pg.wait_for_timeout(400); print('skin search', pg.inner_text('#findInfo'))
    pg.click('#findScrim',position={'x':800,'y':20})
    # reloadForBar 동작(아이폰 경로 직접 호출)
    pg.evaluate("document.querySelector('#reader').classList.remove('hide-chrome')"); pg.click('#styleBtn'); pg.wait_for_timeout(200)
    before=pg.evaluate('getPos()')
    with pg.expect_navigation(): pg.evaluate('reloadForBar()')
    pg.wait_for_selector('#loading[hidden]',state='attached',timeout=15000); pg.wait_for_timeout(800)
    print('after bar reload: pos', before, '->', pg.evaluate('getPos()'), 'style sheet reopened', pg.is_visible('#styleSheet'), 'skin kept', pg.evaluate('S.local.skin'), 'title', pg.title())
    pg.evaluate("changeLocal({skin:'basic',width:'normal',tabIcon:'book',tabTitle:'Simple Viewer'})")
    print('errors',errs); b.close()
srv.shutdown()
