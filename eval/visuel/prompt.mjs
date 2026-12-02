import fs from 'node:fs/promises';
import {renderPrompt,visiblePlan} from '../../app/art.js';
const scene=JSON.parse(await fs.readFile(new URL('scene.json',import.meta.url)));
console.log(renderPrompt(visiblePlan(scene.plan,scene.cast),scene.cast,scene.art,'keywords'));
