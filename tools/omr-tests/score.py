import json, sys, time, subprocess, os
from playwright.sync_api import sync_playwright
T=json.load(open(sys.argv[1] if len(sys.argv)>1 else 'truth.json'))
only=sys.argv[2] if len(sys.argv)>2 else ''
page=sys.argv[3] if len(sys.argv)>3 else 'run.html'
quiet='-q' in sys.argv
srv=subprocess.Popen(['python3','-m','http.server','8771'],cwd=os.getcwd(),stdout=subprocess.DEVNULL,stderr=subprocess.DEVNULL); time.sleep(0.8)
rows=[]; agg={'exact':0,'flag':0,'silent':0,'fail':0,'layout':0}
try:
  with sync_playwright() as p:
    br=p.chromium.launch(); pg=br.new_page(); pg.goto('http://localhost:8771/'+page)
    for k,t in T.items():
        if only and not k.startswith(only): continue
        r=pg.evaluate('([u,o])=>runOne(u,o)',[f'imgs/{k}.jpg',{'options':t['opts']}])
        tr=t['ans']; n=len(tr)
        if not r['ok']: kind='fail'; info=r['error']
        elif len(r['qs'])!=n or '+'.join(map(str,r['blocks']))!='+'.join(map(str,t['blocks'])):
            kind='layout'; info=f"got {'+'.join(map(str,r['blocks']))} want {'+'.join(map(str,t['blocks']))}"
        else:
            wrong=0; rev=0
            for (st,a),want in zip(r['qs'],tr):
                if st=='review': rev+=1; continue
                got = a if st=='marked' else '-' if st=='blank' else '*'
                if got!=want: wrong+=1
            kind='silent' if wrong else 'flag' if rev else 'exact'; info=f'wrong={wrong} review={rev}'
        agg[kind]+=1; rows.append((k,kind,info,r.get('ms')))
        if not quiet or kind!='exact': print(f'{k:14s} {kind:7s} {info}  {r.get("ms")}ms', flush=True)
    br.close()
finally: srv.kill()
print(agg)
json.dump(rows,open('last_rows.json','w'))
