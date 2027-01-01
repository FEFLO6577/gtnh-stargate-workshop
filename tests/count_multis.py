"""Count concrete MTEMultiBlockBase descendants. Usage: python tests/count_multis.py MODS_DIR"""
import sys
import zipfile,struct,pathlib
def clazz(z,key):
 b=z.read(key);u=lambda p:struct.unpack_from('>H',b,p)[0]
 pool={};p=10;i=1
 while i<u(8):
  t=b[p];p+=1
  if t==1:
   n=u(p);pool[i]=b[p+2:p+2+n].decode('utf8','replace');p+=2+n
  else:
   if t==7:pool[i]=u(p)
   if t in [5,6]:i+=1
   p+=8 if t in [5,6] else 2 if t in [7,8,16,19,20] else 3 if t==15 else 4
  i+=1
 return pool.get(pool.get(u(p+4)),''),u(p)
classes={}
for match in ['gregtech-*','sciencenot*','TwistSpace*']:
 p=next(pathlib.Path(sys.argv[1]).glob(match))
 z=zipfile.ZipFile(p)
 for key in z.namelist():
  if key.endswith('.class') and not key.startswith('META-INF') and '$' not in key:
   classes[key[:-6]]=(*clazz(z,key),match)
for m in ['gregtech-*','sciencenot*','TwistSpace*']:
 out=[]
 for k,(c,flag,mod) in classes.items():
  if mod!=m or flag&0x600 or 'legacy' in k.lower():continue
  while c in classes:
   if c.endswith('/MTEMultiBlockBase'):
    out.append(k);break
   c=classes[c][0]
 print(m,len(out))
