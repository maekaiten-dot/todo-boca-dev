import re,json
from svgpathtools import svg2paths,parse_path
from shapely.geometry import LineString,Polygon,MultiPolygon
from shapely.ops import unary_union
from shapely import affinity
from fontTools.fontBuilder import FontBuilder
from fontTools.pens.ttGlyphPen import TTGlyphPen
import os
D='/tmp/ic/node_modules/lucide-static/icons/'
M={'→':'arrow-right','←':'arrow-left','↩':'undo-2','↻':'refresh-cw','🔄':'refresh-cw','🔁':'repeat','↕':'arrow-up-down','↔':'arrow-left-right','↗':'arrow-up-right','⇢':'arrow-right','✕':'x','✗':'x','✓':'check','✔':'check','✅':'circle-check','⚠':'triangle-alert','📦':'package','💳':'credit-card','▾':'chevron-down','▸':'chevron-right','▴':'chevron-up','▲':'trending-up','▼':'trending-down','🧾':'receipt-text','✏':'pencil','✎':'pencil','📝':'square-pen','💵':'banknote','💰':'wallet','💸':'wallet','🪙':'coins','💲':'circle-dollar-sign','🔗':'link','🏷':'tag','🏦':'landmark','📘':'book-open','📚':'library','⚡':'zap','👕':'shirt','📷':'camera','🔍':'search','🔎':'search','⌕':'search','📱':'smartphone','➕':'plus','➖':'minus','➗':'split','📅':'calendar','🗓':'calendar-days','📆':'calendar','🚚':'truck','🔒':'lock','🔑':'key-round','📢':'megaphone','📄':'file-text','🛒':'shopping-cart','🛍':'shopping-bag','⌫':'delete','⛔':'ban','⏳':'hourglass','💠':'qr-code','🔳':'qr-code','🌎':'globe','📊':'chart-column','📈':'chart-line','⏱':'clock','🕒':'clock','🗑':'trash-2','🏠':'house','🆕':'sparkle','🎁':'gift','📋':'list','🔢':'list-checks','👤':'user','👥':'users','✂':'scissors','🖼':'image','✋':'hand','👌':'check','⏸':'pause','▶':'play','⏹':'square','🥮':'cookie','🍪':'cookie','📥':'package-plus','💙':'smartphone-nfc','🤝':'handshake','☰':'menu','🖨':'printer','💡':'lightbulb','👉':'arrow-right','★':'star','⭐':'star','👀':'eye','🧠':'gauge','🎉':'party-popper','🧽':'spray-can','📎':'paperclip','⚽':'volleyball','🖥':'monitor','🎬':'clapperboard','ⓘ':'info','🧲':'magnet','🇺🇸':'dollar-sign','🇪🇺':'euro','🇧🇷':'banknote'}
def geom(name):
    p=D+name+'.svg'; paths,_=svg2paths(p); g=[]
    for path in paths:
        for sub in path.continuous_subpaths():
            pts=[]
            for seg in sub:
                n=1 if type(seg).__name__=='Line' else 14
                pts+=[seg.point(i/n) for i in range(n)]
            pts.append(sub[-1].end)
            c=[(z.real,z.imag) for z in pts]
            if len(c)<2 or max(abs(a-c[0][0])+abs(b-c[0][1]) for a,b in c)<.05: c=[c[0],(c[0][0]+.02,c[0][1])]
            g.append(LineString(c).buffer(1.0,quad_segs=5))
    return unary_union(g).simplify(.02)
E=1000; esc=E/24
glyphs={'.notdef':TTGlyphPen(None).glyph()}; cmap={}; mt={'.notdef':(0,0)}; mapa={}
falta=[n for n in set(M.values()) if not os.path.exists(D+n+'.svg')]; print('faltan',falta)
cp={}
for n in dict.fromkeys(M.values()):
    if n in falta: continue
    cod=0xE000+len(cp); cp[n]=cod
    g=affinity.affine_transform(geom(n),[esc,0,0,-esc,40,E-150]); pen=TTGlyphPen(None)
    for poly in (g.geoms if isinstance(g,MultiPolygon) else [g]):
        for ring,cw in [(poly.exterior,True)]+[(r,False) for r in poly.interiors]:
            c=list(ring.coords)[:-1]
            if ring.is_ccw==cw: c.reverse()
            pen.moveTo((round(c[0][0]),round(c[0][1])))
            for q in c[1:]: pen.lineTo((round(q[0]),round(q[1])))
            pen.closePath()
    k='i%04X'%cod; glyphs[k]=pen.glyph(); cmap[cod]=k; mt[k]=(E+80,0)
for a,n in M.items():
    if n in cp: mapa[a]=chr(cp[n])
fb=FontBuilder(E,isTTF=True); fb.setupGlyphOrder(list(glyphs)); fb.setupCharacterMap(cmap); fb.setupGlyf(glyphs); fb.setupHorizontalMetrics(mt)
fb.setupHorizontalHeader(ascent=850,descent=-150); fb.setupNameTable({'familyName':'Iconos TB','styleName':'Regular'}); fb.setupOS2(sTypoAscender=850,sTypoDescender=-150,usWinAscent=850,usWinDescent=150); fb.setupPost()
fb.font.flavor='woff2'; fb.save('iconos.woff2'); json.dump(mapa,open('iconos.json','w'),ensure_ascii=False)
json.dump({n:c for n,c in cp.items()},open('cp.json','w')); print(os.path.getsize('iconos.woff2'),len(cp))
