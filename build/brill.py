import zstandard, io, csv, json, random, collections, chess
random.seed(11)
VAL={chess.PAWN:1,chess.KNIGHT:3,chess.BISHOP:3,chess.ROOK:5,chess.QUEEN:9,chess.KING:0}
bands=[(0,900),(900,1300),(1300,1700),(1700,2100),(2100,3500)]
CAP=130
B=collections.defaultdict(list)
txt=io.TextIOWrapper(zstandard.ZstdDecompressor().stream_reader(open('part.zst','rb')),encoding='utf-8',errors='ignore')
n=0
try:
  for row in csv.reader(txt):
    if row[0]=='PuzzleId' or len(row)<9: continue
    try: rating=int(row[3]); rd=int(row[4]); pop=int(row[5]); plays=int(row[6])
    except: continue
    th=row[7].split()
    if 'sacrifice' not in th or rd>95 or pop<85 or plays<200 or 'mateIn1' in th: continue
    mv=row[2].split()
    if len(mv)<3: continue
    b=chess.Board(row[1]); b.push_uci(mv[0])
    m=chess.Move.from_uci(mv[1]); pc=b.piece_at(m.from_square); cap=b.piece_at(m.to_square)
    if not pc: continue
    v=VAL[pc.piece_type]; c=VAL[cap.piece_type] if cap else 0
    if m.promotion: continue
    b.push(m)
    if b.is_checkmate(): continue
    takers=[x for x in b.legal_moves if x.to_square==m.to_square]
    if not takers or v-c<2: continue
    n+=1
    bi=next(i for i,(a,z) in enumerate(bands) if a<=rating<z)
    B[bi].append([row[0],row[1],row[2],rating,' '.join(th)+' brilliant'])
except Exception as e: print('stop',e)
out=[]
for i in range(len(bands)):
  L=B[i]; random.shuffle(L); out+=L[:CAP]; print(i,len(L))
out.sort(key=lambda p:p[3])
print('total',n,len(out))
json.dump(out,open('brilliant.json','w'),separators=(',',':'))
