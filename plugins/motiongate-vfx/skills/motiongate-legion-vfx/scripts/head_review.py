"""Project source head estimates through the rendered vertical crop."""
from math import cos, radians, sin

from presenter_stage import COVER_CENTER, stage_states

FRAME = (0, 0, 1080, 1920)
EDGES = ('left','top','right','bottom')


def intersection(a, b):
    left, top, right, bottom = max(a[0],b[0]), max(a[1],b[1]), min(a[2],b[2]), min(a[3],b[3])
    return (left,top,right,bottom) if left < right and top < bottom else None


def area(box):
    return (box[2]-box[0])*(box[3]-box[1]) if box else 0


def viewport(crop, target, fit, center):
    x,y,w,h = target
    l,t,r,b = crop
    width,height = r-l,b-t
    if fit == 'cover':
        scale = max(w/width,h/height)
        l += (width-w/scale)*center[0]
        t += (height-h/scale)*center[1]
        return (l,t,l+w/scale,t+h/scale), (x,y,scale)
    scale = min(w/width,h/height)
    return crop, (x+(w-width*scale)/2,y+(h-height*scale)/2,scale)


def project(box, viewport_box, transform, rotation, pivot):
    l,t,_,_ = viewport_box
    x,y,s = transform
    cx,cy = pivot
    a = radians(rotation)
    c,q = cos(a),sin(a)
    corners = []
    for bx in (box[0],box[2]):
        for by in (box[1],box[3]):
            dx,dy = x+(bx-l)*s-cx, y+(by-t)*s-cy
            corners.append((cx+dx*c+dy*q, cy-dx*q+dy*c))
    xs,ys = zip(*corners)
    return min(xs),min(ys),max(xs),max(ys)


def outside(box, clip, tolerance=10):
    return {edge for i,edge in enumerate(EDGES)
            if ((clip[i]-box[i]) if i<2 else (box[i]-clip[i])) > tolerance}


def pixel_coverage(layer, face):
    width,height = layer.size
    box = tuple(round(value * size / limit)
                for value,size,limit in zip(face,(width,height)*2,(1080,1920)*2))
    alpha = layer.getchannel('A').crop(box)
    if not alpha.width or not alpha.height:
        return 0
    return sum(alpha.histogram()[130:])/(alpha.width*alpha.height)


def examine(row, active, time, crop, items, fronts):
    # In a cutaway the face intentionally isn't shown.
    stage = next(((index, effect) for index,effect in reversed(active)
                  if effect['type']=='browser' and effect.get('variant')=='presenter-stage'
                  and effect.get('plane','front') == 'front'), None)
    stage_overlays = []
    crop = crop or [0,0,1,1]
    target,fit,center,rotation,pivot = (0,0,1080,1920),'cover',(.5,.5),0,(540,960)
    if stage:
        index,effect = stage
        layers = [entry for entry in stage_states(effect,time) if entry[1].get('alpha',1) > 0]
        presenter = next((i for i in range(len(layers)-1,-1,-1) if layers[i][0]['kind']=='presenter'),None)
        if presenter is None:
            return 'cutaway',[],None
        stage_overlays = [(f'layer:{index}:{layer["id"]}', layer) for layer,_,_ in layers[presenter+1:]]
        entry,state,_ = layers[presenter]
        crop = entry.get('crop') or [0,0,1,1]
        x,y,w,h = state['box']
        edge = 7 if entry.get('framed',True) else 0
        target = x+edge,y+edge,max(1,w-2*edge),max(1,h-2*edge)
        fit,center,rotation,pivot = entry.get('fit','cover'), COVER_CENTER, state.get('angle',0),(x+w/2,y+h/2)
    if row is None:
        return 'missing',[],None

    window,mapping = viewport([v*f for v,f in zip(crop,(1080,1920)*2)],target,fit,center)
    head = [v*f for v,f in zip(row['head'],(1080,1920)*2)]
    face = [v*f for v,f in zip(row['face'],(1080,1920)*2)]
    projected = project(head,window,mapping,rotation,pivot)
    source_edges = outside(head,FRAME)
    # Distinguish source framing from extra loss introduced in the edit.
    edges = outside(head,window) | outside(projected,FRAME)
    edges -= {edge for i,edge in enumerate(EDGES) if edge in source_edges and abs(window[i]-FRAME[i])<=10}
    issues = []
    if source_edges:
        issues.append({'profile':'head-source','id':'presenter-head','label':'Голова у края исходника',
                       'sides':[edge for edge in EDGES if edge in source_edges]})
    if edges:
        issues.append({'profile':'head-crop','id':'presenter-head','label':'Голова уходит за кроп',
                       'sides':[edge for edge in EDGES if edge in edges]})
    visible = intersection(face,window)
    if not visible:
        return 'tracked',issues,projected
    face = intersection(project(visible,window,mapping,rotation,pivot),FRAME)
    if not face:
        return 'tracked',issues,projected

    def add_overlap(identity,label,allowed,target=None):
        issue = {'profile':'face-allowed' if allowed else 'face-overlap',
                 'id':identity,'label':label,'sides':[]}
        if target:
            issue['target'] = target
        issues.append(issue)

    # A front stage covers underlying overlays. Test only effects above it.
    eligible = not stage
    for index,effect,alpha in fronts:
        if stage and index==stage[0]:
            eligible=True
            continue
        if eligible and pixel_coverage(alpha,face) > .22:
            add_overlap(f'front:{index}',effect.get('title') or effect['type'],
                        effect.get('allow_face_overlap',False),{'index':index})

    by_id = {item['id']:item for item in items}
    for identity,layer in stage_overlays:
        item = by_id.get(identity)
        if item and area(intersection(face,item['bounds']))/area(face) > .22:
            add_overlap(identity,item['label'],layer.get('allow_face_overlap',False),
                        {'index':stage[0],'layer':layer['id']})
    # Caption bounds include the plate and provide a conservative collision check.
    for item in items:
        if item['id'].startswith('caption:') and area(intersection(face,item['bounds']))/area(face) > .22:
            add_overlap(item['id'],item['label'],False)
    return 'tracked',issues,projected
