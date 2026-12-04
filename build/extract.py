import zstandard, io, csv, json, random, collections
random.seed(7)
cats = {
 'mate1': lambda t: 'mateIn1' in t,
 'mate2': lambda t: 'mateIn2' in t,
 'mate3': lambda t: 'mateIn3' in t or 'mateIn4' in t,
 'hanging': lambda t: 'hangingPiece' in t,
 'fork': lambda t: 'fork' in t,
 'pin': lambda t: 'pin' in t or 'skewer' in t,
 'endgame': lambda t: 'endgame' in t and 'mate' not in t,
 'mixed': lambda t: True,
}
bands=[(0,900),(900,1300),(1300,1700),(1700,2100),(2100,3500)]
CAP=110
buckets=collections.defaultdict(list)
f=open('part.zst','rb')
r=zstandard.ZstdDecompressor().stream_reader(f)
txt=io.TextIOWrapper(r,encoding='utf-8',errors='ignore')
n=0
try:
  for row in csv.reader(txt):
    n+=1
    if row[0]=='PuzzleId' or len(row)<9: continue
    try: rating=int(row[3]); rd=int(row[4]); pop=int(row[5]); plays=int(row[6])
    except: continue
    if rd>95 or pop<85 or plays<300: continue
    th=row[7].split()
    b=next(i for i,(a,z) in enumerate(bands) if a<=rating<z)
    for c,fn in cats.items():
      if fn(th):
        buckets[(c,b)].append([row[0],row[1],row[2],rating,' '.join(th)])
except Exception as e: print('stop',e)
print('rows',n)
out={}; seen=set()
for c in cats:
  lst=[]
  for b in range(len(bands)):
    L=buckets[(c,b)]; random.shuffle(L)
    k=0
    for p in L:
      if k>=CAP: break
      lst.append(p); k+=1
    print(c,b,len(L),k)
  lst.sort(key=lambda p:p[3]); out[c]=lst
json.dump(out,open('../puzzles.js','w').__class__ and open('puzzles.json','w'),separators=(',',':'))
s=json.dumps(out,separators=(',',':'))
open('../app/puzzles.js','w').write('window.PUZZLES='+s+';') if False else None
open('puzzles_out.js','w').write('window.PUZZLES='+s+';')
print(len(s))
