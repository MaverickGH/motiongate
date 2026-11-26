// MotionGate — MIT © MaverickGH
import fs from 'node:fs';
import path from 'node:path';
export function readConfig(pieceDir) {
  const root = fs.realpathSync(pieceDir);
  const input = JSON.parse(fs.readFileSync(path.join(root, 'piece.json'), 'utf8'));
  const cfg = {style: input.style ?? 'neon', width: input.width ?? 1080, height: input.height ?? 1350, fps: input.fps ?? 30, seconds: input.seconds ?? 6, scene: input.scene ?? 'scene.js'};
  for (const k of ['width','height']) if (!Number.isInteger(cfg[k]) || cfg[k]<2 || cfg[k]>3840 || cfg[k]%2) throw new Error(`${k} must be an even integer from 2 to 3840`);
  if (cfg.width*cfg.height>8294400) throw new Error('frame exceeds 8,294,400 pixels');
  if (!Number.isInteger(cfg.fps)||cfg.fps<1||cfg.fps>60) throw new Error('fps must be an integer from 1 to 60');
  if (!Number.isFinite(cfg.seconds)||cfg.seconds<=0||cfg.seconds>300) throw new Error('seconds must be > 0 and <= 300');
  if (Math.abs(cfg.fps*cfg.seconds-Math.round(cfg.fps*cfg.seconds))>1e-7) throw new Error('fps × seconds must produce a whole number of frames');
  if (typeof cfg.style!=='string'||!(/^[a-z][a-z0-9-]*$/).test(cfg.style)) throw new Error('invalid style name');
  if (typeof cfg.scene!=='string'||path.isAbsolute(cfg.scene)) throw new Error('scene must be a relative path');
  const scenePath=fs.realpathSync(path.resolve(root,cfg.scene));
  const relative=path.relative(root,scenePath);
  if (relative.startsWith('..'+path.sep)||relative==='..'||path.isAbsolute(relative)) throw new Error('scene must remain inside piece directory');
  return {cfg,scenePath,root,frames:Math.round(cfg.fps*cfg.seconds)};
}
