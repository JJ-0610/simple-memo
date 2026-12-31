import os, sys
HERE=os.path.dirname(os.path.abspath(__file__))
APP=os.environ.get('VIEWER_APP', os.path.join(HERE,'..','app'))
FX=os.path.join(HERE,'fixtures')+'/'
OUT=os.environ.get('VIEWER_OUT', os.path.join(HERE,'out'))+'/'
os.makedirs(OUT,exist_ok=True)
import sys; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from mockgh import *
from playwright.sync_api import sync_playwright
PORT=8793; srv=serve(APP,PORT); B=f'http://127.0.0.1:{PORT}/'
txt="\n".join(("" if i%7==6 else f"{i}번 문단. "+"그는 천천히 고개를 들어 창밖을 바라보았다. "*(1+i%4)) for i in range(6000)).encode()
repo=Repo({'big.txt':txt}); state={}; errs=[]
with sync_playwright() as p:
    b=p.chromium.launch(); c=setup_ctx(b,repo,state,viewport={'width':390,'height':844},service_workers='block')
    pg=c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.goto(B); pg.fill('#repoInput','me/novels'); pg.fill('#tokenInput','tok'); pg.click('#connectBtn'); pg.wait_for_selector('#folderList [data-open]')
    pg.click('#folderList [data-open="big.txt"]'); pg.wait_for_selector('#loading[hidden]',state='attached'); pg.wait_for_timeout(400)
    seq=[]; rebases=0; last=None; issues=0
    for k in range(700):
        a=pg.evaluate('getPos()'); z=pg.evaluate('lastVisible()'); fs=pg.evaluate('S.fStart')
        if last is not None:
            if not (a['i']==last[1] or a['i']==last[1]+1):
                issues+=1
                if issues<6: print('  issue', last, a, 'fStart', fs)
        if last is not None and fs!=last[2]: rebases+=1
        last=(a['i'],z,fs); pg.evaluate('turn(1)')
    print('pages',700,'continuity issues',issues,'rebases',rebases,'DOM size',pg.evaluate('S.fEnd-S.fStart'),'at',last[:2])
    # 뒤로
    issues=0; prevA=pg.evaluate('getPos()')
    for k in range(60):
        pg.evaluate('turn(-1)'); a=pg.evaluate('getPos()'); z=pg.evaluate('lastVisible()')
        if not (z>=prevA['i']-1 and z<=prevA['i']+1) : issues+=1
        prevA=a
    print('back 60 pages issues',issues,'now',prevA)
    print('errors',errs); b.close()
srv.shutdown()
