import sys
from collections import Counter
def emu(b):
    o=bytearray();z=0
    for x in b:
        if z>=2 and x==3: z=0; continue
        o.append(x); z=z+1 if x==0 else 0
    return bytes(o)
d=open('mulder.fbi','rb').read()
region=d[0x28:0x6e0000]
tail=region[0xfae7:]
print('tail len',len(tail), 'mod1536', len(tail)%1536)
tail2=tail[:len(tail)//1536*1536]
ck=Counter(tail2); print('distinct bytes',len(ck))
print('most common',ck.most_common(5))
import math
H=-sum(v/len(tail2)*math.log2(v/len(tail2)) for v in ck.values()); print('entropy %.5f'%H)
# check every 1536 block equal distribution
blocks=[tail2[i*1536:(i+1)*1536] for i in range(len(tail2)//1536)]
print('blocks',len(blocks))
print('block0 head', blocks[0][:32].hex())
print('block1 head', blocks[1][:32].hex())
print('all identical?', len(set(blocks))==1)
# check if block0 is data seen elsewhere
