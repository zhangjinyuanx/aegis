import struct
d=open('mulder.fbi','rb').read()
J=__import__('json').load(open('vid_idx.json'))
gaps=[]
for i in range(len(J['chunks'])-1):
    a=J['chunks'][i]; b=J['chunks'][i+1]
    gaps.append(b-(a+30194))
import collections
print('gap hist',collections.Counter(gaps).most_common(8))
print('first 20 gaps',gaps[:20])
tot=sum(gaps); print('total gap',tot,'avg',tot/len(gaps))
print('mdat payload size',13907485,'vsum',sum(J['sizes']),'chunks',len(J['chunks'])*30194)
print('remainder after last chunk to moov', 0xd43645-(J['chunks'][-1]+30194))
