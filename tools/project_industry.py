"""Project installed GT recipe tables to an append-only phone catalogue.
Run after index_registry.py. Numeric item and machine ordering is part of save v4.
"""
from pathlib import Path
import json,sys,hashlib,subprocess,re,collections
root=Path(sys.argv[1])
file=Path('app/src/main/assets/catalog.json')
c=json.loads(subprocess.check_output(['git','show','467cf5d:'+file.as_posix()]))
ms={m['id']:m for m in c['machines']}
it={i['id']:i for i in c['items']}
rs=c['recipes']
machines={m[0]:m for m in map(json.loads,(root/'machines.ndjson').open(encoding='utf8'))}
def mod(cls):
    return 'GTNL' if cls.startswith('com.science.') else 'TST' if cls.startswith('com.Nxer.') else 'GTNH'
for m in ms.values():
    for id,_,label,cls,multi,groups in machines.values():
        if m.get('referenceClass')==cls.replace('.','/'):
            m.update(metaId=id,registeredMaps=groups)
            break
# Named cost presets are deliberately shorter than multiblock structure blueprints.
for key,mid in [('lcr',1169),('tst_icd',19001)]:
    _,_,_,cls,_,groups=machines[mid]
    ms[key].update(metaId=mid,registeredMaps=groups,referenceClass=cls.replace('.','/'))
spec=[
(13366,'巨型化学反应釜',6,24),(15515,'巨型化学反应釜 · 扩展型',7,48),
(21032,'大型化工厂',5,16),(21206,'化工联合体',8,64),(31080,'蒸汽分离机',0,4),
(31083,'蒸汽锻造锤',0,4),(19032,'大型蒸汽锻造锤',0,12),(21099,'大型蒸汽锤',0,8),
(15555,'工业锻造锤',4,12),(21069,'大型锻造锤',5,24),(21144,'场致锻压机',8,96),
(15549,'工业挤压机',3,4),(21048,'大型挤压机',5,24),(21086,'大型蒸汽挤压机',0,6),(21154,'高能挤压机',8,96),
(686,'工业精密车床',4,8),(19009,'神圣分离器',7,48),(21147,'高能激光车床',8,96),
(21046,'大型弯板机',4,12),(21146,'重型轧机',8,64),(19008,'丝线之歌',7,64),(21045,'大型线材轧机',5,20),
(21054,'大型组装机',5,16),(21120,'蒸汽制造厂',0,4),(21088,'精密组装机',7,32),
(31041,'蒸汽研磨厂',0,4),(21038,'大型研磨塔',5,20),(19037,'赫菲斯托斯工坊',8,64),(21015,'大型蒸汽合金冶炼炉',0,8),(21081,'大型合金炉',5,24),
(15516,'巨型蒸馏塔',7,40),(19031,'真空过滤提取器',8,64),(21073,'大型蒸馏厂',5,16),
(12735,'电路装配线',5,12),(21152,'纳米电路装配工厂',9,96),
(15517,'放热高炉',6,16),(19068,'炽焰高炉',9,96),(21031,'烈焰高炉',5,12),
(15540,'工业切割厂',4,12),(21041,'大型切割机',5,24)]
# The machine's own registered recipe map decides eligibility, never just its name.
for mid,title,tier,par in spec:
    _,key,en,cls,multi,groups=machines[mid]
    assert multi
    k='gt292_'+str(mid)
    cost=({'bronze_plate':16,'steel_plate':6,'bronze_gear':2} if not tier else
          {'aluminium_plate':12,'motor_mv':2,'circ_mv':4} if tier==3 else
          {'stainless_plate':16,'motor_hv':4,'circ_hv':4} if tier==4 else
          {'titanium_plate':16,'motor_hv':6,'parallel_core':1} if tier==5 else
          {'tungstensteel_plate':20,'parallel_core':tier-4})
    if tier>=5:cost['circ_'+c['tiers'][tier]['code'].lower()]=4
    cat='metal'; sprite='bender'
    for tag,kind,art in [('chemical','chem','chem_reactor'),('centrifuge','basic','centrifuge'),('distill','chem','distillery'),('hammer','metal','furnace'),('assembler','circuit','assembler'),('lathe','basic','lathe'),('wiremill','basic','wiremill'),('macerator','basic','macerator'),('furnace','metal','ebf')]:
        if tag in ' '.join(groups):cat=kind;sprite=art
    ms[k]=dict(id=k,name=title,mod=mod(cls),cat=cat,kind='multi',w=2 if tier<7 else 3,h=2,minTier=tier,maxTier=15 if tier else 0,parallelBase=par,perfectOC=tier>=7,speedMult=1,energyDiscount=1,sprite=sprite,cost=cost,desc=en+' · '+str(mid),metaId=mid,referenceClass=cls.replace('.','/'),registeredMaps=groups,steamOnly=tier==0)
    c['machines'].append(ms[k])
sources={'largechemicalreactor':'lcr','centrifuge':'centrifuge','lathe':'lathe','wiremill':'wiremill','metalbender':'bender','macerator':'macerator','assembler':'assembler','cuttingsaw':'gtnl_steam_cutting','blastfurnace':'ebf','circuitassembler':'circuit_assembler','distillery':'distillery','distillationtower':'distil_tower','alloysmelter':'alloy_smelter','furnace':'electric_furnace'}
def eligible(m,r):
    if m.get('steamOnly'):return r['eu']>0 and r['eu']<=32 and r['tier']<=2
    return r['tier']<=m['maxTier']
def add(m,r):
    if m['id'] not in r['machines'] and eligible(m,r):
        if m.get('steamOnly') and not r['steam']:r['steam']=2*r['eu']
        r['machines'].append(m['id'])
for r in rs:
    for grp,src in sources.items():
        if src not in r['machines']:continue
        for m in ms.values():
            if m['id'].startswith('gt292_') and 'gt.recipe.'+grp in m['registeredMaps']:add(m,r)
# Exact material forms. Only unambiguous vanilla/GT names, configured circuits
# and static extrusion dies. Do not project unknown NBT, chance or tool conditions.
names={};new={}
metal='iron wrought_iron copper tin bronze steel gold nickel red_alloy cupronickel aluminium chrome kanthal stainless_steel titanium tungsten tungstensteel platinum palladium osmium iridium naquadah tritanium neutronium infinity'.split()
for mat in metal:
    if mat not in it:continue
    info=it[mat]
    en={'tungstensteel':'Tungstensteel','naquadah':'Naquadah','osmiridium':'Osmiridium'}.get(mat,mat.replace('_',' ').title())
    zh=info['name'].removesuffix('锭')
    names[en+' Ingot']=mat
    for fmt,suffix,label in [('%s Plate','plate','板'),('Double %s Plate','double_plate','双层板'),('Dense %s Plate','dense','致密板'),('%s Rod','rod','杆'),('%s Gear','gear','齿轮'),('%s Frame Box','frame','框架'),('%s Rotor','rotor','转子'),('1x %s Wire','wire','导线'),('Fine %s Wire','fine_wire','细导线'),('%s Foil','foil','箔'),('%s Ring','ring','环'),('%s Bolt','bolt','螺栓'),('%s Screw','screw','螺丝'),('%s Spring','spring','弹簧'),('%s Fluid Pipe','pipe','流体管'),('%s Dust','dust','粉'),('Small Pile of %s Dust','small_dust','小堆粉')]:
        k=mat+'_'+suffix
        if k=='copper_fine_wire':k='copper_fine_wire'
        if k=='stainless_steel_plate':k='stainless_plate'
        if k=='stainless_steel_rod':k='stainless_rod'
        if suffix=='dust' and 'dust_'+mat in it:k='dust_'+mat
        names[fmt%en]=k
        if k not in it:new[k]=dict(id=k,name=zh+label,cat='part',tier=info['tier'],fluid=False,color=info['color'],formula=info['formula'],shape='dust' if 'dust' in suffix else 'plate',procedural=True)
def sig(r):return (r.get('circuit'),tuple(sorted(r['in'])),tuple(sorted(r['out'])))
candidates={}
maps={'metalbender':['bender','industrial_bender','gtnl_steam_bending'],'wiremill':['wiremill','industrial_wire','gtnl_steam_wiremill','gtnl_wire'],'assembler':['assembler'],'lathe':['lathe','gtnl_lathe','gtnl_steam_lathe'],'extruder':[],'hammer':[],'macerator':['macerator','industrial_macerator','tst_macerator','steam_macerator','gtnl_steam_crusher'],'cuttingsaw':['gtnl_steam_cutting']}
maps.update(distillery=['distillery'],distillationtower=['distil_tower','gtnl_mega_distil'],
            largechemicalreactor=['lcr','tst_icd'],centrifuge=['centrifuge','industrial_centrifuge'],
            electrolyzer=['electrolyzer','industrial_electrolyzer'])
fluids={k:k for k,v in it.items() if v.get('fluid') and k in
    'water steam hydrogen oxygen nitrogen chlorine fluorine benzene toluene ammonia ethylene creosote oil lubricant'.split()}
fluids.update(liquid_sulfuricheavy_fuel='sour_heavy_fuel',liquid_sufluriclight_fuel='sour_light_fuel',
    liquid_sulfuricnaphtha='sour_naphtha',gas_sulfuricgas='sour_refinery_gas',liquid_hydricsulfur='h2s',
    liquid_light_fuel='light_fuel',liquid_heavy_fuel='heavy_fuel',gas_gas='refinery_gas',
    naphtha='naphtha',naphthenicacid='naphthenic_acid',sulfuricacid='sulfuric_acid',
    hydrochloricacid_gt5u='hcl',nitricacid='nitric_acid',nitrobenzene='nitrobenzene',
    highoctanegasoline='hog',woodtar='wood_tar',woodgas='wood_gas')
for row in map(json.loads,(root/'recipes.ndjson').open(encoding='utf8')):
    key,eu,ticks,special,on,fake,ins,outs,fi,fo,*rest=row
    group=key.removeprefix('gt.recipe.')
    if group not in maps or eu<=0 or ticks<1 or special or not on or fake or any(rest) or not (outs or fo):continue
    io=[{},{}];circuit=None;die=None;valid=True
    for side,array in enumerate([ins,outs]):
        for base,meta,q,label,nbt in array:
            if nbt:valid=False;break
            if side==0 and base=='gregtech:gt.integrated_circuit' and not q:
                circuit=meta;continue
            if side==0 and group=='extruder' and not q and label.startswith('Extruder Shape ('):
                die=label;continue
            if not label in names or q<=0 or not base.startswith(('gregtech:','minecraft:','IC2:')):valid=False;break
            k=names[label];io[side][k]=io[side].get(k,0)+q
    for side,array in enumerate([fi,fo]):
        for name,q,nbt in array:
            if name not in fluids or nbt or q<=0:valid=False;break
            k=fluids[name];io[side][k]=io[side].get(k,0)+q
    if not valid or not io[0] or not io[1] or set(io[0])&set(io[1]):continue
    t=next((i for i in range(2,16) if eu<=c['tiers'][i]['eu']),None)
    if t==None:continue
    tag=json.dumps([key,io,circuit,die],sort_keys=True)
    rid='pack_'+hashlib.sha1(tag.encode()).hexdigest()[:14]
    if rid in candidates:continue
    r=dict(id=rid,line='metal',machines=[],tier=t,eu=eu,steam=0,dur=ticks/20,sourceMap=key,sourceTicks=ticks,**{'in':io[0],'out':io[1]})
    if group=='largechemicalreactor':r['line']='chem'
    if group.startswith('distill'):r['line']='petro'
    if die:r['die']=die
    if circuit!=None:r['circuit']=circuit
    for m in ms.values():
        if m['id'] in maps[group] or (m['id'].startswith('gt292_') and key in m['registeredMaps']):add(m,r)
    if r['machines']:candidates[rid]=r
# Keep only productive paths between existing resources and real sinks.
reachable=set(it)
for _ in range(12):
    for r in candidates.values():
        if set(r['in'])<=reachable:reachable.update(r['out'])
for mid,title,t,par in spec:
    if t<3 or mid==15549:continue
    mat='steel' if t<4 else 'aluminium' if t<5 else 'stainless_steel' if t<6 else 'titanium' if t<8 else 'tungstensteel'
    for suffix in ['frame','gear','dense','pipe','rotor']:
        part=mat+'_'+suffix
        if part in reachable:ms['gt292_'+str(mid)]['cost'][part]=2
needed=set(it)|{x for m in ms.values() for x in m['cost']}
for _ in range(12):
    for r in candidates.values():
        if set(r['in'])<=reachable and set(r['out'])<=needed:needed.update(r['in'])
# Prune dead ends again in forward order. Do not allow material-only cycles to seed a line.
ready=set(it)
accepted={}
for _ in range(12):
    for k,r in sorted(candidates.items()):
        if set(r['in'])<=ready and set(r['out'])<=needed:
            ready.update(r['out']);accepted[k]=r
for m in ms.values():
    for k in list(m['cost']):
        if k not in ready:del m['cost'][k]
for k in sorted(ready-set(it)):
    info=new[k];info['idx']=len(it);it[k]=info;c['items'].append(info)
for k,r in sorted(accepted.items()):
    r['name']=' / '.join(it[x]['name'] for x in r['in'])+' → '+' / '.join(it[x]['name'] for x in r['out'])
    # Keep original ids and their starter steam processing, split off exact powered recipes.
    for old in rs[:291]:
        if sig(old)!=sig(r):continue
        both=set(old['machines'])&set(r['machines'])
        if not both:continue
        if (r.get('sourceMap','').startswith('gt.recipe.distill') and old['tier']==r['tier']):
            for field in ['in','out','eu','dur','sourceTicks','sourceMap']:old[field]=r[field]
            r['machines']=[mid for mid in r['machines'] if mid not in both]
            continue
        for mid in list(both):
            if not mid.startswith('gt292_') or ms[mid].get('steamOnly'):
                r['machines'].remove(mid)
            elif len(old['machines'])>1:old['machines'].remove(mid)
    if r['machines']:rs.append(r)
for m in c['machines'][:]:
    if not any(m['id'] in r['machines'] for r in rs):
        raise ValueError(m['id'])
print(len(it),len(ms),len(rs),collections.Counter(r.get('sourceMap') for r in rs))
file.write_bytes((json.dumps(c,ensure_ascii=False,separators=(',',':'))+'\n').encode())
