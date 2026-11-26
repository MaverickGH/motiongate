#!/usr/bin/env python3
"""Whisper.cpp JSON to phrase-aware CAPS cues and SRT. No words are dropped."""
import argparse
import json
import re
from pathlib import Path

FUNCTION_WORDS=set('В НА С СО К КО ПО ИЗ ДЛЯ ПРИ БЕЗ ОТ ОБ О У ДО ЗА НАД ПОД И ИЛИ НО А ЧТОБЫ НЕ КАК ЧТО ЭТО'.split())
DEFAULT_TERMS=['DOCKER DESKTOP','DOCKER COMPOSE','DOCKER ENGINE API','APPLE SILICON','OPEN SOURCE','VISUAL STUDIO CODE']

def clean(text):
    return re.sub(r'[^\w-]','',text.upper())

def extract_words(data):
    words=[]
    for segment in data['transcription']:
        text=segment['text'].strip()
        if not text or text.startswith('['): continue
        start,end=(segment['offsets'][x]/1000 for x in ('from','to'))
        if start<0 or end<start: raise ValueError('Invalid word timestamp')
        pieces=text.split();lexical=[p for p in pieces if re.search(r'\w',p)]
        for i,p in enumerate(pieces):
            if not re.search(r'\w',p):
                if words: words[-1]['text']+=(' '+p if p in ('—','–','-') else p)
                continue
            # Normally one word per segment. Multiword fallback is approximate.
            index=sum(bool(re.search(r'\w',x)) for x in pieces[:i]);n=max(1,len(lexical))
            words.append(dict(text=p.upper(),start=start+(end-start)*index/n,end=start+(end-start)*(index+1)/n,approximate=n>1))
    if any(a['start']>b['start'] for a,b in zip(words,words[1:])): raise ValueError('Word timestamps must be monotonic')
    return words

def build(data,terms=None,measure=None,max_width=900):
    words=extract_words(data);n=len(words)
    if not n:raise ValueError('No recognized words')
    protected=set();tokens=[clean(w['text']) for w in words]
    for phrase in (terms if terms is not None else DEFAULT_TERMS):
        phrase=[clean(x) for x in phrase.split()]
        for i in range(n-len(phrase)+1):
            if tokens[i:i+len(phrase)]==phrase:protected.update(range(i+1,i+len(phrase)))
    cost=[float('inf')]*(n+1);choice=[None]*(n+1);cost[n]=0
    for i in range(n-1,-1,-1):
        for count in (2,3,1):
            j=i+count
            if j>n:continue
            single=count==1
            gap_before=words[i]['start']-words[i-1]['end'] if i else 10
            gap_after=words[j]['start']-words[j-1]['end'] if j<n else 10
            # A one-word exception is allowed only for an isolated utterance.
            if single and n>1 and not(gap_before>.45 and gap_after>.45):continue
            group=words[i:j];duration=max(.05,group[-1]['end']-group[0]['start']);chars=len(' '.join(x['text'] for x in group))
            score=.45+max(0,chars-25)*.09+max(0,duration-1.7)*2+max(0,.52-duration)*2
            if measure and count>1:
                widths=[max(measure(' '.join(w['text'] for w in group[:k])),measure(' '.join(w['text'] for w in group[k:]))) for k in range(1,count)]
                # Two lines must fit at >=84% of the requested type size.
                if min(widths)*.875>max_width:score+=30
            if j in protected:score+=100000
            if j<n and tokens[j-1] in FUNCTION_WORDS:score+=18
            if j<n and words[j]['start']<=group[0]['start']+.001:score+=100000
            for k in range(i,j-1):
                gap=words[k+1]['start']-words[k]['end']
                if gap>.38:score+=12+gap*12
                if re.search(r'[.!?]$',words[k]['text']):score+=15
                elif re.search(r'[,;:]$',words[k]['text']):score+=3
            if j<n and re.search(r'[.!?,;:]$',group[-1]['text']):score-=.45
            total=score+cost[j]
            if total<cost[i]:cost[i]=total;choice[i]=count
    if choice[0] is None:raise ValueError('Cannot group speech into 2–3 words; review isolated utterances')
    cues=[];i=0
    while i<n:
        count=choice[i];group=words[i:i+count];i+=count;start=group[0]['start'];end=max(group[-1]['end'],start+.08)
        if i<n:
            if words[i]['start']<=start:raise ValueError('Zero-duration cue needs word alignment review')
            end=min(end+.08,words[i]['start'])
        cue=dict(start=start,end=end,text=' '.join(w['text'] for w in group),words=group)
        if count==1:cue['single_word_exception']=True
        cues.append(cue)
    return cues

def stamp(t):
    n=round(t*1000);h,n=divmod(n,3600000);m,n=divmod(n,60000);s,ms=divmod(n,1000)
    return f'{h:02}:{m:02}:{s:02},{ms:03}'

if __name__=='__main__':
    p=argparse.ArgumentParser();p.add_argument('transcript');p.add_argument('output');p.add_argument('--terms',help='JSON array of protected phrases');p.add_argument('--font');p.add_argument('--font-size',type=int,default=96);p.add_argument('--max-width',type=int,default=900);a=p.parse_args()
    terms=json.loads(Path(a.terms).read_text()) if a.terms else None
    measure=None
    if a.font:
        from PIL import ImageFont
        font=ImageFont.truetype(a.font,a.font_size);measure=font.getlength
    cues=build(json.loads(Path(a.transcript).read_text()),terms,measure,a.max_width);out=Path(a.output);out.parent.mkdir(parents=True,exist_ok=True)
    out.with_suffix('.json').write_text(json.dumps(cues,ensure_ascii=False,indent=2)+'\n')
    out.with_suffix('.srt').write_text('\n\n'.join(f"{i+1}\n{stamp(c['start'])} --> {stamp(c['end'])}\n{c['text']}" for i,c in enumerate(cues))+'\n')
    print(f'{len(cues)} cues / {sum(len(c["words"]) for c in cues)} words / {sum(c.get("single_word_exception",False) for c in cues)} isolated one-word exceptions')
