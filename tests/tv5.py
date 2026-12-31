import os, sys
HERE=os.path.dirname(os.path.abspath(__file__))
APP=os.environ.get('VIEWER_APP', os.path.join(HERE,'..','app'))
FX=os.path.join(HERE,'fixtures')+'/'
OUT=os.environ.get('VIEWER_OUT', os.path.join(HERE,'out'))+'/'
os.makedirs(OUT,exist_ok=True)
import sys, json, pickle; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from mockgh import *
from playwright.sync_api import sync_playwright
PORT=int(sys.argv[1]) if len(sys.argv)>1 else 8785; srv=serve(APP,PORT); B=f'http://127.0.0.1:{PORT}/'
repo=Repo({'pics.epub':open(FX+'pics.epub','rb').read()}); state={}; errs=[]
def login(pg):
    pg.goto(B); pg.fill('#repoInput','me/novels'); pg.fill('#tokenInput','tok'); pg.click('#connectBtn'); pg.wait_for_selector('#folderList [data-open]')
def openb(pg):
    pg.click('#folderList [data-open="pics.epub"]'); pg.wait_for_selector('#loading[hidden]',state='attached',timeout=30000)
with sync_playwright() as p:
    b=p.chromium.launch()
    c=setup_ctx(b,repo,state,viewport={'width':390,'height':844},service_workers='block')
    pg=c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e)))
    login(pg); openb(pg); pg.wait_for_timeout(800)
    for k in range(25): pg.evaluate('turn(1)')
    pg.wait_for_timeout(1500); saved=pg.evaluate('getPos()'); pg.evaluate('recordPos()'); print('saved', saved, pg.evaluate('S.prog.files["pics.epub"]'))
    pg.evaluate("document.querySelector('#reader').classList.remove('hide-chrome')"); pg.click('#backBtn'); pg.wait_for_timeout(1500)
    # device 2 (다른 화면 크기)
    c2=setup_ctx(b,repo,state,viewport={'width':390,'height':844},service_workers='block')
    q=c2.new_page(); q.on('pageerror',lambda e:errs.append(str(e))); login(q); openb(q)
    q.wait_for_timeout(50); early=q.evaluate('getPos()'); q.wait_for_timeout(2000); late=q.evaluate('getPos()')
    print('dev2 right after open', early, 'after images load', late)
    print('errors',errs); b.close()
srv.shutdown()
