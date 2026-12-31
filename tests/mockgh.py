import os
import json, base64, hashlib, re, os, threading, functools, http.server
from urllib.parse import unquote, urlparse
LIB=os.environ.get('VIEWER_LIBS', os.path.join(os.path.dirname(os.path.abspath(__file__)),'libs'))
class Repo:
    def __init__(s, files):
        s.blobs={}; s.trees={}; s.commits={}; s.n=0; s.log=[]
        t={}
        for p,b in files.items(): t[p]=s.put_blob(b)
        s.head=s.new_commit(s.new_tree(t), None)
    def put_blob(s,b):
        h=hashlib.sha1(b'blob '+str(len(b)).encode()+b'\0'+b).hexdigest(); s.blobs[h]=b; return h
    def new_tree(s,d): s.n+=1; k='t%d'%s.n; s.trees[k]=dict(d); return k
    def new_commit(s,tree,parent): s.n+=1; k='c%d'%s.n; s.commits[k]={'tree':tree,'parent':parent}; return k
    def cur(s): return s.trees[s.commits[s.head]['tree']]
    def commit_change(s,path,blob,msg):
        d=dict(s.cur());
        if blob is None: d.pop(path,None)
        else: d[path]=blob
        s.head=s.new_commit(s.new_tree(d),s.head); s.log.append(msg)
H={'Access-Control-Allow-Origin':'*','Content-Type':'application/json'}
def make_handler(repo, state):
    def j(route,o,st=200): route.fulfill(status=st,headers=H,body=json.dumps(o,ensure_ascii=False))
    def handle(route, req):
        if state.get('offline'): return route.abort()
        u=urlparse(req.url); path=unquote(u.path); m=req.method; acc=req.headers.get('accept','')
        if req.headers.get('authorization')!='Bearer tok': return j(route,{'message':'Bad credentials'},401)
        base='/repos/me/novels'
        if path==base: return j(route,{'private':True,'permissions':{'push':True},'default_branch':'main'})
        if path.startswith(base+'/git/ref/heads/'): return j(route,{'object':{'sha':repo.head}})
        mm=re.match(base+r'/git/commits/(\w+)$',path)
        if mm and m=='GET': return j(route,{'tree':{'sha':repo.commits[mm.group(1)]['tree']}})
        if path==base+'/git/blobs' and m=='POST':
            b=json.loads(req.post_data); raw=base64.b64decode(b['content']) if b.get('encoding')=='base64' else b['content'].encode()
            return j(route,{'sha':repo.put_blob(raw)},201)
        if path==base+'/git/trees' and m=='POST':
            b=json.loads(req.post_data); d=dict(repo.trees[b['base_tree']])
            for e in b['tree']:
                if e['sha'] is None:
                    if e['path'] not in d: return j(route,{'message':'path not found'},422)
                    d.pop(e['path'])
                else: d[e['path']]=e['sha']
            return j(route,{'sha':repo.new_tree(d)},201)
        if path==base+'/git/commits' and m=='POST':
            b=json.loads(req.post_data); return j(route,{'sha':repo.new_commit(b['tree'],b['parents'][0])},201)
        if path.startswith(base+'/git/refs/heads/') and m=='PATCH':
            b=json.loads(req.post_data); c=repo.commits[b['sha']]
            if c['parent']!=repo.head: return j(route,{'message':'Update is not a fast forward'},422)
            repo.head=b['sha']; repo.log.append('ref'); return j(route,{'object':{'sha':b['sha']}})
        mm=re.match(base+r'/git/trees/(\w+)$',path)
        if mm: return j(route,{'tree':[{'path':p,'type':'blob','sha':s_,'mode':'100644'} for p,s_ in repo.trees[mm.group(1)].items()],'truncated':False})
        if path.startswith(base+'/contents'):
            p=path[len(base+'/contents'):].strip('/')
            cur=repo.cur()
            if m=='PUT':
                b=json.loads(req.post_data)
                if cur.get(p) and b.get('sha')!=cur.get(p): return j(route,{'message':'sha mismatch'},409)
                raw=base64.b64decode(b['content']); sh=repo.put_blob(raw); repo.commit_change(p,sh,'progress')
                return j(route,{'content':{'sha':sh}})
            if p in cur:
                b=repo.blobs[cur[p]]
                if 'raw' in acc: return route.fulfill(status=200,headers={'Access-Control-Allow-Origin':'*'},body=b)
                return j(route,{'name':p.split('/')[-1],'sha':cur[p],'size':len(b),'content':'' if 'object' in acc else base64.b64encode(b).decode()})
            pre=(p+'/') if p else ''
            items={}
            for k,s_ in cur.items():
                if k.startswith(pre):
                    rest=k[len(pre):]; n=rest.split('/')[0]
                    items[n]={'name':n,'type':'dir' if '/' in rest else 'file','size':len(repo.blobs[s_]),'sha':s_}
            if not items: return j(route,{'message':'Not Found'},404)
            return j(route,list(items.values()))
        return j(route,{'message':'unhandled '+path},404)
    return handle
def lib_route(route, req):
    u=urlparse(req.url); p=u.path
    if '/pdfjs-dist@3.11.174/' in p: f=os.path.join(LIB,'pdfjs-dist-3.11.174',p.split('/pdfjs-dist@3.11.174/')[1])
    elif '/jszip@3.10.1/' in p: f=os.path.join(LIB,'jszip-3.10.1',p.split('/jszip@3.10.1/')[1])
    else: return route.fulfill(status=404,body='')
    if not os.path.exists(f): return route.fulfill(status=404,body='')
    ct='application/javascript' if f.endswith('.js') else 'application/octet-stream'
    route.fulfill(status=200,headers={'Access-Control-Allow-Origin':'*','Content-Type':ct},body=open(f,'rb').read())
def serve(directory, port):
    h=functools.partial(http.server.SimpleHTTPRequestHandler, directory=directory)
    class Q(http.server.ThreadingHTTPServer): allow_reuse_address=True
    def log(*a): pass
    h.log_message=lambda *a: None
    srv=Q(('127.0.0.1',port),h); threading.Thread(target=srv.serve_forever,daemon=True).start(); return srv
def setup_ctx(browser, repo, state, **kw):
    c=browser.new_context(**kw)
    c.route('https://api.github.com/**', make_handler(repo,state))
    c.route('https://cdn.jsdelivr.net/**', lib_route)
    c.route('https://fonts.googleapis.com/**', lambda r,q: r.fulfill(status=200,body='',headers={'Content-Type':'text/css'}))
    return c
