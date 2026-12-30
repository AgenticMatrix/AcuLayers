#!/bin/sh
# Run from project root after timeline.py. The frame split is the start of the sarcomere chapter.
set -eu
cd "$(dirname "$0")/../.."
mkdir -p work/beat output/heart-automaticity public/lessons
if [ ! -s work/beat/structures/filament.bin ] || [ ! -s work/beat/structures/cav.bin ] || [ ! -s work/beat/structures/hcn.bin ]; then
  python3 scripts/heart-film/surfaces.py
fi
if [ ! -s work/beat/voice.wav ]; then
  # A fresh checkout includes the timed narration in the distributed film.
  ffmpeg -v error -i public/lessons/heart-automaticity.mp4 -vn -ar 48000 work/beat/voice.wav
fi
split=$(node -p "require('./scripts/heart-film/timeline.json').find(s=>s.scene==='bind').start")
if [ "${1:-}" != "--resume" ]; then
  node scripts/heart-film/render.mjs first 0 "$split"
fi
node scripts/heart-film/render.mjs last "$split"
node >work/beat/chapters.txt <<'NODE'
const chapters = require('./src/heart-chapters.json')
const end = require('./scripts/heart-film/timeline.json').at(-1).end / 24
console.log(';FFMETADATA1')
for (const [i, ch] of chapters.entries()) {
  console.log('[CHAPTER]\nTIMEBASE=1/1000')
  console.log('START=' + Math.round(ch.time * 1000))
  console.log('END=' + Math.round((chapters[i+1]?.time ?? end) * 1000))
  console.log('title=' + ch.name)
}
NODE
cd work/beat
printf "file 'first.mp4'\nfile 'last.mp4'\n" > concat.txt
master=../../output/heart-automaticity/心脏为什么能持续跳动.mp4
clip=../../public/lessons/heart-automaticity.mp4
ffmpeg -loglevel error -y -f concat -safe 0 -i concat.txt -i voice.wav -f ffmetadata -i chapters.txt -map 0:v -map 1:a -map_chapters 2 -c:v copy -c:a aac -b:a 128k -movflags +faststart -metadata title="心脏为什么能持续跳动？" "$master"
ffmpeg -loglevel error -y -i "$master" -map_chapters -1 -vf scale=1280:720:flags=lanczos -g 48 -c:v libx264 -crf 19 -preset medium -c:a copy -movflags +faststart "$clip"
ffmpeg -loglevel error -y -ss 1.4 -i "$master" -frames:v 1 -vf scale=1280:720 -q:v 2 ../../public/lessons/heart-automaticity.jpg
ls -lh "$master" "$clip"
