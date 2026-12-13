# Real-photo regression: old engine vs new engine, same images, with and without the known designs.
import glob, sys, json, subprocess, time, os
from playwright.sync_api import sync_playwright
JS="""async ([f,exp,multi])=>{const blob=await (await fetch(f)).blob(); const bm=await createImageBitmap(blob); const k=Math.min(1,2400/Math.max(bm.width,bm.height)); const b2=await createImageBitmap(blob,{resizeWidth:Math.round(bm.width*k),resizeHeight:Math.round(bm.height*k),resizeQuality:'high'}); bm.close();
 const r=multi?analyzeMulti(b2,{options:4,expects:['33+33+34','15+15+15+15+15+15+10']}):OMR.analyzeImage(b2,{options:4,expect:exp}); b2.close(); return r&&r.ok?[r.blocks.join('+'), r.consistent, r.questions.map(q=>(q.answer||'-')[0]+(q.status=='marked'||q.status=='blank'?'':'?')).join('')]:(r?r.error:'null')}"""
files=sorted(glob.glob('/home/claude/omr/s[1-4].jpg'))+sorted(glob.glob('/tmp/b200/*.jpg'))[:int(sys.argv[1]) if len(sys.argv)>1 else 60]
os.makedirs('/tmp/regsrv',exist_ok=True)
for f in files: 
    d='/tmp/regsrv/'+os.path.basename(os.path.dirname(f))+'_'+os.path.basename(f)
    if not os.path.exists(d): os.symlink(f,d)
for e,n in [('/home/claude/omr/engine.js','new.js'),('/home/claude/omr/engine_before_p3.js','old.js')]:
    if os.path.lexists('/tmp/regsrv/'+n): os.remove('/tmp/regsrv/'+n)
    os.symlink(e,'/tmp/regsrv/'+n)
tpl=open('/home/claude/omr/tplh2.html').read()
for n in ['new','old']: open(f'/tmp/regsrv/{n}.html','w').write(tpl.replace('/engine.js',f'/{n}.js'))
srv=subprocess.Popen(['python3','-m','http.server','8774'],cwd='/tmp/regsrv',stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(0.8)
res={'same':0,'diff':0}
err={'old':[0,0,0],'new':[0,0,0]}  # [sheets right, sheets wrong-layout/fail, wrong questions]
src={}
try:
  with sync_playwright() as p:
    b=p.chromium.launch(); pgs={}
    for n in ['old','new']: pgs[n]=b.new_page(); pgs[n].goto(f'http://localhost:8774/{n}.html')
    for f in files:
        name=os.path.basename(os.path.dirname(f))+'_'+os.path.basename(f)
        out={}
        for n in ['old','new']: out[n]=pgs[n].evaluate(JS,['/'+name,None,True])
        if name.startswith('omr_s'): src[name[4:6]]=out['old']; continue
        key=name[-6:-4]
        truth=src.get(key)
        for n in ['old','new']:
            o=out[n]
            if not truth or not isinstance(truth,list): continue
            if not isinstance(o,list) or o[0]!=truth[0]: err[n][1]+=1; print(n,'LAYOUT',name, o[0] if isinstance(o,list) else o[:40]); continue
            import re
            A=re.findall(r'.\??',o[2]); B=re.findall(r'.\??',truth[2])
            d=sum(1 for x,y in zip(A,B) if x!=y and '?' not in x and '?' not in y)
            err[n][2]+=d; err[n][0]+= d==0
            if d: print(n,'WRONG',name,d)
    b.close()
finally: srv.kill()
print('[sheets same as source, layout/fail, wrong answers]', err)
