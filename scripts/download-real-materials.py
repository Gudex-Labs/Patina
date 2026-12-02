# SPDX-FileCopyrightText: 2026 Gudex (pseudonym of Vladislav Evgenievich Klimov)
# SPDX-License-Identifier: MIT

"""Opt-in maintainer download, not an application runtime dependency. Python 3.10+ stdlib only."""
import argparse, base64, hashlib, io, json, os, re, sys, time, urllib.parse, urllib.request, zipfile
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
OUT = ROOT / 'assets/starter/real-materials'
API = 'https://ambientcg.com/api/v2/full_json'
UA = 'GudexPatinaMaterialPack/0.1 (CC0 asset preparation; https://gudex.ru)'
MAX_ZIP = 48 * 1024 * 1024
MAX_MAP = 4 * 1024 * 1024
MAX_SOURCE = 4 * 1024 * 1024
# Order matters: corrosion and painted steel take precedence over generic metals.
PLAN = [
    ('Corrosion & oxidation', 15, ('rust', 'corrosion', 'oxidized', 'patina')),
    ('Painted metal', 15, ('painted metal', 'PaintedMetal')),
    ('Copper & brass', 8, ('copper', 'brass', 'bronze')),
    ('Steel & industrial metals', 25, ('steel', 'aluminium', 'aluminum', 'metal')),
    ('Wood', 12, ('wood',)), ('Stone', 10, ('stone', 'rock')),
    ('Concrete & plaster', 8, ('concrete', 'plaster')),
    ('Fabric', 8, ('fabric', 'denim', 'cloth')),
    ('Leather', 5, ('leather',)), ('Plastic & rubber', 8, ('plastic', 'rubber')),
    ('Ceramics', 6, ('ceramic', 'tiles')),
]
CHANNEL = {'color':'baseColor','basecolor':'baseColor','albedo':'baseColor','roughness':'roughness',
           'normalgl':'normal','metalness':'metallic','metallic':'metallic','displacement':'height',
           'height':'height','ambientocclusion':'ao','ao':'ao','opacity':'opacity'}
PRIORITY = ('baseColor','roughness','normal','metallic','height','ao','opacity')
ID = re.compile(r'^[A-Za-z0-9_-]{1,100}$')


def request(url, limit):
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme != 'https' or parsed.hostname not in ('ambientcg.com','www.ambientcg.com'):
        raise ValueError('unexpected provider URL')
    req = urllib.request.Request(url, headers={'User-Agent': UA})
    for attempt in range(3):
        try:
            with urllib.request.urlopen(req, timeout=90) as response:
                if urllib.parse.urlparse(response.geturl()).scheme != 'https':
                    raise ValueError('non-HTTPS redirect')
                if int(response.headers.get('Content-Length','0')) > limit:
                    raise ValueError('response too large')
                data = response.read(limit + 1)
                if len(data) > limit: raise ValueError('response too large')
                return data
        except (OSError, urllib.error.URLError) as exc:
            if attempt == 2: raise
            time.sleep(2 ** attempt)


PREFERRED = {'Corrosion & oxidation':['Metal058B','Metal058C'], 'Painted metal':['PaintedMetal002','PaintedMetal006','PaintedMetal008','PaintedMetal010','PaintedMetal011','PaintedMetal012','PaintedMetal013','PaintedMetal014','PaintedMetal015','PaintedMetal016'], 'Copper & brass':['Metal047A','Metal035','Metal008','Metal057A','Metal057B','Metal057C','Metal058A','Metal043A'], 'Steel & industrial metals':['Metal009','Metal010','Metal011','Metal051A','Metal051C','MetalPlates001','MetalPlates002']}

def candidates(query, method=None):
    params = dict(type='Material',q=query,sort='Popular',limit=100,include='downloadData,tagData,displayData')
    if query.startswith('id:'):
        params.pop('q');params['id']=query[3:]
    if method: params['method']=method
    response = json.loads(request(API+'?'+urllib.parse.urlencode(params), 24*1024*1024))
    if not isinstance(response.get('foundAssets'),list): raise ValueError('unexpected API response')
    return response['foundAssets']


def choose_download(asset):
    files = asset.get('downloadFolders',{}).get('default',{}).get('downloadFiletypeCategories',{}).get('zip',{}).get('downloads',[])
    for file in files:
        attribute = str(file.get('attribute', file.get('downloadAttribute',''))).upper()
        name = str(file.get('fileName',''))
        if attribute=='1K-JPG' or re.search(r'_1K-JPG\.zip$',name,re.I):
            link=file.get('downloadLink')
            if isinstance(link,str) and urllib.parse.urlparse(link).hostname in ('ambientcg.com','www.ambientcg.com'):
                return link
    return None


def map_name(name):
    name=Path(name.replace('\\','/')).name
    if not re.search(r'\.(jpg|jpeg|png)$',name,re.I): return None
    parts=Path(name).stem.lower().split('_')
    # Supports old Asset_1K_Color.jpg and current Asset_1K-JPG_Color.jpg naming.
    for part in reversed(parts):
        if part in CHANNEL: return CHANNEL[part]
    return None


def extract_maps(raw, asset_id):
    result={}
    with zipfile.ZipFile(io.BytesIO(raw)) as archive:
        if len(archive.infolist())>512: raise ValueError('too many archive entries')
        for info in archive.infolist():
            if info.is_dir(): continue
            basename=Path(info.filename.replace('\\','/')).name
            if not basename.lower().startswith(asset_id.lower()+'_'): continue
            ch=map_name(basename)
            if not ch: continue
            if info.file_size>MAX_MAP or info.file_size<16: continue
            if ch in result: raise ValueError('ambiguous channel '+ch)
            data=archive.read(info)
            mime='image/png' if data.startswith(b'\x89PNG\r\n\x1a\n') else 'image/jpeg' if data.startswith(b'\xff\xd8\xff') else None
            if not mime: raise ValueError('invalid image header')
            result[ch]=(mime,data)
    if not all(ch in result for ch in PRIORITY[:3]): raise ValueError('missing Color, Roughness or NormalGL')
    return result


def name_for(asset, asset_id):
    value=asset.get('displayName') or re.sub(r'(?<=[a-z])(?=[A-Z0-9])',' ',asset_id)
    if not isinstance(value,str): value=asset_id
    value=re.sub(r'[\x00-\x1f\x7f]',' ',value).strip()[:100].strip()
    return value or asset_id


def pack(asset, category, maps):
    aid=asset['assetId'];name=name_for(asset,aid)
    provenance={'author':'ambientCG','license':'CC0-1.0','source':'https://ambientcg.com/a/'+aid}
    tags=['ambientCG','PBR','1K',category[:40]]
    channels={};images={};size=0
    for ch in PRIORITY:
        if ch not in maps: continue
        if len(channels)>=6 and ch not in PRIORITY[:4]:continue
        mime,data=maps[ch];digest=hashlib.sha256(data).hexdigest()
        if digest not in images and size+len(data)>MAX_SOURCE:
            if ch in PRIORITY[:3] or ch=='metallic': raise ValueError('core maps too large')
            continue
        if digest not in images:
            images[digest]={'mime':mime,'data':base64.b64encode(data).decode('ascii')};size+=len(data)
        channels[ch]={'kind':'texture','image':digest,'colorSpace':'srgb' if ch=='baseColor' else 'linear','projection':'uv','filter':'linear','scale':[1,1],'offset':[0,0],'rotation':0}
    if 'metallic' not in channels:
        if category in ('Copper & brass','Steel & industrial metals','Painted metal'):
            raise ValueError('metallic map required for metal/paint')
        channels['metallic']={'kind':'constant','value':[0,0,0]}
    return {'format':'gudex.patsmart','version':2,'name':name,'category':category,'tags':tags,'provenance':provenance,
            'material':{'format':'gudex.patmat','version':1,'name':name,'tags':tags,'provenance':provenance,'channels':channels,'images':images}}


def atomic_json(path, value):
    tmp=path.with_suffix(path.suffix+'.tmp')
    with tmp.open('w',encoding='utf-8',newline='\n') as fp: json.dump(value,fp,ensure_ascii=False,separators=(',',':'));fp.write('\n')
    os.replace(tmp,path)


def existing(out):
    entries={}
    for path in out.glob('*.patsmart'):
        try:
            v=json.loads(path.read_text('utf-8')); aid=path.stem
            if ID.fullmatch(aid) and v['version']==2 and v['provenance']['source']=='https://ambientcg.com/a/'+aid:
                entries[aid]={'id':aid,'name':v['name'],'category':v['category'],'channels':list(v['material']['channels']), 'source':v['provenance']['source'],'sha256':hashlib.sha256(path.read_bytes()).hexdigest()}
        except (ValueError,KeyError,OSError): continue
    return entries


def main():
    parser=argparse.ArgumentParser(description=__doc__);parser.add_argument('--out',type=Path,default=OUT);parser.add_argument('--limit',type=int,default=120,help='target maximum total, 120 by default');args=parser.parse_args()
    if not 1<=args.limit<=120: parser.error('--limit must be 1..120')
    out=args.out.resolve();out.mkdir(parents=True,exist_ok=True)
    entries=existing(out);seen=set(entries);errors=[]
    print('Downloading original ambientCG CC0 PBR maps. Existing recipes:',len(entries),flush=True)
    # Fill shortfalls from diverse verified PBR categories; never invent a material.
    fallback=[(c,120,q) for c,_,q in PLAN if c in ('Steel & industrial metals','Wood','Stone','Concrete & plaster','Fabric','Plastic & rubber','Ceramics')]
    for category,quota,queries in PLAN+fallback:
        if len(entries)>=args.limit:break
        if category in PREFERRED: queries=('id:'+','.join(PREFERRED[category]),)+queries
        count=sum(e['category']==category for e in entries.values())
        for query in queries:
            if count>=quota or len(entries)>=args.limit: break
            # Prefer scanned or measured surfaces; allow professionally authored PBR maps for scarce metals.
            for method in ((None,) if query.startswith('id:') else ('PBRPhotogrammetry,PBRMultiAngle',None)):
                if count>=quota or len(entries)>=args.limit: break
                try: found=candidates(query,method)
                except Exception as exc:
                    errors.append({'query':query,'error':str(exc)});print('Catalogue error:',exc,flush=True)
                    if not entries and len(errors)>=3:
                        atomic_json(out/'catalog-report.json',{'license':'CC0-1.0','licenseUrl':'https://docs.ambientcg.com/license/','materials':[],'errors':errors})
                        return 2
                    continue
                for asset in found:
                    if count>=quota or len(entries)>=args.limit: break
                    aid=asset.get('assetId','')
                    if not isinstance(aid,str) or not ID.fullmatch(aid) or aid in seen: continue
                    # Avoid consuming a material in a later generic category when it has a more specific prefix.
                    if category=='Steel & industrial metals' and aid.lower().startswith('paintedmetal'):continue
                    link=choose_download(asset)
                    if not link: continue
                    seen.add(aid)
                    try:
                        raw=request(link,MAX_ZIP);maps=extract_maps(raw,aid);recipe=pack(asset,category,maps)
                        path=out/(aid+'.patsmart');atomic_json(path,recipe)
                        entries[aid]={'id':aid,'name':recipe['name'],'category':category,'channels':list(recipe['material']['channels']),'source':recipe['provenance']['source'],'download':link,'sha256':hashlib.sha256(path.read_bytes()).hexdigest()}
                        count+=1;print(f'[{len(entries)}/{args.limit}] {category}: {recipe["name"]}',flush=True)
                        atomic_json(out/'catalog-report.json',{'license':'CC0-1.0','licenseUrl':'https://docs.ambientcg.com/license/','materials':list(entries.values()),'errors':errors})
                    except Exception as exc: errors.append({'id':aid,'error':str(exc)});print(f'Skip {aid}: {exc}',flush=True)
                    time.sleep(.25)
    atomic_json(out/'catalog-report.json',{'license':'CC0-1.0','licenseUrl':'https://docs.ambientcg.com/license/','materials':list(entries.values()),'errors':errors})
    print(f'Prepared {len(entries)} materials; target {args.limit}. See catalog-report.json.',flush=True)
    if len(entries)<args.limit: return 2
    return 0

if __name__=='__main__':sys.exit(main())
