# Fill answer bubbles with known answers and make phone-photo-like images.
import cv2, numpy as np, json, random, sys, os
G=json.load(open('gt.json'))
OUT='imgs'; os.makedirs(OUT,exist_ok=True)
L='ABCDE'
def blob(img, x, y, r, col, frac, rng):
    # hand-filled mark: irregular filled ellipse
    n=24; pts=[]
    for k in range(n):
        a=2*np.pi*k/n; rr=r*frac*(1+rng.uniform(-0.12,0.08))
        pts.append((x+np.cos(a)*rr*rng.uniform(0.95,1.08), y+np.sin(a)*rr))
    cv2.fillPoly(img,[np.array(pts,np.int32)],col,lineType=cv2.LINE_AA)
def photo(img, rng, level):
    h,w=img.shape[:2]
    # paper on a background with perspective
    pad=int(max(h,w)*0.06); H,W=h+2*pad,w+2*pad
    bgc=np.array([rng.randint(60,140),rng.randint(60,130),rng.randint(50,120)],np.uint8)
    canvas=np.empty((H,W,3),np.uint8); canvas[:]=bgc
    j=lambda: rng.uniform(-1,1)*max(h,w)*0.035*level
    src=np.float32([[0,0],[w,0],[w,h],[0,h]])
    dst=np.float32([[pad+j(),pad+j()],[pad+w+j(),pad+j()],[pad+w+j(),pad+h+j()],[pad+j(),pad+h+j()]])
    M=cv2.getPerspectiveTransform(src,dst)
    warped=cv2.warpPerspective(img,M,(W,H),borderMode=cv2.BORDER_TRANSPARENT,dst=canvas.copy())
    # rotation
    ang=rng.uniform(-4,4)*level
    R=cv2.getRotationMatrix2D((W/2,H/2),ang,1.0)
    warped=cv2.warpAffine(warped,R,(W,H),borderValue=tuple(int(v) for v in bgc))
    # lighting: smooth shadow gradient + slight colour cast
    yy,xx=np.mgrid[0:H:8,0:W:8].astype(np.float32)
    gx,gy=rng.uniform(-1,1),rng.uniform(-1,1)
    sh=1-0.35*level*np.clip((xx/W*gx+yy/H*gy+rng.uniform(-0.3,0.3)),0,1)
    sh=cv2.resize(sh,(W,H)); cast=np.array([rng.uniform(0.9,1.0),rng.uniform(0.93,1.0),rng.uniform(0.95,1.0)])
    out=(warped.astype(np.float32)*sh[:,:,None]*cast[None,None,:])
    out=np.clip(out+np.array([rng.gauss(0,3*level) for _ in range(3)])[None,None,:],0,255).astype(np.uint8)
    out=cv2.GaussianBlur(out,(0,0),0.6+0.9*level*rng.random())
    noise=np.random.default_rng(rng.randint(0,1<<30)).normal(0,4,out.shape).astype(np.int16)
    out=np.clip(out.astype(np.int16)+noise,0,255).astype(np.uint8)
    return out
if __name__=='__main__':
    truth={}
    for name,g in G.items():
        base=cv2.imread(f'/tmp/up_{name}.png')
        for v in range(int(sys.argv[1]) if len(sys.argv)>1 else 6):
            rng=random.Random(f"{name}{v}")
            img=base.copy(); ans=[]
            for b in g['blocks']:
                r=b['r']
                for row in b['rows']:
                    u=rng.random()
                    col=rng.choice([(40,30,25),(90,40,30),(30,30,30),(110,60,40)])  # black / blue pens (BGR)
                    if u<0.83: k=rng.randrange(g['opts']); blob(img,*row[k],r,col,rng.uniform(0.75,0.95),rng); ans.append(L[k])
                    elif u<0.93: ans.append('-')
                    else:
                        ks=sorted(rng.sample(range(g['opts']),2)); [blob(img,*row[k],r,col,rng.uniform(0.75,0.95),rng) for k in ks]; ans.append('*')
            level=[0.0,0.4,0.7,1.0,1.0,1.3][v%6]
            out=photo(img,rng,level) if level>0 else img
            fn=f'{OUT}/{name}_{v}.jpg'; cv2.imwrite(fn,out,[cv2.IMWRITE_JPEG_QUALITY,rng.randint(78,92)])
            truth[f'{name}_{v}']={'ans':''.join(ans),'opts':g['opts'],'blocks':[len(b['rows']) for b in g['blocks']]}
    json.dump(truth,open('truth.json','w'))
    print(len(truth),'images')
