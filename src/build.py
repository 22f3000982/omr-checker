# Builds the website (index.html in the repo root) from src/app.html and src/engine.js.
# Run from the repo root:  python3 src/build.py
import os
os.chdir(os.path.join(os.path.dirname(os.path.abspath(__file__)), '..'))
app=open('src/app.html').read(); eng=open('src/engine.js').read()
assert '</script' not in eng
import json, base64, datetime
VER=datetime.date.today().strftime('%Y.%m.%d')
PHOTO='data:image/jpeg;base64,'+base64.b64encode(open('about.jpg','rb').read()).decode()
a=app.replace('/*ENGINE*/', eng).replace("/*PHOTO*/''", json.dumps(PHOTO)).replace('/*VER*/', VER).replace("/*ENGINE_SRC*/''", json.dumps(eng).replace('</','<\\/'))
AD='''<div class="adslot" aria-label="Advertisement"><script>atOptions = {'key' : '865371c53dbb7342e543b65c035a470f','format' : 'iframe','height' : 50,'width' : 320,'params' : {}};</script><script data-cfasync="false" src="https://bicea.org/22/865371c53dbb7342e543b65c035a470f"></script></div>'''
HEAD='''<link rel="manifest" href="manifest.webmanifest">
<meta name="theme-color" content="#9b1d43">
<link rel="icon" type="image/png" href="icon-192.png">
<link rel="apple-touch-icon" href="icon-192.png">'''
SW='''<script>if ('serviceWorker' in navigator && location.protocol === 'https:') addEventListener('load', () => navigator.serviceWorker.register('sw.js').catch(() => {}));</script>
</body>'''
# website / APK version
sa=a.replace('/*STANDALONE*/false','true').replace('<!--AD-->','').replace('<!--HEAD-->',HEAD).replace('</body>',SW)
sa=sa.replace('<!--SPONSOR-->','').replace('<!--SPONSORF-->','')  # smartlink removed (redirect ad)
# Banner 300x250 on the Results page (Native banner removed). Paste the Adsterra 300x250 key here.
BIG_KEY='54ecf08b0637e882b0cf2a74d97aab6d'
NATIVE=(f'''<div class="adslot big" aria-label="Advertisement"><script>atOptions = {{'key' : '{BIG_KEY}','format' : 'iframe','height' : 250,'width' : 300,'params' : {{}}}};</script><script data-cfasync="false" src="https://bicea.org/22/{BIG_KEY}"></script></div>''' if BIG_KEY else '')
sa=sa.replace('<!--NATIVE-->', '')  # 300x250 removed: only 320x50 banners now
open('index.html','w').write(sa)
print(len(sa))
# the admin page reads OMR photos too (Designs tab): it loads the engine as its own file
open('engine.js','w').write(eng)
