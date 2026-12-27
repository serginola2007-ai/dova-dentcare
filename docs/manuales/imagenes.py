"""Achica las capturas para los manuales: recorta el fondo vacío de abajo y las pasa a JPG.
   Uso: python3 docs/manuales/imagenes.py <carpeta con los PNG>   (solo las que usa contenido.js)"""
import json, os, subprocess, sys
import numpy as np
from PIL import Image
AQUI = os.path.dirname(os.path.abspath(__file__)); IMG = os.path.join(AQUI, 'img'); os.makedirs(IMG, exist_ok=True)
JS = "const c=require('./contenido.js');const f=new Set();for(const k in c)for(const g of c[k].grupos)for(const s of g.secciones)if(s.img)f.add(s.img);console.log(JSON.stringify([...f]))"
nombres = json.loads(subprocess.run(['node', '-e', JS], cwd=AQUI, capture_output=True, text=True, check=True).stdout)
# Las que ya nadie usa se borran; las que no están en la carpeta quedan como estaban (se puede actualizar solo una parte).
for v in os.listdir(IMG):
    if v[:-4] not in nombres: os.remove(os.path.join(IMG, v))
hay = [n for n in nombres if os.path.exists(os.path.join(sys.argv[1], n + '.png'))]
for n in hay:
    im = Image.open(os.path.join(sys.argv[1], n + '.png')).convert('RGB')
    a = np.asarray(im).astype(int); con = np.where((a.max(axis=1) - a.min(axis=1)).max(axis=1) > 40)[0]
    im = im.crop((0, 0, im.width, min(im.height, max(int(con[-1]) + 36, 420))))
    im.thumbnail((1400, 1400)); im.save(os.path.join(IMG, n + '.jpg'), quality=76, optimize=True)
print(len(hay), 'imágenes actualizadas de', len(nombres))
