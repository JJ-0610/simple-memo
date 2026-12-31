import os, sys
HERE=os.path.dirname(os.path.abspath(__file__))
APP=os.environ.get('VIEWER_APP', os.path.join(HERE,'..','app'))
FX=os.path.join(HERE,'fixtures')+'/'
OUT=os.environ.get('VIEWER_OUT', os.path.join(HERE,'out'))+'/'
os.makedirs(OUT,exist_ok=True)
import sys, pickle, io; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from mockgh import *
from PIL import Image
from playwright.sync_api import sync_playwright
PORT=8797; srv=serve(APP,PORT); B=f'http://127.0.0.1:{PORT}/'
repo=pickle.load(open(os.path.join(OUT,'repo2.pkl'),'rb')); state={}; errs=[]
img=io.BytesIO(); Image.new('RGB',(200,120),(30,120,220)).save(img,'PNG')
with sync_playwright() as p:
    b=p.chromium.launch(); c=setup_ctx(b,repo,state,viewport={'width':1280,'height':900},service_workers='block')
    pg=c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto(B); pg.fill('#repoInput','me/novels'); pg.fill('#tokenInput','tok'); pg.click('#connectBtn'); pg.wait_for_selector('[data-folder="소설"]')
    pg.click('[data-folder="소설"]'); pg.wait_for_selector('#folderList [data-open]')
    pg.click('#folderList [data-open="소설/긴소설.txt"]'); pg.wait_for_selector('#loading[hidden]',state='attached'); pg.wait_for_timeout(300)
    for bg,fg in (('#F4EEDC','#3A3226'),('#16191E','#B8BCB4')):
        pg.evaluate(f"changeSetting({{bg:'{bg}',fg:'{fg}'}})"); pg.wait_for_timeout(200)
        pg.evaluate("document.querySelector('#reader').classList.remove('hide-chrome')"); pg.click('#styleBtn'); pg.wait_for_timeout(200)
        print(bg,'sheet bg', pg.evaluate("getComputedStyle(document.querySelector('#styleSheet')).backgroundColor"), 'text', pg.evaluate("getComputedStyle(document.querySelector('#styleSheet')).color"))
        pg.click('#styleScrim',position={'x':640,'y':20}); pg.wait_for_timeout(150)
    pg.evaluate("document.querySelector('#reader').classList.remove('hide-chrome')"); pg.click('#styleBtn')
    with pg.expect_file_chooser() as fc: pg.click('#iconChips [data-icon="custom"]')
    fc.value.set_files([{'name':'me.png','mimeType':'image/png','buffer':img.getvalue()}]); pg.wait_for_timeout(500)
    print('fav', pg.evaluate("document.querySelector('#fav').href.slice(0,22)"), 'pressed', pg.evaluate("document.querySelector('#iconChips [data-icon=custom]').getAttribute('aria-pressed')"))
    pg.reload(); pg.wait_for_timeout(1500); print('after reload fav', pg.evaluate("document.querySelector('#fav').href.slice(0,22)"))
    pg.evaluate("changeLocal({tabIcon:'book'}); changeSetting({bg:'#FFFFFF',fg:'#1F1F1F'})")
    print('errors',errs); b.close()
srv.shutdown()
