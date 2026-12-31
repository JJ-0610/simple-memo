import os, sys
HERE=os.path.dirname(os.path.abspath(__file__))
APP=os.environ.get('VIEWER_APP', os.path.join(HERE,'..','app'))
FX=os.path.join(HERE,'fixtures')+'/'
OUT=os.environ.get('VIEWER_OUT', os.path.join(HERE,'out'))+'/'
os.makedirs(OUT,exist_ok=True)
import sys, json, pickle; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from mockgh import *
from playwright.sync_api import sync_playwright
PORT=8784; srv=serve(APP,PORT); B=f'http://127.0.0.1:{PORT}/'
repo=pickle.load(open(os.path.join(OUT,'repo2.pkl'),'rb')); state={}; errs=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    # 공유하기(서비스워커)
    c=setup_ctx(b,repo,state,viewport={'width':390,'height':844})
    pg=c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto(B); pg.fill('#repoInput','me/novels'); pg.fill('#tokenInput','tok'); pg.click('#connectBtn'); pg.wait_for_selector('#folderList [data-folder]')
    pg.evaluate("navigator.serviceWorker.ready"); pg.reload(); pg.wait_for_selector('#folderList [data-folder]')
    print('sw controlled', pg.evaluate('!!navigator.serviceWorker.controller'))
    pg.evaluate('''()=>{const f=document.createElement('form');f.method='POST';f.action='share-target';f.enctype='multipart/form-data';
      const i=document.createElement('input');i.type='file';i.name='files';i.id='shareIn';f.appendChild(i);document.body.appendChild(f);}''')
    pg.set_input_files('#shareIn',[{'name':'공유받은책.txt','mimeType':'text/plain','buffer':'공유 테스트'.encode()}])
    with pg.expect_navigation(): pg.evaluate("document.querySelector('#shareIn').form.submit()")
    pg.wait_for_selector('#upSheet:not([hidden])',timeout=5000)
    print('url', pg.url, 'up list', pg.inner_text('#upList').replace('\n',' | '))
    pg.click('#upGo'); pg.wait_for_timeout(1500); print('repo has shared', [k for k in repo.cur() if '공유' in k])
    # #upload 주소
    pg.goto(B+'#upload'); pg.wait_for_selector('#upSheet:not([hidden])',timeout=5000); print('#upload opens sheet; url now', pg.url)
    c.close()
    # 위아래 탭 + PDF 2쪽
    c2=setup_ctx(b,repo,state,viewport={'width':1600,'height':900},service_workers='block')
    q=c2.new_page(); q.on('pageerror',lambda e:errs.append(str(e)))
    q.goto(B); q.fill('#repoInput','me/novels'); q.fill('#tokenInput','tok'); q.click('#connectBtn'); q.wait_for_selector('#folderList [data-folder]')
    q.click('[data-folder="소설"]'); q.wait_for_selector('#folderList [data-open]')
    q.click('#folderList [data-open="소설/긴소설.txt"]'); q.wait_for_selector('#loading[hidden]',state='attached'); q.wait_for_timeout(400)
    q.evaluate("changeSetting({axis:'y',spread:false})"); q.wait_for_timeout(300)
    a=q.evaluate('getPos().i'); q.mouse.click(800,850); q.wait_for_timeout(200); b1=q.evaluate('getPos().i'); q.mouse.click(800,40); q.wait_for_timeout(200); b2=q.evaluate('getPos().i')
    q.mouse.click(1550,450); q.wait_for_timeout(200); chromeShown = not q.evaluate("document.querySelector('#reader').classList.contains('hide-chrome')")
    print('axis y tap:', a,'->',b1,'->',b2, '| right side opens chrome:', chromeShown)
    q.evaluate("document.querySelector('#reader').classList.remove('hide-chrome')"); q.click('#backBtn'); q.wait_for_timeout(400)
    q.click('#folderList [data-open="소설/book.pdf"]'); q.wait_for_selector('#loading[hidden]',state='attached'); q.wait_for_timeout(800)
    if q.evaluate('S.book.view')!='pdfpage':
        q.evaluate("document.querySelector('#reader').classList.remove('hide-chrome')"); q.click('#styleBtn'); q.click('#pdfChips [data-pdf="page"]'); q.wait_for_timeout(800)
    q.evaluate("changeSetting({spread:true,axis:'x'})"); q.wait_for_timeout(1200)
    print('pdf spread canvases', q.evaluate("[...document.querySelectorAll('#pdfView canvas')].length"), 'cur', q.evaluate('S.pdfCur'))
    q.evaluate('turn(1)'); q.wait_for_timeout(800); print('after turn cur', q.evaluate('S.pdfCur'))
    q.screenshot(path=''+OUT+'e6.png')
    print('hscroll', q.evaluate('document.documentElement.scrollWidth>innerWidth'))
    print('errors',errs); b.close()
srv.shutdown()
