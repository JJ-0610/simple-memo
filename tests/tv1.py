import os, sys
HERE=os.path.dirname(os.path.abspath(__file__))
APP=os.environ.get('VIEWER_APP', os.path.join(HERE,'..','app'))
FX=os.path.join(HERE,'fixtures')+'/'
OUT=os.environ.get('VIEWER_OUT', os.path.join(HERE,'out'))+'/'
os.makedirs(OUT,exist_ok=True)
import sys, json; sys.path.insert(0,os.path.dirname(os.path.abspath(__file__)))
from mockgh import *
from playwright.sync_api import sync_playwright
PORT=8781; srv=serve(APP,PORT); B=f'http://127.0.0.1:{PORT}/'
txt=("\r\n".join(["제1화 시작"]+[f"{i}번째 줄. 그는 천천히 고개를 들어 창밖을 바라보았다. 비가 내리고 있었고 거리는 조용했다." for i in range(1,400)]+["제2화 다음"]+[f"{i}번째 줄 둘째 화 내용. 무지개다리" if i==50 else f"{i}번째 줄 둘째 화 내용입니다." for i in range(400)])).encode('euc-kr')
repo=Repo({'README.md':b'x','소설/기존.txt':'기존 파일'.encode()}); state={}
errs=[]
with sync_playwright() as p:
    b=p.chromium.launch()
    c=setup_ctx(b,repo,state,viewport={'width':390,'height':844},service_workers='block')
    pg=c.new_page(); pg.on('pageerror',lambda e:errs.append(str(e)))
    pg.on('dialog',lambda d: d.accept(state.get('prompt','')) if d.type=='prompt' else d.accept())
    pg.goto(B); pg.fill('#repoInput','me/novels'); pg.fill('#tokenInput','tok'); pg.click('#connectBtn')
    pg.wait_for_selector('[data-folder="소설"]'); pg.click('[data-folder="소설"]'); pg.wait_for_selector('[data-open="소설/기존.txt"]')
    # upload
    pg.click('#uploadBtn'); pg.wait_for_selector('#upSheet:not([hidden])')
    pg.set_input_files('#fileInput',[{'name':'긴소설.txt','mimeType':'text/plain','buffer':txt},
        {'name':'book.epub','mimeType':'application/epub+zip','buffer':open(FX+'book.epub','rb').read()},
        {'name':'book.pdf','mimeType':'application/pdf','buffer':open(FX+'book.pdf','rb').read()},
        {'name':'memo.hwp','mimeType':'application/octet-stream','buffer':b'x'}])
    print('up list:', pg.inner_text('#upList').replace('\n',' | '))
    pg.screenshot(path=''+OUT+'w1.png')
    pg.click('#upGo'); pg.wait_for_timeout(1500)
    print('after up:', pg.inner_text('#upList').replace('\n',' | ')[:200])
    print('repo files:', sorted(repo.cur().keys()))
    print('sheet auto-closed', pg.is_hidden('#upSheet'))
    print('listing:', pg.locator('#folderList .name').all_inner_texts())
    # mkdir
    state['prompt']='새폴더'; pg.click('#mkdirBtn'); pg.wait_for_timeout(800)
    print('after mkdir:', [k for k in repo.cur() if '새폴더' in k], pg.locator('#folderList .name').all_inner_texts())
    # rename file
    state['prompt']='바뀐이름'; pg.click('[data-more="소설/기존.txt"]'); pg.click('#itemRename'); pg.wait_for_timeout(900)
    print('after rename:', [k for k in repo.cur() if k.startswith('소설/')])
    # rename folder
    repo.commit_change('소설/새폴더/안.txt',repo.put_blob(b'abc'),'x')
    state['prompt']='폴더2'; pg.click('#refreshBtn'); pg.wait_for_timeout(500); pg.click('[data-more="소설/새폴더"]'); pg.click('#itemRename'); pg.wait_for_timeout(900)
    print('after folder rename:', [k for k in repo.cur() if '폴더' in k])
    # delete file & folder
    pg.click('[data-more="소설/바뀐이름.txt"]'); pg.click('#itemDelete'); pg.wait_for_timeout(800)
    pg.click('[data-more="소설/폴더2"]'); pg.click('#itemDelete'); pg.wait_for_timeout(800)
    print('after deletes:', sorted(k for k in repo.cur() if k.startswith('소설/')))
    print('listing:', pg.locator('#folderList .name').all_inner_texts(), '| sub:', pg.locator('#folderList .sub').all_inner_texts())
    pg.screenshot(path=''+OUT+'w2.png')
    print('errors',errs); b.close()
srv.shutdown()
import pickle; pickle.dump(repo,open(os.path.join(OUT,'repo.pkl'),'wb'))
