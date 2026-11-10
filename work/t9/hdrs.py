import json,collections
d=open('mulder.fbi','rb').read()
L=[l for l in json.load(open('locs.json')) if l[1]]
for i,o,sz,_,t in L:
    h=d[o+4:o+6]
    if h[0]&0x1f in (1,5):
        print('IDR/slice',i,hex(o),sz,h.hex(), 'first_mb',h[0]&0x80, 'pps', (h[1]&0x0f))
print('---')
# print all IDR (type5) and first type1
import collections
print(collections.Counter((d[o+4]>>5)&0x1f for i,o,sz,_,t in L))
for i,o,sz,_,t in L[:3]:
    print(i,hex(o),sz,d[o:o+12].hex())
