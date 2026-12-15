"""Rebuild the twelve rolling dice strips with Python, NumPy and Pillow."""
from pathlib import Path
import math
import numpy as np
from PIL import Image

OUT = Path(__file__).resolve().parents[1] / 'miniprogram/mahjong/assets/dice'
SIZE, FRAMES, AA = 84, 31, 2
# Resting orientation on the table. Opposite faces sum to seven.
front_top_right = [(5,1,3), (1,2,3), (5,3,6), (5,4,1), (6,5,3), (5,6,4)]
spots = [[], [4], [0,8], [0,4,8], [0,2,6,8], [0,2,4,6,8], [0,2,3,5,6,8]]
axis = (np.arange(SIZE * AA) + .5) / (SIZE * AA) * 1.78 - .89
xx, yy = np.meshgrid(axis, axis)
rays = np.stack([xx, yy, np.zeros_like(xx) + 1.3], axis=-1)
light = np.array([-.38,-.59,.71])
def rotation(x,y,z):
    x,y,z = np.deg2rad([x,y,z])
    a,b,c,d,e,f = np.cos(x),np.sin(x),np.cos(y),np.sin(y),np.cos(z),np.sin(z)
    return np.array([[e*c,e*d*b-f*a,e*d*a+f*b],[f*c,f*d*b+e*a,f*d*a-e*b],[-d,c*b,c*a]])

def geometry(R):
    origin = rays @ R
    direction = np.array([0,0,-1]) @ R
    dist = np.zeros_like(xx)
    for _ in range(30):
        pos = origin + dist[...,None]*direction
        q = np.abs(pos)-.402
        step = np.linalg.norm(np.maximum(q,0),axis=-1)+np.minimum(np.max(q,axis=-1),0)-.098
        dist = np.minimum(2.7, dist+step)
    normal = np.maximum(q,0)*np.sign(pos)
    normal /= np.maximum(.00001,np.linalg.norm(normal,axis=-1,keepdims=True))
    world = normal @ R.T
    diffuse = np.maximum(0,world@light)
    shine = np.maximum(0,world@np.array([-.19,-.30,.934]))**18
    body = np.array([243.,236.,211.])*(.68+.30*diffuse[...,None])+shine[...,None]*16
    alpha = np.where(dist<2.3,255,0).astype('uint8')
    face = np.argmax(np.abs(normal),axis=-1)
    x,y,z = pos.transpose(2,0,1)
    faces = [(2, z>0, x,y),(2,z<0,-x,y),(1,y<0,x,z),(1,y>0,x,-z),(0,x>0,-z,y),(0,x<0,z,y)]
    # At this resolution grazing faces show only the shaded ivory rim.
    return body,alpha,[((face==ax)&sgn&(abs(R[2,ax])>.25),u,v) for ax,sgn,u,v in faces],diffuse

def paint(geo, result, red):
    base,alpha,faces,diffuse = geo
    img = base.copy()
    f,u,r = front_top_right[result-1]
    pigment = np.array([160.,35.,27.] if red else [24.,41.,47.])
    for (visible,fx,fy),value in zip(faces,(f,7-f,u,7-u,r,7-r)):
        radius=.097 if value==1 else .076
        for cell in spots[value]:
            dx=fx-(cell%3-1)*.236
            dy=fy-(cell//3-1)*.236
            rr=np.hypot(dx,dy)/radius
            inside=visible & (rr<1)
            # Recessed lip catches light along its lower edge.
            tone=(.74+.25*diffuse+.24*(dx+dy)/radius)
            color=pigment*tone[...,None]
            lip=np.clip((rr-.80)/.20,0,1)*np.maximum(0,(dx+dy)/radius)
            color+=lip[...,None]*40
            img[inside]=color[inside]
    data=np.dstack((np.uint8(np.clip(img,0,255)),alpha))
    return Image.fromarray(data).resize((SIZE,SIZE),Image.Resampling.LANCZOS)

def attitude(t,red):
    start=np.array([270,-395,-62] if red else [-420,236,56])
    # Look down at the -Y face. A slight tilt keeps the lower edge visible.
    end=np.array([-78,0,-8] if red else [-78,0,8])
    # Rapid first tumble, followed by a damped rock after the second bounce.
    p=min(t/(.71 if red else .75),1)
    angle=end+(start-end)*(1-p)**2.2
    if t>.41:
        dt=t-.41
        angle+=np.array([8,4,-3])*math.sin(dt*30)*math.exp(-dt*8)*min(dt*20,1)
    if t>.89: angle=end
    return angle

if __name__=='__main__':
    OUT.mkdir(parents=True,exist_ok=True)
    for color in ('red','white'):
        strips=[Image.new('RGBA',(SIZE*FRAMES,SIZE)) for _ in range(6)]
        for n in range(FRAMES):
            geo=geometry(rotation(*attitude(n/(FRAMES-1),color=='red')))
            for i,strip in enumerate(strips):
                strip.paste(paint(geo,i+1,color=='red'),(n*SIZE,0))
        for i,s in enumerate(strips):
            s.quantize(colors=96,method=Image.Quantize.FASTOCTREE).save(OUT/f'{color}-{i+1}.png',optimize=True)
