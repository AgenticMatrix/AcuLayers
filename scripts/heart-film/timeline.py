"""Assemble the recorded takes, subtitle lines, shot and player cues from the project root."""
from pathlib import Path
import json, subprocess, re, wave
here = Path(__file__).parent
staging = Path('work/beat')
dest = Path('output/heart-automaticity')
dest.mkdir(parents=True,exist_ok=True)
lines = json.loads((here/'lines.json').read_text())
fps, sr = 24, 24000
sound = bytearray()
timeline, srt, chapters = [], [], []
titles = {0:'谁发出了信号？',3:'起搏细胞如何放电',11:'从心房到心室',14:'电信号怎样释放钙',17:'从肌丝滑行到射血',22:'舒张与下一次心跳'}
def stamp(t):
    t = round(t*1000)
    return f'00:{t//60000:02}:{t//1000%60:02},{t%1000:03}'
def seconds(stamp):
    h,m,s = stamp.replace(',','.').split(':')
    return int(h)*3600+int(m)*60+float(s)
for i, (scene, heading, text, *_) in enumerate(lines):
    file = staging/'vo'/str(i)
    pcm = subprocess.check_output(['ffmpeg','-v','error','-i',file.with_suffix('.mp3'),'-ac','1','-ar',str(sr),'-f','s16le','-'])
    start = len(sound)/(sr*2)
    if i in titles:
        chapters.append(dict(time=round(start,3),name=titles[i]))
    pre = .48 if i==0 else .18 if i in titles else .06
    sound += bytes(round(sr*pre)*2)+pcm
    end = round((len(sound)/(sr*2) + (1.35 if i==len(lines)-1 else .48 if i+1 in titles else .21))*fps)/fps
    sound+=bytes(round(end*sr)*2-len(sound))
    cues = []
    for a,b,line in re.findall(r'([\d,:]+) --> ([\d,:]+)\n(.+)',file.with_suffix('.srt').read_text()):
        line=line.replace("A T P","ATP")
        a,b=seconds(a),seconds(b)
        parts=[line]
        if len(line)>21 and '，' in line:
            k=min([i+1 for i,c in enumerate(line) if c=='，'],key=lambda i:abs(i-len(line)*.5))
            parts=[line[:k],line[k:]]
        total = 0
        for part in parts:
            t = start+pre+a+(b-a)*total/len(line)
            total += len(part)
            u = start+pre+a+(b-a)*total/len(line)
            label=part.rstrip("，。")
            cues.append([round(t,3),label])
            srt.append(f'{len(srt)+1}\n{stamp(t)} --> {stamp(u)}\n{label}\n')
    assert ''.join(x[1] for x in cues).replace('，','').replace('。','').replace(' ','')==re.sub('[ ，。]','',text), (text,cues)
    timeline.append(dict(scene=scene,title=heading,start=round(start*fps),end=round(end*fps),cues=cues))
    print(i,scene, round(start,2),cues)
with wave.open(str(staging/'unmixed.wav'),'wb') as w:
    w.setparams((1,2,sr,0,'NONE','')); w.writeframes(sound)
subprocess.run(['ffmpeg','-y','-v','error','-i',staging/'unmixed.wav','-af','loudnorm=I=-17:TP=-2:LRA=7','-ar','48000',staging/'voice.wav'],check=True)
(dest/'心脏为什么能持续跳动.srt').write_text('\n'.join(srt))
(here/'timeline.json').write_text('[\n  '+',\n  '.join(json.dumps(x,ensure_ascii=False) for x in timeline)+'\n]\n')
Path('src/heart-chapters.json').write_text(json.dumps(chapters,ensure_ascii=False,indent=2)+'\n')
print(end*fps,end)
